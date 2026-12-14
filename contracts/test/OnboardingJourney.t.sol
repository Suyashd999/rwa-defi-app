// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Vm} from "forge-std/Vm.sol";
import {OnboardingBase} from "./OnboardingBase.sol";
import {AssetOnboarding} from "../src/AssetOnboarding.sol";
import {RWAAssetToken} from "../src/RWAAssetToken.sol";
import {DefiLendingVault} from "../src/DefiLendingVault.sol";

/// @notice End-to-end journeys of spec 7.2 / 8.1 across AssetOnboarding, RWAMarketplace and DefiLendingVault,
/// with exact USDC deltas. A = alice (investor / borrower), B = bob (lender / liquidator).
contract OnboardingJourneyTest is OnboardingBase {
    address internal A;
    address internal B;

    function setUp() public override {
        super.setUp();
        A = alice;
        B = bob;
        // A and B self-attest and use the faucet, as in the demo
        vm.startPrank(A);
        registry.selfAttest(keccak256("A-claim"));
        usdc.faucet(10_000e6);
        usdc.approve(address(market), type(uint256).max);
        usdc.approve(address(vault), type(uint256).max);
        vm.stopPrank();
        vm.startPrank(B);
        registry.selfAttest(keccak256("B-claim"));
        usdc.faucet(10_000e6);
        usdc.approve(address(vault), type(uint256).max);
        vm.stopPrank();
    }

    /// @dev Steps 1-8 of 7.2: apply, approve issuer, submit, confirm, claim, approve (demo risk params), tokenize.
    function _originate(uint64 tenor) internal returns (uint256 id, RWAAssetToken t) {
        vm.prank(issuer);
        ob.applyAsIssuer("Harbor Metalworks Ltd", PROFILE);
        vm.prank(admin);
        ob.approveIssuer(issuer);
        AssetOnboarding.SubmitParams memory p = _p();
        p.dueDate = uint64(block.timestamp) + tenor;
        vm.prank(issuer);
        id = ob.submitApplication(p);
        assertEq(_exposure(issuer), FACE);
        _confirm(id);
        _claim(id);
        _approveApp(id); // PD 3%, LGD 60%, rate 12%, LTV 70%, threshold 80%, bonus 5%
        vm.prank(issuer);
        t = RWAAssetToken(ob.tokenize(id));
        assertEq(t.balanceOf(issuer), 50_000e18);
    }

    /// @dev Step 9-12: issuer lists 20,000 @ 0.96; A buys 5,000; B supplies 5,000; A borrows 2,000 on 5,000.
    function _tradeAndBorrow(RWAAssetToken t) internal returns (uint256 listingId) {
        vm.startPrank(issuer);
        t.approve(address(market), 20_000e18);
        listingId = market.list(address(t), 20_000e18, 0.96e6);
        vm.stopPrank();

        uint256 a0 = usdc.balanceOf(A);
        uint256 i0 = usdc.balanceOf(issuer);
        vm.prank(A);
        market.buy(listingId, 5_000e18);
        assertEq(a0 - usdc.balanceOf(A), 4_800e6, "A pays 4,800");
        assertEq(usdc.balanceOf(issuer) - i0, 4_800e6, "issuer receives 4,800");
        assertEq(t.balanceOf(A), 5_000e18);

        vm.prank(B);
        vault.supply(5_000e6);

        vm.startPrank(A);
        t.approve(address(vault), 5_000e18);
        vault.depositCollateralAndBorrow(address(t), 5_000e18, 2_000e6);
        vm.stopPrank();
        uint256 hf = vault.healthFactor(address(t), A);
        assertGt(hf, 1.9e18, "HF about 1.96");
        assertLt(hf, 2.0e18);
    }

    function test_journey_happyPath() public {
        (uint256 id, RWAAssetToken t) = _originate(7 days);
        // fair value about $0.9797 at a 7-day tenor
        uint256 fv = risk.fairValue(address(t));
        assertApproxEqAbs(fv, 0.9797e6, 0.0002e6);

        uint256 listingId = _tradeAndBorrow(t);

        // 13-14: time machine to due date; debtor pays 50,000
        _toDue(id);
        uint256 d0 = usdc.balanceOf(debtor);
        vm.prank(debtor);
        ob.payOrder(id);
        assertEq(d0 - usdc.balanceOf(debtor), 50_000e6);
        assertEq(uint8(_state(id)), uint8(AssetOnboarding.AppState.Repaid));
        assertEq(uint8(t.status()), uint8(RWAAssetToken.Status.Settled));
        assertEq(risk.fairValue(address(t)), 1e6);
        assertEq(_exposure(issuer), 0);
        assertEq(usdc.balanceOf(address(ob)), 0);

        // 15: A settles collateral at par: 5,000 redeemed, debt repaid, rest to A
        vault.sync(address(t), A); // accrue interest to now so debtOf is exact
        uint256 debt = vault.debtOf(address(t), A);
        assertGt(debt, 2_000e6, "interest accrued");
        assertLt(debt, 2_010e6);
        uint256 a0 = usdc.balanceOf(A);
        vault.settleCollateral(address(t), A);
        assertEq(usdc.balanceOf(A) - a0, 5_000e6 - debt, "A receives 5,000 - debt");
        assertEq(vault.debtOf(address(t), A), 0);

        // 16: issuer cancels the live listing, then redeems 45,000 at par
        vm.prank(issuer);
        market.cancel(listingId);
        uint256 i0 = usdc.balanceOf(issuer);
        vm.prank(issuer);
        t.redeem(45_000e18);
        assertEq(usdc.balanceOf(issuer) - i0, 45_000e6);
        assertEq(t.totalSupply(), 0, "all tokens redeemed");
        assertEq(t.settlementPool(), 0);
    }

    function test_journey_default_liquidation_badDebt_writeOff() public {
        (uint256 id, RWAAssetToken t) = _originate(7 days);
        _tradeAndBorrow(t);

        // late -> grace -> default
        _toDue(id);
        vm.prank(deployer);
        t.enterGrace();
        vm.warp(block.timestamp + 48 hours);
        vm.prank(deployer);
        t.markDefaulted();
        assertEq(risk.fairValue(address(t)), 0.4e6, "face x (1 - LGD)");
        vm.prank(debtor);
        vm.expectRevert(bytes("asset defaulted"));
        ob.payOrder(id);

        // A's HF about 0.80 -> B liquidates everything; shortfall becomes bad debt
        uint256 hf = vault.healthFactor(address(t), A);
        assertLt(hf, 0.81e18);
        assertGt(hf, 0.79e18);
        vm.recordLogs();
        uint256 b0 = usdc.balanceOf(B);
        vm.prank(B);
        vault.liquidate(address(t), A, 10_000e6);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        bool sawBadDebt;
        bool sawLiquidated;
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].topics[0] == DefiLendingVault.BadDebt.selector) sawBadDebt = true;
            if (logs[i].topics[0] == DefiLendingVault.Liquidated.selector) sawLiquidated = true;
        }
        assertTrue(sawLiquidated && sawBadDebt, "Liquidated + BadDebt");
        assertEq(t.balanceOf(B), 5_000e18, "B seized all collateral");
        // repay = 5,000 x 0.40 / 1.05
        assertApproxEqAbs(b0 - usdc.balanceOf(B), 1_904.761904e6, 1);
        assertEq(vault.debtOf(address(t), A), 0);

        // admin writes the application off
        vm.prank(admin);
        ob.writeOff(id, "Debtor insolvent; recovery handled off-chain");
        assertEq(uint8(_state(id)), uint8(AssetOnboarding.AppState.WrittenOff));
        AssetOnboarding.IssuerProfile memory p = ob.getIssuer(issuer);
        assertEq(p.exposure, 0);
        assertEq(p.writtenOff, FACE);
    }

    function test_journey_pausedAcrossDueDate_debtorStillPays() public {
        (uint256 id, RWAAssetToken t) = _originate(7 days);
        vm.prank(admin);
        ob.pause();
        _toDue(id);
        vm.warp(block.timestamp + 1 hours);
        vm.prank(debtor);
        ob.payOrder(id);
        assertEq(uint8(t.status()), uint8(RWAAssetToken.Status.Settled));
        assertEq(uint8(_state(id)), uint8(AssetOnboarding.AppState.Repaid));
        assertTrue(ob.paused());
        uint256 i0 = usdc.balanceOf(issuer);
        vm.prank(issuer);
        t.redeem(50_000e18);
        assertEq(usdc.balanceOf(issuer) - i0, 50_000e6);
    }
}
