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
