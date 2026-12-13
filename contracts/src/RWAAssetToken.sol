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
