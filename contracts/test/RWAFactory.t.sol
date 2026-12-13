// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {BaseTest} from "./BaseTest.sol";
import {RWAAssetToken} from "../src/RWAAssetToken.sol";

contract RWAFactoryTest is BaseTest {
    function test_baseDeploymentRegistersAssets() public view {
        assertEq(factory.assetCount(), 2);
        assertEq(factory.allAssets(0), address(acme));
        assertEq(factory.allAssets(1), address(gold));
        assertEq(factory.tokenByDocHash(ACME_DOC), address(acme));
        assertEq(factory.tokenByDocHash(GOLD_DOC), address(gold));
        assertEq(acme.maxSupply(), 100_000e18);
        assertEq(acme.faceValuePerToken(), 1e6);
        assertEq(acme.documentHash(), ACME_DOC);
        assertTrue(acme.hasRole(acme.ISSUER_ROLE(), deployer));
        assertTrue(acme.hasRole(acme.OPERATOR_ROLE(), deployer));
    }

    function test_duplicateDocumentHashReverts() public {
        vm.prank(deployer);
        vm.expectRevert(bytes("document already tokenized"));
        factory.createAsset("x", "X", address(usdc), address(registry), deployer, 1e18, 1e6, 1, ACME_DOC);
    }

    function test_createAsset_adminOnly() public {
        bytes32 role = factory.DEFAULT_ADMIN_ROLE();
        _expectUnauthorized(alice, role);
        vm.prank(alice);
        factory.createAsset("x", "X", address(usdc), address(registry), alice, 1e18, 1e6, 1, keccak256("new"));
    }

    function test_createAsset_emitsAndRecords() public {
        bytes32 doc = keccak256("new-doc");
        vm.recordLogs();
        RWAAssetToken t = _newAsset(10e18, 1e6, uint64(block.timestamp + 1 days), doc, 0);
        assertEq(factory.tokenByDocHash(doc), address(t));
        assertEq(factory.assetCount(), 3);
        assertEq(t.symbol(), "XTRA");
    }
}
