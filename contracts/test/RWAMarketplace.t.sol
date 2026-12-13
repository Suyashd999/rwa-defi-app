// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {BaseTest} from "./BaseTest.sol";

contract RWAMarketplaceTest is BaseTest {
    function setUp() public override {
        super.setUp();
        _onboard(alice, 10_000e6);
        _onboard(bob, 10_000e6);
    }

    function _remaining(uint256 id) internal view returns (uint256 r) {
        (, , r,) = market.listings(id);
    }

    function test_deployerListingsExist() public view {
        (address seller, address asset, uint256 rem, uint256 price) = market.listings(acmeListingId);
        assertEq(seller, deployer);
        assertEq(asset, address(acme));
        assertEq(rem, 10_000e18);
        assertEq(price, 0.98e6);
        (seller, asset, rem, price) = market.listings(goldListingId);
        assertEq(asset, address(gold));
        assertEq(rem, 500e18);
        assertEq(price, 65e6);
        assertEq(market.nextId(), 2);
    }

    function test_list_requiresKyc() public {
        vm.prank(dave);
        vm.expectRevert(bytes("not verified"));
        market.list(address(acme), 1e18, 1e6);

        // expired KYC also rejected
        vm.prank(deployer);
        registry.setKYC(carol, true, uint64(block.timestamp + 1 days), bytes32(0));
        vm.warp(block.timestamp + 1 days + 1);
        vm.prank(carol);
        vm.expectRevert(bytes("not verified"));
        market.list(address(acme), 1e18, 1e6);

        // verified user can list
        vm.prank(alice);
        uint256 id = market.list(address(acme), 1e18, 1e6);
        assertEq(id, 2);
    }

    function test_list_rejectsZeroAmountOrPrice() public {
        vm.startPrank(alice);
        vm.expectRevert(bytes("bad listing"));
        market.list(address(acme), 0, 1e6);
        vm.expectRevert(bytes("bad listing"));
        market.list(address(acme), 1e18, 0);
        vm.stopPrank();
    }

    function test_buy_partialFills() public {
        uint256 dep0 = usdc.balanceOf(deployer);

        vm.prank(alice);
        market.buy(acmeListingId, 1_000e18);
        assertEq(usdc.balanceOf(alice), 10_000e6 - 980e6);
        assertEq(usdc.balanceOf(deployer) - dep0, 980e6);
        assertEq(acme.balanceOf(alice), 1_000e18);
        assertEq(_remaining(acmeListingId), 9_000e18);

        vm.prank(bob);
        market.buy(acmeListingId, 2_500e18);
        assertEq(usdc.balanceOf(bob), 10_000e6 - 2_450e6);
        assertEq(_remaining(acmeListingId), 6_500e18);

        // fill the rest, then nothing remains
        vm.prank(alice);
        market.buy(acmeListingId, 6_500e18);
        assertEq(_remaining(acmeListingId), 0);
        vm.prank(alice);
        vm.expectRevert(bytes("bad amount"));
        market.buy(acmeListingId, 1);
    }

    function test_buy_cannotExceedRemainingOrZero() public {
        vm.startPrank(alice);
        vm.expectRevert(bytes("bad amount"));
        market.buy(acmeListingId, 10_000e18 + 1);
        vm.expectRevert(bytes("bad amount"));
        market.buy(acmeListingId, 0);
        vm.stopPrank();
    }

    function test_buy_roundsCostUpForTinyAmounts() public {
        vm.prank(alice);
        market.buy(acmeListingId, 1); // 1 wei of token costs ceil(0.98e6 / 1e18) = 1
        assertEq(usdc.balanceOf(alice), 10_000e6 - 1);
    }

    function test_buy_revertsWhenSellerMovedTokens_atomic() public {
        _kyc(carol);
        vm.prank(deployer);
        acme.transfer(carol, 100_000e18); // SPV empties its wallet after listing
        assertEq(acme.balanceOf(deployer), 0);

        uint256 usdcBefore = usdc.balanceOf(alice);
        uint256 sellerUsdcBefore = usdc.balanceOf(deployer);
        vm.prank(alice);
        vm.expectRevert(); // ERC20InsufficientBalance on the seller
        market.buy(acmeListingId, 100e18);
        assertEq(usdc.balanceOf(alice), usdcBefore, "buyer USDC changed");
        assertEq(usdc.balanceOf(deployer), sellerUsdcBefore, "seller USDC changed");
        assertEq(_remaining(acmeListingId), 10_000e18, "listing mutated");
    }

    function test_buy_revertsWhenSellerRevokedAllowance() public {
        vm.prank(deployer);
        acme.approve(address(market), 0);
        uint256 usdcBefore = usdc.balanceOf(alice);
        vm.prank(alice);
        vm.expectRevert();
        market.buy(acmeListingId, 100e18);
        assertEq(usdc.balanceOf(alice), usdcBefore);
    }

    function test_buy_unverifiedBuyerReverts() public {
        _fund(dave, 1_000e6);
        vm.prank(dave);
        usdc.approve(address(market), type(uint256).max);
        vm.prank(dave);
        vm.expectRevert(bytes("recipient not verified"));
        market.buy(acmeListingId, 100e18);
        assertEq(usdc.balanceOf(dave), 1_000e6);
        assertEq(acme.balanceOf(dave), 0);
    }

    function test_buy_revertsWithoutUsdcAllowance() public {
        vm.prank(alice);
        usdc.approve(address(market), 0);
        vm.prank(alice);
        vm.expectRevert();
        market.buy(acmeListingId, 100e18);
    }

    function test_cancel_onlySeller() public {
        vm.prank(alice);
        vm.expectRevert(bytes("not seller"));
        market.cancel(acmeListingId);

        vm.prank(deployer);
        market.cancel(acmeListingId);
        (address seller,, uint256 rem,) = market.listings(acmeListingId);
        assertEq(seller, address(0));
        assertEq(rem, 0);

        vm.prank(alice);
        vm.expectRevert(bytes("bad amount"));
        market.buy(acmeListingId, 1e18);

        // cancelled listing cannot be cancelled by an arbitrary caller either
        vm.prank(alice);
        vm.expectRevert(bytes("not seller"));
        market.cancel(acmeListingId);
    }

    function test_nonexistentListingCannotBeCancelledOrBought() public {
        vm.prank(alice);
        vm.expectRevert(bytes("not seller"));
        market.cancel(999);
        vm.prank(alice);
        vm.expectRevert(bytes("bad amount"));
        market.buy(999, 1);
    }

    function test_buy_goldListing() public {
        vm.prank(alice);
        market.buy(goldListingId, 10e18);
        assertEq(gold.balanceOf(alice), 10e18);
        assertEq(usdc.balanceOf(alice), 10_000e6 - 650e6);
    }
}
