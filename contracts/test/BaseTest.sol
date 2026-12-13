// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {MockUSDC} from "../src/MockUSDC.sol";
import {ComplianceRegistry} from "../src/ComplianceRegistry.sol";
import {RiskEngine} from "../src/RiskEngine.sol";
import {RWAFactory} from "../src/RWAFactory.sol";
import {RWAAssetToken} from "../src/RWAAssetToken.sol";
import {DefiLendingVault} from "../src/DefiLendingVault.sol";
import {RWAMarketplace} from "../src/RWAMarketplace.sol";

/// @notice Shared fixture: deploys the full system in SPEC deployment order with the SPEC risk
/// configs. `deployer` holds every role and acts as SPV / operator / risk admin.
abstract contract BaseTest is Test {
    uint256 internal constant START = 1_700_000_000;
    uint256 internal constant MATURITY_DELAY = 600;
    bytes32 internal constant ACME_DOC = keccak256("ipfs://INV-ACME-legal-pack");
    bytes32 internal constant GOLD_DOC = keccak256("ipfs://GOLD-1G-vault-audit");

    address internal deployer = makeAddr("deployer");
    address internal alice = makeAddr("alice"); // "A" in the demo
    address internal bob = makeAddr("bob"); // "B" in the demo
    address internal carol = makeAddr("carol");
    address internal dave = makeAddr("dave"); // never KYC'd unless a test says so

    MockUSDC internal usdc;
    ComplianceRegistry internal registry;
    RiskEngine internal risk;
    RWAFactory internal factory;
    RWAAssetToken internal acme; // INV-ACME, face 1 USDC, 100_000e18 cap
    RWAAssetToken internal gold; // GOLD-1G, 1_000e18 cap
    DefiLendingVault internal vault;
    RWAMarketplace internal market;

    uint256 internal acmeListingId; // 10_000e18 @ 0.98
    uint256 internal goldListingId; // 500e18 @ 65

    function setUp() public virtual {
        vm.warp(START);
        vm.startPrank(deployer);
        // 1-3
        usdc = new MockUSDC();
        registry = new ComplianceRegistry(deployer, true);
        risk = new RiskEngine(deployer);
        // 4
        factory = new RWAFactory(deployer);
        acme = RWAAssetToken(
            factory.createAsset(
                "INV-ACME Invoice", "INV-ACME", address(usdc), address(registry), deployer,
                100_000e18, 1e6, uint64(block.timestamp + MATURITY_DELAY), ACME_DOC
            )
        );
        gold = RWAAssetToken(
            factory.createAsset(
                "GOLD-1G Vaulted Gold", "GOLD-1G", address(usdc), address(registry), deployer,
                1_000e18, 0, type(uint64).max, GOLD_DOC
            )
        );
        // 5-6
        vault = new DefiLendingVault(address(usdc), address(registry), address(risk), deployer);
        market = new RWAMarketplace(address(usdc), address(registry), address(risk));
        // 7
        registry.setSystem(address(vault), true);
        // 8
        risk.setConfig(address(acme), acmeCfg(200));
        risk.setConfig(address(gold), goldCfg());
        risk.setPrice(address(gold), 65e6);
        // 9
        registry.setKYC(deployer, true, uint64(block.timestamp + 365 days), keccak256("spv"));
        acme.mintAsset(deployer, 100_000e18);
        gold.mintAsset(deployer, 1_000e18);
        usdc.mint(deployer, 1_000_000e6);
        acme.approve(address(market), type(uint256).max);
        gold.approve(address(market), type(uint256).max);
        usdc.approve(address(acme), type(uint256).max);
        usdc.approve(address(gold), type(uint256).max);
        usdc.approve(address(vault), type(uint256).max);
        acmeListingId = market.list(address(acme), 10_000e18, 0.98e6);
        goldListingId = market.list(address(gold), 500e18, 65e6);
        vm.stopPrank();
    }

    // ------------------------------------------------------------------ configs

    function acmeCfg(uint16 pd) internal pure returns (RiskEngine.Config memory) {
        return RiskEngine.Config(RiskEngine.Kind.CashFlow, true, 8000, 8500, 500, 1200, pd, 6000, 0);
    }

    function goldCfg() internal pure returns (RiskEngine.Config memory) {
        return RiskEngine.Config(RiskEngine.Kind.Commodity, true, 7500, 8000, 500, 0, 0, 0, 86400);
    }

    // ------------------------------------------------------------------ helpers

    /// @dev KYC via the admin path with a long expiry (so long vm.warp tests never expire users).
    function _kyc(address u) internal {
        vm.prank(deployer);
        registry.setKYC(u, true, uint64(block.timestamp + 5 * 365 days), keccak256(abi.encode(u)));
    }

    function _fund(address u, uint256 amt) internal {
        vm.prank(deployer);
        usdc.mint(u, amt);
    }

    function _approveAll(address u) internal {
        vm.startPrank(u);
        usdc.approve(address(vault), type(uint256).max);
        usdc.approve(address(market), type(uint256).max);
        acme.approve(address(vault), type(uint256).max);
        gold.approve(address(vault), type(uint256).max);
        vm.stopPrank();
    }

    function _onboard(address u, uint256 usdcAmt) internal {
        _kyc(u);
        _fund(u, usdcAmt);
        _approveAll(u);
    }

    function _giveAcme(address to, uint256 amt) internal {
        vm.prank(deployer);
        acme.transfer(to, amt);
    }

    function _setAcmePd(uint16 pd) internal {
        vm.prank(deployer);
        risk.setConfig(address(acme), acmeCfg(pd));
    }

    function _pastMaturity() internal {
        vm.warp(uint256(acme.maturity()) + 1);
    }

    function _fundAndSettle() internal {
        vm.startPrank(deployer);
        acme.fundSettlement(100_000e6);
        acme.markSettled();
        vm.stopPrank();
    }

    function _expectUnauthorized(address who, bytes32 role) internal {
        vm.expectRevert(abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, who, role));
    }

    /// @dev Create an extra cash-flow asset (config = INV-ACME's, PD 200) and mint `supply` to deployer.
    function _newAsset(uint256 maxSupply, uint256 face, uint64 maturity, bytes32 doc, uint256 mintAmt)
        internal
        returns (RWAAssetToken t)
    {
        vm.startPrank(deployer);
        t = RWAAssetToken(
            factory.createAsset("Extra", "XTRA", address(usdc), address(registry), deployer, maxSupply, face, maturity, doc)
        );
        risk.setConfig(address(t), acmeCfg(200));
        if (mintAmt > 0) t.mintAsset(deployer, mintAmt);
        vm.stopPrank();
    }
}
