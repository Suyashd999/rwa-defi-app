# RWA & DeFi Testnet App — Build Spec (source of truth)

Hackathon PS-03: tokenize a real-world asset / cash flow on a testnet; users invest, lend, borrow against it.
Must-haves: clear on-chain ownership records, a simple risk/pricing model, a dashboard of holdings.

MVP assets: **INV-ACME** (invoice, cash-flow) and **GOLD-1G** (commodity, 1 token = 1 gram).

## Repo layout (fixed)

```
rwa-defi-app/
  SPEC.md                 this file — do not edit unless told
  contracts/              Foundry project (Solidity ^0.8.24, OpenZeppelin v5)
    src/                  MockUSDC, ComplianceRegistry, RWAAssetToken, RiskEngine, DefiLendingVault, RWAMarketplace, RWAFactory
    test/                 Foundry tests
    script/               Deploy.s.sol (+ Seed), works on anvil (31337) and Base Sepolia (84532)
  web/                    Next.js 14+ App Router, TypeScript strict, Tailwind + shadcn/ui, wagmi v2, viem v2, RainbowKit
  deployments/            <chainId>.json written by deploy script: contract addresses
```

Toolchain: Foundry (forge/anvil/cast) in ~/.foundry/bin, Node 22, pnpm.
Indexing decision: **no separate indexer**. The Portfolio tab reads live state via contract reads and history via viem `getLogs` from the deploy block. Keep it client-side.
Networks: local anvil (chainId 31337) for development; Base Sepolia (84532) for the public demo. No private keys are ever committed; deploy reads `PRIVATE_KEY` from env.

## Roles (demo: deployer key holds all roles)

| Role | Contract | Can do |
|---|---|---|
| DEFAULT_ADMIN_ROLE | all | grant roles, setSystem, pause, seedReserve |
| KYC_ADMIN | ComplianceRegistry | setKYC |
| ISSUER_ROLE | RWAAssetToken | mintAsset up to maxSupply |
| OPERATOR_ROLE | RWAAssetToken | distributeProfit, enterGrace/cure/markDefaulted, fundSettlement, markSettled |
| RISK_ADMIN | RiskEngine | setConfig; override 20% price guard |
| PRICE_FEEDER | RiskEngine | setPrice within ±20% |

## Pricing model (RiskEngine)

Cash-flow: FairValue = Face × (1 − PD × LGD) / (1 + r × t/365), t = days to maturity (seconds-precise).
Settled → Face. Defaulted → PD = 100% → Face × (1 − LGD).
Commodity: spot push price, stale after maxPriceAge, ±20% guard per push unless RISK_ADMIN.
Worked example: 60 days, PD 2%, LGD 60%, r 12% → 0.988 / 1.019726 = 0.968888 USDC.

| Asset | Kind | Max LTV | Liq threshold | Liq bonus | Discount rate | PD | LGD | maxPriceAge |
|---|---|---|---|---|---|---|---|---|
| INV-ACME | CashFlow (0) | 8000 | 8500 | 500 | 1200 | 200 | 6000 | 0 |
| GOLD-1G | Commodity (1) | 7500 | 8000 | 500 | 0 | 0 | 0 | 86400 (1 day on testnet) |

## Contracts — reference implementations (implement exactly; fix only genuine compile errors and report them)

### MockUSDC.sol
ERC20 "Mock USDC"/"USDC", `decimals() = 6`, Ownable. `faucet(uint256 amount)` public, max 10_000e6 per call. `mint(address to, uint256 amount)` onlyOwner.

### ComplianceRegistry.sol
```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

contract ComplianceRegistry is AccessControl {
    bytes32 public constant KYC_ADMIN = keccak256("KYC_ADMIN");
    uint64 public constant SELF_ATTEST_TTL = 30 days;
    bool public immutable testnetSelfAttest;

    struct Identity { bool verified; bool system; uint64 expiresAt; bytes32 claimHash; }
    mapping(address => Identity) public identities;

    event KYCStatusUpdated(address indexed user, bool verified, uint64 expiresAt, bytes32 claimHash);
    event SystemAddressSet(address indexed account, bool allowed);

    constructor(address admin, bool selfAttestEnabled) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(KYC_ADMIN, admin);
        testnetSelfAttest = selfAttestEnabled;
    }

    function isVerified(address a) external view returns (bool) {
        Identity memory id = identities[a];
        return id.system || (id.verified && id.expiresAt >= block.timestamp);
    }

    function setKYC(address user, bool ok, uint64 expiresAt, bytes32 claimHash) external onlyRole(KYC_ADMIN) {
        _set(user, ok, expiresAt, claimHash);
    }

    function selfAttest(bytes32 claimHash) external {
        require(testnetSelfAttest, "self-attest disabled");
        _set(msg.sender, true, uint64(block.timestamp) + SELF_ATTEST_TTL, claimHash);
    }

    function setSystem(address a, bool ok) external onlyRole(DEFAULT_ADMIN_ROLE) {
        identities[a].system = ok;
        emit SystemAddressSet(a, ok);
    }

    function _set(address user, bool ok, uint64 expiresAt, bytes32 claimHash) internal {
        Identity storage id = identities[user];
        id.verified = ok; id.expiresAt = expiresAt; id.claimHash = claimHash;
        emit KYCStatusUpdated(user, ok, expiresAt, claimHash);
    }
}
```

### RWAAssetToken.sol
```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";

interface IComplianceRegistry { function isVerified(address) external view returns (bool); }

contract RWAAssetToken is ERC20, AccessControl, Pausable {
    using SafeERC20 for IERC20;

    bytes32 public constant ISSUER_ROLE = keccak256("ISSUER_ROLE");
    bytes32 public constant OPERATOR_ROLE = keccak256("OPERATOR_ROLE");
    uint256 private constant ACC = 1e30;
    uint64 public constant GRACE = 48 hours;

    enum Status { Active, GracePeriod, Defaulted, Settled }

    IERC20 public immutable usdc;
    IComplianceRegistry public immutable registry;
    uint256 public immutable maxSupply;         // 18-decimal token units
    uint256 public immutable faceValuePerToken; // USDC (6 dp) paid per 1e18 tokens at maturity
    uint64 public immutable maturity;
    bytes32 public immutable documentHash;      // digest of the IPFS legal pack

    Status public status;
    uint64 public graceEndsAt;
    uint256 public settlementPool;
    uint256 public accPerToken;
    uint256 private carry;
    mapping(address => uint256) public paidAcc;
    mapping(address => uint256) public owed;

    event ProfitDistributed(uint256 amount, uint256 accPerToken);
    event DividendsClaimed(address indexed account, uint256 amount);
    event StatusChanged(Status status, uint64 graceEndsAt);
    event Redeemed(address indexed holder, uint256 tokens, uint256 usdcPaid);

    constructor(
        string memory name_, string memory symbol_, address usdc_, address registry_, address admin,
        uint256 maxSupply_, uint256 faceValuePerToken_, uint64 maturity_, bytes32 documentHash_
    ) ERC20(name_, symbol_) {
        usdc = IERC20(usdc_); registry = IComplianceRegistry(registry_);
        maxSupply = maxSupply_; faceValuePerToken = faceValuePerToken_;
        maturity = maturity_; documentHash = documentHash_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(ISSUER_ROLE, admin);
        _grantRole(OPERATOR_ROLE, admin);
    }

    function _update(address from, address to, uint256 value) internal override whenNotPaused {
        if (to != address(0)) require(registry.isVerified(to), "recipient not verified");
        if (from != address(0) && to != address(0)) require(registry.isVerified(from), "sender not verified");
        if (from != address(0)) _checkpoint(from);
        if (to != address(0)) _checkpoint(to);
        super._update(from, to, value);
    }

    function _checkpoint(address a) internal {
        owed[a] = earned(a);
        paidAcc[a] = accPerToken;
    }

    function earned(address a) public view returns (uint256) {
        return owed[a] + (balanceOf(a) * (accPerToken - paidAcc[a])) / ACC;
    }

    function mintAsset(address to, uint256 amount) external onlyRole(ISSUER_ROLE) {
        require(status == Status.Active, "not active");
        require(totalSupply() + amount <= maxSupply, "cap exceeded");
        _mint(to, amount);
    }

    function distributeProfit(uint256 amount) external onlyRole(OPERATOR_ROLE) {
        uint256 supply = totalSupply();
        require(supply > 0, "no supply");
        usdc.safeTransferFrom(msg.sender, address(this), amount);
        uint256 num = amount * ACC + carry;
        accPerToken += num / supply;
        carry = num % supply;
        emit ProfitDistributed(amount, accPerToken);
    }

    function claimDividends() external returns (uint256 payout) {
        _checkpoint(msg.sender);
        payout = owed[msg.sender];
        require(payout > 0, "nothing owed");
        owed[msg.sender] = 0;
        usdc.safeTransfer(msg.sender, payout);
        emit DividendsClaimed(msg.sender, payout);
    }

    function enterGrace() external onlyRole(OPERATOR_ROLE) {
        require(status == Status.Active, "bad state");
        status = Status.GracePeriod; graceEndsAt = uint64(block.timestamp) + GRACE;
        emit StatusChanged(status, graceEndsAt);
    }

    function cure() external onlyRole(OPERATOR_ROLE) {
        require(status == Status.GracePeriod, "bad state");
        status = Status.Active; graceEndsAt = 0;
        emit StatusChanged(status, 0);
    }

    function markDefaulted() external onlyRole(OPERATOR_ROLE) {
        require(status == Status.GracePeriod && block.timestamp >= graceEndsAt, "grace running");
        status = Status.Defaulted;
        emit StatusChanged(status, graceEndsAt);
    }

    function fundSettlement(uint256 amount) external onlyRole(OPERATOR_ROLE) {
        usdc.safeTransferFrom(msg.sender, address(this), amount);
        settlementPool += amount;
    }

    function markSettled() external onlyRole(OPERATOR_ROLE) {
        require(status == Status.Active && block.timestamp >= maturity, "not matured");
        require(settlementPool >= (totalSupply() * faceValuePerToken) / 1e18, "underfunded");
        status = Status.Settled;
        emit StatusChanged(status, 0);
    }

    function redeem(uint256 amount) external returns (uint256 paid) {
        require(status == Status.Settled, "not settled");
        paid = (amount * faceValuePerToken) / 1e18;
        _burn(msg.sender, amount);
        settlementPool -= paid;
        usdc.safeTransfer(msg.sender, paid);
        emit Redeemed(msg.sender, amount, paid);
    }

    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) { _pause(); }
    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) { _unpause(); }
}
```

### RiskEngine.sol
```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

interface IRWAAsset {
    function faceValuePerToken() external view returns (uint256);
    function maturity() external view returns (uint64);
    function status() external view returns (uint8); // 0 Active, 1 Grace, 2 Defaulted, 3 Settled
}

contract RiskEngine is AccessControl {
    bytes32 public constant RISK_ADMIN = keccak256("RISK_ADMIN");
    bytes32 public constant PRICE_FEEDER = keccak256("PRICE_FEEDER");
    uint256 public constant BPS = 10_000;
    uint256 public constant MAX_MOVE_BPS = 2_000; // 20% per push

    enum Kind { CashFlow, Commodity }
    struct Config {
        Kind kind; bool listed;
        uint16 maxLtvBps; uint16 liqThresholdBps; uint16 liqBonusBps;
        uint16 discountRateBps; uint16 pdBps; uint16 lgdBps;
        uint32 maxPriceAge;
    }
    struct Price { uint256 usdPerToken; uint64 updatedAt; } // 6 dp

    mapping(address => Config) public config;
    mapping(address => Price) public spot;

    event ConfigSet(address indexed asset, Config cfg);
    event PriceSet(address indexed asset, uint256 usdPerToken);

    constructor(address admin) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(RISK_ADMIN, admin);
        _grantRole(PRICE_FEEDER, admin);
    }

    function setConfig(address asset, Config calldata c) external onlyRole(RISK_ADMIN) {
        require(c.liqThresholdBps > c.maxLtvBps, "threshold <= LTV");
        require(c.pdBps <= BPS && c.lgdBps <= BPS, "bad PD/LGD");
        require(uint256(c.liqThresholdBps) * (BPS + c.liqBonusBps) < BPS * BPS, "bonus unpayable");
        config[asset] = c;
        emit ConfigSet(asset, c);
    }

    function setPrice(address asset, uint256 usdPerToken) external onlyRole(PRICE_FEEDER) {
        uint256 old = spot[asset].usdPerToken;
        if (old != 0 && !hasRole(RISK_ADMIN, msg.sender)) {
            uint256 diff = usdPerToken > old ? usdPerToken - old : old - usdPerToken;
            require(diff * BPS <= old * MAX_MOVE_BPS, "move too large");
        }
        spot[asset] = Price(usdPerToken, uint64(block.timestamp));
        emit PriceSet(asset, usdPerToken);
    }

    /// @return USD value (6 dp) of 1e18 units of `asset`
    function fairValue(address asset) public view returns (uint256) {
        Config memory c = config[asset];
        require(c.listed, "not listed");
        if (c.kind == Kind.Commodity) {
            Price memory p = spot[asset];
            require(block.timestamp - p.updatedAt <= c.maxPriceAge, "stale price");
            return p.usdPerToken;
        }
        IRWAAsset t = IRWAAsset(asset);
        uint256 face = t.faceValuePerToken();
        uint8 s = t.status();
        if (s == 3) return face;
        uint256 pd = s == 2 ? BPS : c.pdBps;
        uint256 expected = face * (BPS - (pd * c.lgdBps) / BPS) / BPS;
        uint64 m = t.maturity();
        uint256 secs = m > block.timestamp ? m - block.timestamp : 0;
        return (expected * 365 days * BPS) / (365 days * BPS + uint256(c.discountRateBps) * secs);
    }

    function collateralValue(address asset, uint256 amount) external view returns (uint256) {
        return (amount * fairValue(asset)) / 1e18;
    }
}
```

### DefiLendingVault.sol
```solidity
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
```

### RWAMarketplace.sol
```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

interface IRegistry { function isVerified(address) external view returns (bool); }
interface IRisk { function fairValue(address) external view returns (uint256); }

contract RWAMarketplace is ReentrancyGuard {
    using SafeERC20 for IERC20;

    struct Listing { address seller; address asset; uint256 remaining; uint256 pricePerToken; }

    IERC20 public immutable usdc;
    IRegistry public immutable registry;
    IRisk public immutable risk;
    uint256 public nextId;
    mapping(uint256 => Listing) public listings;

    event Listed(uint256 indexed id, address indexed seller, address indexed asset, uint256 amount, uint256 pricePerToken);
    event Cancelled(uint256 indexed id);
    event Filled(uint256 indexed id, address indexed buyer, uint256 amount, uint256 usdcPaid, uint256 fairValueAtFill);

    constructor(address usdc_, address registry_, address risk_) {
        usdc = IERC20(usdc_); registry = IRegistry(registry_); risk = IRisk(risk_);
    }

    function list(address asset, uint256 amount, uint256 pricePerToken) external returns (uint256 id) {
        require(registry.isVerified(msg.sender), "not verified");
        require(amount > 0 && pricePerToken > 0, "bad listing");
        id = nextId++;
        listings[id] = Listing(msg.sender, asset, amount, pricePerToken);
        emit Listed(id, msg.sender, asset, amount, pricePerToken);
    }

    function cancel(uint256 id) external {
        require(listings[id].seller == msg.sender, "not seller");
        delete listings[id];
        emit Cancelled(id);
    }

    function buy(uint256 id, uint256 amount) external nonReentrant {
        Listing storage l = listings[id];
        require(amount > 0 && amount <= l.remaining, "bad amount");
        uint256 cost = Math.mulDiv(amount, l.pricePerToken, 1e18, Math.Rounding.Ceil);
        l.remaining -= amount;
        usdc.safeTransferFrom(msg.sender, l.seller, cost);
        IERC20(l.asset).safeTransferFrom(l.seller, msg.sender, amount);
        emit Filled(id, msg.sender, amount, cost, risk.fairValue(l.asset));
    }
}
```

### RWAFactory.sol
AccessControl. `mapping(bytes32 => address) public tokenByDocHash; address[] public allAssets;`
`function createAsset(string name, string symbol, address usdc, address registry, address admin, uint256 maxSupply, uint256 faceValuePerToken, uint64 maturity, bytes32 documentHash) external onlyRole(DEFAULT_ADMIN_ROLE) returns (address)` — reverts "document already tokenized" if hash used; deploys `new RWAAssetToken(...)` passing `admin`; records; emits `AssetCreated(address indexed token, bytes32 indexed documentHash, string symbol)`. `function assetCount() view returns (uint256)`.

## Deployment order (script/Deploy.s.sol)

1. MockUSDC  2. ComplianceRegistry(admin, true)  3. RiskEngine(admin)
4. RWAFactory → INV-ACME (maxSupply 100_000e18, face 1e6, maturity = block.timestamp + MATURITY_DELAY (env, default 600s), documentHash = keccak256("ipfs://INV-ACME-legal-pack")) and GOLD-1G (maxSupply 1_000e18, face 0, maturity type(uint64).max, documentHash keccak256("ipfs://GOLD-1G-vault-audit"))
5. DefiLendingVault(usdc, registry, risk, admin)  6. RWAMarketplace(usdc, registry, risk)
7. registry.setSystem(vault, true)
8. risk.setConfig for both (table above); risk.setPrice(GOLD-1G, 65e6)
9. Deployer self-KYC (setKYC, expiry +365d); mint 100_000e18 INV-ACME and 1_000e18 GOLD-1G to deployer (SPV); mint 1_000_000e6 MockUSDC to deployer; approve marketplace; list 10_000e18 INV-ACME at 0.98e6 and 500e18 GOLD-1G at 65e6.
10. Write `deployments/<chainId>.json`: { chainId, deployBlock, MockUSDC, ComplianceRegistry, RiskEngine, RWAFactory, INV_ACME, GOLD_1G, DefiLendingVault, RWAMarketplace }.

## Demo script (must reproduce exactly; integration test asserts these)

Setup: INV-ACME maturity already passed (t = 0) → fair value 0.988. SPV listed 10,000 INV-ACME at $0.98. No reserve seeding.

| # | Action | Expected |
|---|---|---|
| 1 | A, B faucet 10,000 USDC each, selfAttest | both verified |
| 2 | B supply 5,000 | B shares 5,000; cash 5,000 |
| 3 | A buys 4,000 INV-ACME @0.98 | A pays 3,920; A USDC 6,080 |
| 4 | A deposits 4,000, borrows 2,500 | collateral value 3,952; LTV 63.3%; HF ≈ 1.3437; util 50%; rate 700 bps |
| 5 | Operator distributeProfit(2,500); sync(A) | A's 4,000 earn 100 → debt ≈ 2,400; HF ≈ 1.40 |
| 6 | RISK_ADMIN sets INV-ACME PD 5000 | fair 0.70; collateral 2,800; HF ≈ 0.9917 |
| 7 | B liquidate(A, 1,200) | B gets 1,800 tokens; A keeps 2,200, debt ≈ 1,200, HF ≈ 1.09 |
| 8 | Operator fundSettlement(100,000), markSettled; settleCollateral(A); B redeem(1,800) | A receives ≈ 1,000; B receives 1,800 |
End: A ≈ 9,580 USDC; B 5,600 USDC + 5,000 shares; lenders lose nothing. ("≈" = within 1 USDC due to interest.)

## Frontend (web/) — 5 tabs

Top bar: RainbowKit connect, network, KYC badge (with expiry).
1. **Portfolio** (default): net worth; per-asset rows = wallet balance + locked collateral, fair value, value; claimable dividends (token `earned` + vault `divClaimable`); loans (debt, HF gauge green >1.5 / amber 1.1–1.5 / red <1.1, liquidation price = debt ÷ (collateral × threshold)); LP shares + value + APR; activity history from getLogs with explorer links.
2. **Onboarding**: KYC status + "Testnet self-attest" (clearly labelled shortcut), USDC faucet.
3. **Market**: asset cards (face, fair value, discount, PD, LGD, maturity, LTV/threshold, documentHash), order book with premium/discount vs fair value, list / buy (partial) / cancel; hide listings where seller balance or allowance < remaining.
4. **Vault**: supply/withdraw (APR, utilisation, TVL); deposit collateral + borrow with max-borrow preview; repay; withdraw collateral; claim dividends; sync; liquidation queue (positions with HF < 1) with Liquidate button.
5. **Admin** (only shown to role holders): distribute cash flow, set PD / gold price, enter grace / cure / default, fund settlement, mark settled, mint, setKYC.

Contract addresses come from `deployments/<chainId>.json` copied into `web/src/config/`. ABIs exported from `contracts/out` into `web/src/abi/*.ts` (as const). Every write: approve handshake when needed, toast with tx hash + explorer link, readable revert reasons.
