// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

interface IRegistry { function isVerified(address) external view returns (bool); }
interface IRisk {
    function fairValue(address asset) external view returns (uint256);
    function config(address asset) external view returns (
        uint8 kind, bool listed, uint16 maxLtvBps, uint16 liqThresholdBps, uint16 liqBonusBps,
        uint16 discountRateBps, uint16 pdBps, uint16 lgdBps, uint32 maxPriceAge);
}
interface IRWA {
    function earned(address) external view returns (uint256);
    function claimDividends() external returns (uint256);
    function redeem(uint256) external returns (uint256);
    function status() external view returns (uint8);
}

contract DefiLendingVault is AccessControl, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 constant BPS = 10_000;
    uint256 constant RAY = 1e27;
    uint256 constant ACC = 1e30;
    uint256 constant YEAR = 365 days;
    uint256 constant BASE = 200;
    uint256 constant SLOPE1 = 800;
    uint256 constant SLOPE2 = 10_000;
    uint256 constant KINK = 8_000;
    uint256 constant RESERVE_FACTOR = 1_000;
    uint256 constant CLOSE_FACTOR = 5_000;
    uint256 constant FULL_LIQ_HF = 0.95e18;
    uint256 constant DUST_DEBT = 100e6;

    IERC20 public immutable usdc;
    IRegistry public immutable registry;
    IRisk public immutable risk;

    uint256 public cash;
    uint256 public reserves;
    uint256 public totalShares;
    mapping(address => uint256) public shares;

    uint256 public borrowIndex = RAY;
    uint256 public totalScaledDebt;
    uint64 public lastAccrual;

    struct Position { uint256 collateral; uint256 scaledDebt; uint256 divPaid; }
    mapping(address => mapping(address => Position)) public positions; // asset => user
    mapping(address => uint256) public totalCollateral;
    mapping(address => uint256) public divAcc;
    mapping(address => mapping(address => uint256)) public divClaimable;

    event Supplied(address indexed lender, uint256 usdc, uint256 shares);
    event Withdrawn(address indexed lender, uint256 usdc, uint256 shares);
    event Borrowed(address indexed asset, address indexed user, uint256 collateralAdded, uint256 usdc);
    event Repaid(address indexed asset, address indexed user, uint256 usdc);
    event AutoRepaid(address indexed asset, address indexed user, uint256 usdc);
    event CollateralWithdrawn(address indexed asset, address indexed user, uint256 amount);
    event Liquidated(address indexed asset, address indexed user, address liquidator, uint256 repaid, uint256 seized);
    event BadDebt(address indexed asset, address indexed user, uint256 amount, uint256 coveredByReserve);
    event CollateralSettled(address indexed asset, address indexed user, uint256 paid, uint256 debtRepaid);

    constructor(address usdc_, address registry_, address risk_, address admin) {
        usdc = IERC20(usdc_); registry = IRegistry(registry_); risk = IRisk(risk_);
        lastAccrual = uint64(block.timestamp);
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    function borrowRateBps() public view returns (uint256) {
        uint256 debt = (totalScaledDebt * borrowIndex) / RAY;
        if (debt == 0) return BASE;
        uint256 u = (debt * BPS) / (cash + debt);
        return u <= KINK
            ? BASE + (SLOPE1 * u) / KINK
            : BASE + SLOPE1 + (SLOPE2 * (u - KINK)) / (BPS - KINK);
    }

    function lenderAssets() public view returns (uint256) {
        return cash + (totalScaledDebt * borrowIndex) / RAY - reserves;
    }

    function debtOf(address asset, address user) public view returns (uint256) {
        return Math.mulDiv(positions[asset][user].scaledDebt, borrowIndex, RAY, Math.Rounding.Ceil);
    }

    function healthFactor(address asset, address user) public view returns (uint256) {
        uint256 d = debtOf(asset, user);
        if (d == 0) return type(uint256).max;
        (, , , uint16 liq, , , , , ) = risk.config(asset);
        uint256 v = (positions[asset][user].collateral * risk.fairValue(asset)) / 1e18;
        return (v * liq * 1e18) / (BPS * d);
    }

    function supply(uint256 amount) external nonReentrant {
        require(registry.isVerified(msg.sender), "not verified");
        _accrue();
        uint256 s = totalShares == 0 ? amount : (amount * totalShares) / lenderAssets();
        usdc.safeTransferFrom(msg.sender, address(this), amount);
        cash += amount; totalShares += s; shares[msg.sender] += s;
        emit Supplied(msg.sender, amount, s);
    }

    function withdraw(uint256 shareAmount) external nonReentrant {
        _accrue();
        uint256 amount = (shareAmount * lenderAssets()) / totalShares;
        require(amount <= cash, "insufficient liquidity");
        shares[msg.sender] -= shareAmount; totalShares -= shareAmount; cash -= amount;
        usdc.safeTransfer(msg.sender, amount);
        emit Withdrawn(msg.sender, amount, shareAmount);
    }

    function seedReserve(uint256 amount) external onlyRole(DEFAULT_ADMIN_ROLE) {
        usdc.safeTransferFrom(msg.sender, address(this), amount);
        cash += amount; reserves += amount;
    }

    function depositCollateralAndBorrow(address asset, uint256 collateralAmount, uint256 borrowAmount)
        external nonReentrant
    {
        (, bool listed, , , , , , , ) = risk.config(asset);
        require(listed, "not listed");
        _sync(asset, msg.sender);
        Position storage p = positions[asset][msg.sender];
        if (collateralAmount > 0) {
            IERC20(asset).safeTransferFrom(msg.sender, address(this), collateralAmount);
            p.collateral += collateralAmount; totalCollateral[asset] += collateralAmount;
        }
        if (borrowAmount > 0) {
            require(registry.isVerified(msg.sender), "not verified");
            require(borrowAmount <= cash, "insufficient liquidity");
            uint256 s = Math.mulDiv(borrowAmount, RAY, borrowIndex, Math.Rounding.Ceil);
            p.scaledDebt += s; totalScaledDebt += s; cash -= borrowAmount;
            require(_withinLtv(asset, msg.sender), "exceeds max LTV");
            usdc.safeTransfer(msg.sender, borrowAmount);
        }
        emit Borrowed(asset, msg.sender, collateralAmount, borrowAmount);
    }

    function repay(address asset, address onBehalf, uint256 amount) external nonReentrant {
        _sync(asset, onBehalf);
        uint256 used = _reduceDebt(asset, onBehalf, amount);
        usdc.safeTransferFrom(msg.sender, address(this), used);
        cash += used;
        emit Repaid(asset, onBehalf, used);
    }

    function withdrawCollateral(address asset, uint256 amount) external nonReentrant {
        _sync(asset, msg.sender);
        Position storage p = positions[asset][msg.sender];
        p.collateral -= amount; totalCollateral[asset] -= amount;
        require(_withinLtv(asset, msg.sender), "exceeds max LTV");
        IERC20(asset).safeTransfer(msg.sender, amount);
        emit CollateralWithdrawn(asset, msg.sender, amount);
    }

    function claimDividends(address asset) external nonReentrant returns (uint256 amt) {
        _sync(asset, msg.sender);
        amt = divClaimable[asset][msg.sender];
        require(amt > 0, "nothing owed");
        divClaimable[asset][msg.sender] = 0;
        usdc.safeTransfer(msg.sender, amt);
    }

    /// Anyone can trigger interest accrual + dividend auto-repay for a position.
    function sync(address asset, address user) external nonReentrant {
        _sync(asset, user);
    }

    function liquidate(address asset, address borrower, uint256 repayAmount) external nonReentrant {
        _sync(asset, borrower);
        uint256 hf = healthFactor(asset, borrower);
        require(hf < 1e18, "healthy");
        Position storage p = positions[asset][borrower];
        uint256 d = debtOf(asset, borrower);
        uint256 maxRepay = (hf < FULL_LIQ_HF || d <= DUST_DEBT) ? d : (d * CLOSE_FACTOR) / BPS;
        uint256 repayAmt = Math.min(repayAmount, maxRepay);
        (, , , , uint16 bonus, , , , ) = risk.config(asset);
        uint256 price = risk.fairValue(asset);
        uint256 seize = (repayAmt * (BPS + bonus) * 1e18) / (BPS * price);
        if (seize > p.collateral) {
            seize = p.collateral;
            repayAmt = (seize * price * BPS) / (1e18 * (BPS + bonus));
        }
        usdc.safeTransferFrom(msg.sender, address(this), repayAmt);
        _reduceDebt(asset, borrower, repayAmt);
        cash += repayAmt;
        p.collateral -= seize; totalCollateral[asset] -= seize;
        IERC20(asset).safeTransfer(msg.sender, seize);
        emit Liquidated(asset, borrower, msg.sender, repayAmt, seize);
        if (p.collateral == 0) _absorbBadDebt(asset, borrower);
    }

    function settleCollateral(address asset, address user) external nonReentrant {
        require(IRWA(asset).status() == 3, "not settled");
        _sync(asset, user);
        Position storage p = positions[asset][user];
        uint256 amt = p.collateral;
        require(amt > 0, "no collateral");
        p.collateral = 0; totalCollateral[asset] -= amt;
        uint256 paid = IRWA(asset).redeem(amt);
        uint256 used = _reduceDebt(asset, user, paid);
        cash += used;
        if (paid > used) usdc.safeTransfer(user, paid - used);
        emit CollateralSettled(asset, user, paid, used);
        // Redemption proceeds below the debt: write the remainder off (reserves first), never leave debt on zero collateral.
        if (debtOf(asset, user) > 0) _absorbBadDebt(asset, user);
    }

    function _accrue() internal {
        uint256 dt = block.timestamp - lastAccrual;
        if (dt == 0) return;
        lastAccrual = uint64(block.timestamp);
        if (totalScaledDebt == 0) return;
        uint256 rate = borrowRateBps();
        uint256 oldDebt = (totalScaledDebt * borrowIndex) / RAY;
        borrowIndex += (borrowIndex * rate * dt) / (BPS * YEAR);
        uint256 interest = (totalScaledDebt * borrowIndex) / RAY - oldDebt;
        reserves += (interest * RESERVE_FACTOR) / BPS;
    }

    function _harvest(address asset) internal {
        uint256 tc = totalCollateral[asset];
        if (tc == 0 || IRWA(asset).earned(address(this)) == 0) return;
        uint256 got = IRWA(asset).claimDividends();
        divAcc[asset] += (got * ACC) / tc;
    }

    function _sync(address asset, address user) internal {
        _accrue();
        _harvest(asset);
        Position storage p = positions[asset][user];
        uint256 pending = (p.collateral * (divAcc[asset] - p.divPaid)) / ACC;
        p.divPaid = divAcc[asset];
        if (pending == 0) return;
        uint256 used = _reduceDebt(asset, user, pending);
        cash += used;
        if (pending > used) divClaimable[asset][user] += pending - used;
        if (used > 0) emit AutoRepaid(asset, user, used);
    }

    function _reduceDebt(address asset, address user, uint256 amount) internal returns (uint256) {
        Position storage p = positions[asset][user];
        uint256 d = debtOf(asset, user);
        if (d == 0) return 0;
        if (amount >= d) { totalScaledDebt -= p.scaledDebt; p.scaledDebt = 0; return d; }
        uint256 s = (amount * RAY) / borrowIndex;
        p.scaledDebt -= s; totalScaledDebt -= s;
        return amount;
    }

    function _withinLtv(address asset, address user) internal view returns (bool) {
        uint256 d = debtOf(asset, user);
        if (d == 0) return true;
        (, , uint16 maxLtv, , , , , , ) = risk.config(asset);
        uint256 v = (positions[asset][user].collateral * risk.fairValue(asset)) / 1e18;
        return d * BPS <= v * maxLtv;
    }

    function _absorbBadDebt(address asset, address user) internal {
        Position storage p = positions[asset][user];
        uint256 bad = debtOf(asset, user);
        if (bad == 0) return;
        totalScaledDebt -= p.scaledDebt; p.scaledDebt = 0;
        uint256 cover = Math.min(bad, reserves);
        reserves -= cover;
        emit BadDebt(asset, user, bad, cover);
    }
}
