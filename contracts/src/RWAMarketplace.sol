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
