// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {BaseTest} from "./BaseTest.sol";
import {RWAAssetToken} from "../src/RWAAssetToken.sol";

contract RWAAssetTokenTest is BaseTest {
    function setUp() public override {
        super.setUp();
        _onboard(alice, 0);
        _onboard(bob, 0);
    }

    // ------------------------------------------------------------ compliance gating

    function test_transfer_unverifiedRecipientReverts() public {
        vm.prank(deployer);
        vm.expectRevert(bytes("recipient not verified"));
        acme.transfer(dave, 1e18);
    }

    function test_transfer_unverifiedSenderReverts() public {
        _giveAcme(alice, 100e18);
        vm.prank(deployer);
        registry.setKYC(alice, false, 0, bytes32(0));
        vm.prank(alice);
        vm.expectRevert(bytes("sender not verified"));
        acme.transfer(bob, 1e18);
    }

    function test_transfer_expiredSenderReverts() public {
        _giveAcme(alice, 100e18);
        vm.prank(deployer);
        registry.setKYC(alice, true, uint64(block.timestamp + 1 days), bytes32(0));
        vm.warp(block.timestamp + 1 days + 1);
        vm.prank(alice);
        vm.expectRevert(bytes("sender not verified"));
        acme.transfer(bob, 1e18);
    }

    function test_mint_unverifiedRecipientReverts() public {
        RWAAssetToken t = _newAsset(100e18, 1e6, uint64(block.timestamp + 1 days), keccak256("mv"), 0);
        vm.prank(deployer);
        vm.expectRevert(bytes("recipient not verified"));
        t.mintAsset(dave, 1);
    }

    function test_expiredKycHolder_canStillRedeemAfterSettlement() public {
        // alice self-attests (30d), gets tokens, KYC then lapses
        address eve = makeAddr("eve");
        vm.prank(eve);
        registry.selfAttest(bytes32("eve"));
        _giveAcme(eve, 1_000e18);

        _pastMaturity();
        _fundAndSettle();
        vm.warp(block.timestamp + 31 days);
        assertFalse(registry.isVerified(eve));

        // cannot transfer ...
        vm.prank(eve);
        vm.expectRevert(bytes("sender not verified"));
        acme.transfer(bob, 1e18);

        // ... but can redeem at par
        uint256 before = usdc.balanceOf(eve);
        vm.prank(eve);
        uint256 paid = acme.redeem(1_000e18);
        assertEq(paid, 1_000e6);
        assertEq(usdc.balanceOf(eve) - before, 1_000e6);
        assertEq(acme.balanceOf(eve), 0);
    }

    // ------------------------------------------------------------ supply cap / minting

    function test_maxSupplyCap() public {
        assertEq(acme.totalSupply(), acme.maxSupply());
        vm.prank(deployer);
        vm.expectRevert(bytes("cap exceeded"));
        acme.mintAsset(deployer, 1);

        RWAAssetToken t = _newAsset(100e18, 1e6, uint64(block.timestamp + 1 days), keccak256("cap"), 0);
        vm.startPrank(deployer);
        t.mintAsset(deployer, 60e18);
        t.mintAsset(deployer, 40e18); // exactly at cap
        vm.expectRevert(bytes("cap exceeded"));
        t.mintAsset(deployer, 1);
        vm.stopPrank();
        assertEq(t.totalSupply(), 100e18);
    }

    function test_mint_onlyIssuer() public {
        bytes32 role = acme.ISSUER_ROLE();
        RWAAssetToken t = _newAsset(100e18, 1e6, uint64(block.timestamp + 1 days), keccak256("iss"), 0);
        _expectUnauthorized(alice, role);
        vm.prank(alice);
        t.mintAsset(alice, 1e18);
    }

    function test_mint_revertsWhenNotActive() public {
        RWAAssetToken t = _newAsset(100e18, 1e6, uint64(block.timestamp + 1 days), keccak256("na"), 10e18);
        vm.startPrank(deployer);
        t.enterGrace();
        vm.expectRevert(bytes("not active"));
        t.mintAsset(deployer, 1e18);
        t.cure();
        t.mintAsset(deployer, 1e18); // active again
        vm.stopPrank();
    }

    // ------------------------------------------------------------ dividends

    function test_dividends_accumulatorAcrossTransfers() public {
        // supply 100_000: deployer 50k, alice 40k, bob 10k
        _giveAcme(alice, 40_000e18);
        _giveAcme(bob, 10_000e18);

        vm.prank(deployer);
        acme.distributeProfit(1_000e6);
        assertEq(acme.earned(alice), 400e6);
        assertEq(acme.earned(bob), 100e6);
        assertEq(acme.earned(deployer), 500e6);

        // alice moves 20k to bob; her accrued 400 must stay hers, bob's 100 stays his
        vm.prank(alice);
        acme.transfer(bob, 20_000e18);
        assertEq(acme.earned(alice), 400e6);
        assertEq(acme.earned(bob), 100e6);

        vm.prank(deployer);
        acme.distributeProfit(1_000e6);
        assertEq(acme.earned(alice), 400e6 + 200e6);
        assertEq(acme.earned(bob), 100e6 + 300e6);
        assertEq(acme.earned(deployer), 1_000e6);

        // late joiner earns nothing from past distributions
        address late = carol;
        _kyc(late);
        vm.prank(bob);
        acme.transfer(late, 30_000e18);
        assertEq(acme.earned(late), 0);
        assertEq(acme.earned(bob), 400e6); // bob keeps what he earned while holding

        uint256 a0 = usdc.balanceOf(alice);
        vm.prank(alice);
        assertEq(acme.claimDividends(), 600e6);
        assertEq(usdc.balanceOf(alice) - a0, 600e6);
        assertEq(acme.earned(alice), 0);

        vm.prank(alice);
        vm.expectRevert(bytes("nothing owed"));
        acme.claimDividends();

        uint256 b0 = usdc.balanceOf(bob);
        vm.prank(bob);
        acme.claimDividends();
        assertEq(usdc.balanceOf(bob) - b0, 400e6);
    }

    function test_distributeProfit_onlyOperator_andNeedsSupply() public {
        bytes32 role = acme.OPERATOR_ROLE();
        _expectUnauthorized(alice, role);
        vm.prank(alice);
        acme.distributeProfit(1e6);

        RWAAssetToken t = _newAsset(10e18, 1e6, uint64(block.timestamp + 1 days), keccak256("ns"), 0);
        vm.prank(deployer);
        vm.expectRevert(bytes("no supply"));
        t.distributeProfit(1e6);
    }

    /// @dev Dividends never overpay and rounding dust stays bounded under arbitrary transfers/distributions.
    function testFuzz_dividends_neverOverpay_dustBounded(
        uint256 t1,
        uint256 t2,
        uint256 t3,
        uint256 d1,
        uint256 d2,
        uint256 d3,
        uint256 d4
    ) public {
        vm.prank(deployer);
        usdc.mint(deployer, 100_000_000e6);
        _kyc(carol);

        uint256 distributed;
        distributed += _dist(d1);

        t1 = bound(t1, 0, acme.balanceOf(deployer));
        vm.prank(deployer);
        acme.transfer(alice, t1);
        distributed += _dist(d2);

        t2 = bound(t2, 0, acme.balanceOf(alice));
        vm.prank(alice);
        acme.transfer(bob, t2);
        distributed += _dist(d3);

        t3 = bound(t3, 0, acme.balanceOf(deployer));
        vm.prank(deployer);
        acme.transfer(bob, t3);
        distributed += _dist(d4);

        uint256 claimed;
        address[3] memory holders = [deployer, alice, bob];
        uint256 sumEarned;
        for (uint256 i; i < 3; i++) {
            sumEarned += acme.earned(holders[i]);
        }
        assertLe(sumEarned, distributed, "earned > distributed");
        for (uint256 i; i < 3; i++) {
            if (acme.earned(holders[i]) > 0) {
                vm.prank(holders[i]);
                claimed += acme.claimDividends();
            }
        }
        assertEq(claimed, sumEarned);
        assertLe(claimed, distributed, "claimed > distributed");
        // each holder loses < 1 wei per checkpoint segment (<= 4 segments each) + sub-wei carry
        assertLe(distributed - claimed, 16, "dust unbounded");
        assertEq(usdc.balanceOf(address(acme)), distributed - claimed, "token balance mismatch");
    }

    function _dist(uint256 amt) internal returns (uint256) {
        amt = bound(amt, 1, 1_000_000e6);
        vm.prank(deployer);
        acme.distributeProfit(amt);
        return amt;
    }

    // ------------------------------------------------------------ lifecycle

    function test_markDefaulted_revertsBefore48h_worksAfter() public {
        vm.startPrank(deployer);
        vm.expectRevert(bytes("grace running")); // still Active
        acme.markDefaulted();

        acme.enterGrace();
        assertEq(uint8(acme.status()), 1);
        assertEq(acme.graceEndsAt(), block.timestamp + 48 hours);

        vm.expectRevert(bytes("grace running"));
        acme.markDefaulted();

        vm.warp(block.timestamp + 48 hours - 1);
        vm.expectRevert(bytes("grace running"));
        acme.markDefaulted();

        vm.warp(block.timestamp + 1);
        acme.markDefaulted();
        assertEq(uint8(acme.status()), 2);
        vm.stopPrank();
    }

    function test_cure() public {
        vm.startPrank(deployer);
        vm.expectRevert(bytes("bad state"));
        acme.cure(); // not in grace
        acme.enterGrace();
        vm.expectRevert(bytes("bad state"));
        acme.enterGrace(); // already in grace
        acme.cure();
        assertEq(uint8(acme.status()), 0);
        assertEq(acme.graceEndsAt(), 0);
        // defaulted cannot be cured
        acme.enterGrace();
        vm.warp(block.timestamp + 48 hours);
        acme.markDefaulted();
        vm.expectRevert(bytes("bad state"));
        acme.cure();
        vm.stopPrank();
    }

    function test_lifecycle_onlyOperator() public {
        bytes32 role = acme.OPERATOR_ROLE();
        _expectUnauthorized(alice, role);
        vm.prank(alice);
        acme.enterGrace();
        _expectUnauthorized(alice, role);
        vm.prank(alice);
        acme.cure();
        _expectUnauthorized(alice, role);
        vm.prank(alice);
        acme.markSettled();
    }

    function test_markSettled_revertsBeforeMaturity() public {
        vm.startPrank(deployer);
        acme.fundSettlement(100_000e6);
        vm.expectRevert(bytes("not matured"));
        acme.markSettled();
        vm.stopPrank();
    }

    function test_markSettled_revertsWhenUnderfunded() public {
        _pastMaturity();
        vm.startPrank(deployer);
        acme.fundSettlement(100_000e6 - 1);
        vm.expectRevert(bytes("underfunded"));
        acme.markSettled();
        acme.fundSettlement(1);
        acme.markSettled();
        vm.stopPrank();
        assertEq(uint8(acme.status()), 3);
    }

    function test_markSettled_revertsWhenNotActive() public {
        _pastMaturity();
        vm.startPrank(deployer);
        acme.fundSettlement(100_000e6);
        acme.enterGrace();
        vm.expectRevert(bytes("not matured"));
        acme.markSettled();
        vm.stopPrank();
    }

    function test_redeem_paysPar() public {
        _giveAcme(alice, 2_500e18);
        vm.prank(alice);
        vm.expectRevert(bytes("not settled"));
        acme.redeem(1e18);

        _pastMaturity();
        _fundAndSettle();

        uint256 pool = acme.settlementPool();
        uint256 a0 = usdc.balanceOf(alice);
        vm.prank(alice);
        uint256 paid = acme.redeem(1_000e18);
        assertEq(paid, 1_000e6); // face 1.0 per token
        assertEq(usdc.balanceOf(alice) - a0, 1_000e6);
        assertEq(acme.balanceOf(alice), 1_500e18);
        assertEq(acme.settlementPool(), pool - 1_000e6);

        vm.prank(alice);
        acme.redeem(1_500e18);
        assertEq(acme.balanceOf(alice), 0);
        assertEq(usdc.balanceOf(alice) - a0, 2_500e6);

        // pool always covers every remaining token
        assertEq(acme.settlementPool(), (acme.totalSupply() * acme.faceValuePerToken()) / 1e18);
    }

    function test_redeem_cannotExceedBalance() public {
        _pastMaturity();
        _fundAndSettle();
        vm.prank(alice);
        vm.expectRevert();
        acme.redeem(1e18);
    }

    function test_settledAssetDividendsStillClaimable() public {
        _giveAcme(alice, 10_000e18);
        vm.prank(deployer);
        acme.distributeProfit(1_000e6);
        _pastMaturity();
        _fundAndSettle();
        vm.prank(alice);
        acme.redeem(10_000e18);
        // earned before redeem is preserved by checkpointing in _update
        assertEq(acme.earned(alice), 100e6);
        vm.prank(alice);
        assertEq(acme.claimDividends(), 100e6);
    }

    // ------------------------------------------------------------ pause

    function test_pause_blocksTransfers() public {
        _giveAcme(alice, 100e18);
        bytes32 role = acme.DEFAULT_ADMIN_ROLE();
        _expectUnauthorized(alice, role);
        vm.prank(alice);
        acme.pause();

        vm.prank(deployer);
        acme.pause();
        vm.prank(alice);
        vm.expectRevert(Pausable.EnforcedPause.selector);
        acme.transfer(bob, 1e18);
        vm.prank(deployer);
        vm.expectRevert(Pausable.EnforcedPause.selector);
        acme.mintAsset(alice, 0);

        vm.prank(deployer);
        acme.unpause();
        vm.prank(alice);
        acme.transfer(bob, 1e18);
        assertEq(acme.balanceOf(bob), 1e18);
    }
}
