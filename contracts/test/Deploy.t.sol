// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Deploy} from "../script/Deploy.s.sol";

/// @notice Deploy.s.sol chain gating: anvil personas only on 31337 (addresses unchanged), nothing seeded to the
/// public anvil accounts on any other chain, and public anvil keys / addresses refused there.
contract DeployScriptTest is Test {
    string internal constant ANVIL_MNEMONIC = "test test test test test test test test test test test junk";
    uint256 internal constant BASE_SEPOLIA = 84532;

    Deploy internal script;

    function setUp() public {
        script = new Deploy();
    }

    function _anvilKey(uint32 i) internal pure returns (uint256) {
        return vm.deriveKey(ANVIL_MNEMONIC, i);
    }

    function test_isAnvilDefault_matchesMnemonic() public view {
        for (uint32 i = 0; i < 10; i++) {
            assertTrue(script.isAnvilDefault(vm.addr(_anvilKey(i))), "anvil account listed");
        }
        assertFalse(script.isAnvilDefault(vm.addr(_anvilKey(10))), "account 10 not listed");
        assertFalse(script.isAnvilDefault(address(0)));
    }

    function test_anvil_seedsPersonas_andKeepsCommittedAddresses() public {
        Deploy.Deployed memory d = script.deploy(_anvilKey(0), 600, address(0));
        address issuer = vm.addr(_anvilKey(3));
        address debtor = vm.addr(_anvilKey(4));
        address desk = vm.addr(_anvilKey(5));
        assertTrue(d.onboarding.hasRole(d.onboarding.VALIDATOR_ROLE(), desk), "desk is validator");
        assertEq(d.usdc.balanceOf(issuer), 10_000e6);
        assertEq(d.usdc.balanceOf(debtor), 100_000e6);
        assertEq(d.usdc.balanceOf(desk), 1_000e6);

        string memory json = vm.readFile("../deployments/31337.json");
        assertEq(address(d.usdc), vm.parseJsonAddress(json, ".MockUSDC"));
        assertEq(address(d.registry), vm.parseJsonAddress(json, ".ComplianceRegistry"));
        assertEq(address(d.risk), vm.parseJsonAddress(json, ".RiskEngine"));
        assertEq(address(d.factory), vm.parseJsonAddress(json, ".RWAFactory"));
        assertEq(address(d.inv), vm.parseJsonAddress(json, ".INV_ACME"));
        assertEq(address(d.gold), vm.parseJsonAddress(json, ".GOLD_1G"));
        assertEq(address(d.vault), vm.parseJsonAddress(json, ".DefiLendingVault"));
        assertEq(address(d.market), vm.parseJsonAddress(json, ".RWAMarketplace"));
        assertEq(address(d.onboarding), vm.parseJsonAddress(json, ".AssetOnboarding"));
        assertEq(address(d.onboardingLens), vm.parseJsonAddress(json, ".AssetOnboardingLens"));
    }

    function test_publicChain_seedsNoPersonas() public {
        vm.chainId(BASE_SEPOLIA);
        (address deployer, uint256 pk) = makeAddrAndKey("testnet-deployer");
        Deploy.Deployed memory d = script.deploy(pk, 600, address(0));
        bytes32 role = d.onboarding.VALIDATOR_ROLE();
        for (uint32 i = 0; i < 10; i++) {
            address a = vm.addr(_anvilKey(i));
            assertFalse(d.onboarding.hasRole(role, a), "no anvil validator");
            assertFalse(d.onboarding.hasRole(d.onboarding.DEFAULT_ADMIN_ROLE(), a), "no anvil admin");
            assertEq(d.usdc.balanceOf(a), 0, "no USDC to anvil accounts");
            assertFalse(d.registry.isVerified(a), "no KYC for anvil accounts");
        }
        assertTrue(d.onboarding.hasRole(d.onboarding.DEFAULT_ADMIN_ROLE(), deployer), "deployer is admin");
        assertFalse(d.onboarding.hasRole(role, deployer), "deployer is not validator");
    }

    function test_publicChain_grantsValidatorFromEnvOnly() public {
        vm.chainId(BASE_SEPOLIA);
        (, uint256 pk) = makeAddrAndKey("testnet-deployer");
        address desk = makeAddr("testnet-validation-desk");
        Deploy.Deployed memory d = script.deploy(pk, 600, desk);
        assertTrue(d.onboarding.hasRole(d.onboarding.VALIDATOR_ROLE(), desk), "validator granted");
        assertEq(d.usdc.balanceOf(desk), 0, "no USDC seeded");
        assertFalse(d.onboarding.hasRole(d.onboarding.VALIDATOR_ROLE(), vm.addr(_anvilKey(5))), "anvil desk not granted");
    }

    function test_publicChain_rejectsAnvilDeployerKey() public {
        vm.chainId(BASE_SEPOLIA);
        uint256 pk0 = _anvilKey(0);
        vm.expectRevert(bytes("Deploy: PRIVATE_KEY is a public anvil key; use a fresh testnet wallet"));
        script.deploy(pk0, 600, address(0));
    }

    function test_publicChain_rejectsAnvilValidator() public {
        vm.chainId(BASE_SEPOLIA);
        (, uint256 pk) = makeAddrAndKey("testnet-deployer");
        address anvilDesk = vm.addr(_anvilKey(5));
        vm.expectRevert(bytes("Deploy: VALIDATOR_ADDRESS is a public anvil account"));
        script.deploy(pk, 600, anvilDesk);
    }

    function test_publicChain_rejectsValidatorEqualToDeployer() public {
        vm.chainId(BASE_SEPOLIA);
        (address deployer, uint256 pk) = makeAddrAndKey("testnet-deployer");
        vm.expectRevert(bytes("Deploy: VALIDATOR_ADDRESS must differ from the deployer (admin)"));
        script.deploy(pk, 600, deployer);
    }
}
