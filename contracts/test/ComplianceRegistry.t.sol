// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {BaseTest} from "./BaseTest.sol";
import {ComplianceRegistry} from "../src/ComplianceRegistry.sol";

contract ComplianceRegistryTest is BaseTest {
    function test_setKYC_onlyKycAdmin() public {
        bytes32 role = registry.KYC_ADMIN();
        _expectUnauthorized(alice, role);
        vm.prank(alice);
        registry.setKYC(alice, true, uint64(block.timestamp + 1 days), bytes32(0));
        assertFalse(registry.isVerified(alice));

        vm.prank(deployer);
        registry.setKYC(alice, true, uint64(block.timestamp + 1 days), bytes32("claim"));
        assertTrue(registry.isVerified(alice));
        (bool verified, bool system, uint64 exp, bytes32 claim) = registry.identities(alice);
        assertTrue(verified);
        assertFalse(system);
        assertEq(exp, block.timestamp + 1 days);
        assertEq(claim, bytes32("claim"));
    }

    function test_setKYC_canRevoke() public {
        _kyc(alice);
        assertTrue(registry.isVerified(alice));
        vm.prank(deployer);
        registry.setKYC(alice, false, 0, bytes32(0));
        assertFalse(registry.isVerified(alice));
    }

    function test_kycAdminRoleCanBeGranted() public {
        bytes32 role = registry.KYC_ADMIN();
        vm.prank(deployer);
        registry.grantRole(role, bob);
        vm.prank(bob);
        registry.setKYC(alice, true, uint64(block.timestamp + 1 days), bytes32(0));
        assertTrue(registry.isVerified(alice));
    }

    function test_setKYC_expiryViaWarp() public {
        vm.prank(deployer);
        registry.setKYC(alice, true, uint64(block.timestamp + 10 days), bytes32(0));
        vm.warp(block.timestamp + 10 days); // expiresAt >= now is still valid
        assertTrue(registry.isVerified(alice));
        vm.warp(block.timestamp + 1);
        assertFalse(registry.isVerified(alice));
    }

    function test_selfAttest_verifiesFor30Days() public {
        assertTrue(registry.testnetSelfAttest());
        assertEq(registry.SELF_ATTEST_TTL(), 30 days);
        uint256 t0 = block.timestamp;
        vm.prank(alice);
        registry.selfAttest(bytes32("me"));
        assertTrue(registry.isVerified(alice));
        (bool verified,, uint64 exp, bytes32 claim) = registry.identities(alice);
        assertTrue(verified);
        assertEq(exp, t0 + 30 days);
        assertEq(claim, bytes32("me"));

        vm.warp(t0 + 30 days);
        assertTrue(registry.isVerified(alice));
        vm.warp(t0 + 30 days + 1);
        assertFalse(registry.isVerified(alice));

        // can re-attest after expiry
        vm.prank(alice);
        registry.selfAttest(bytes32("me2"));
        assertTrue(registry.isVerified(alice));
    }

    function test_selfAttest_disabledWhenConstructedFalse() public {
        ComplianceRegistry strict = new ComplianceRegistry(deployer, false);
        assertFalse(strict.testnetSelfAttest());
        vm.prank(alice);
        vm.expectRevert(bytes("self-attest disabled"));
        strict.selfAttest(bytes32(0));
        assertFalse(strict.isVerified(alice));
        // admin path still works
        vm.prank(deployer);
        strict.setKYC(alice, true, uint64(block.timestamp + 1 days), bytes32(0));
        assertTrue(strict.isVerified(alice));
    }

    function test_setSystem_adminOnly_andAlwaysVerified() public {
        address sys = makeAddr("sys");
        assertFalse(registry.isVerified(sys));
        bytes32 adminRole = registry.DEFAULT_ADMIN_ROLE();
        _expectUnauthorized(alice, adminRole);
        vm.prank(alice);
        registry.setSystem(sys, true);

        vm.prank(deployer);
        registry.setSystem(sys, true);
        assertTrue(registry.isVerified(sys));
        vm.warp(block.timestamp + 1000 days); // system addresses never expire
        assertTrue(registry.isVerified(sys));

        vm.prank(deployer);
        registry.setSystem(sys, false);
        assertFalse(registry.isVerified(sys));
    }

    function test_vaultIsSystemAddressAfterDeploy() public view {
        assertTrue(registry.isVerified(address(vault)));
    }

    function test_deployerHoldsRoles() public view {
        assertTrue(registry.hasRole(registry.DEFAULT_ADMIN_ROLE(), deployer));
        assertTrue(registry.hasRole(registry.KYC_ADMIN(), deployer));
    }
}
