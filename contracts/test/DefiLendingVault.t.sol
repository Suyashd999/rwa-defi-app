// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Vm} from "forge-std/Vm.sol";
import {BaseTest} from "./BaseTest.sol";
import {DefiLendingVault} from "../src/DefiLendingVault.sol";

contract DefiLendingVaultTest is BaseTest {
    address internal A;
    address internal B;
    address internal C;

    function setUp() public override {
        super.setUp();
        A = alice;
        B = bob;
        C = carol;
        _onboard(A, 10_000e6);
        _onboard(B, 10_000e6);
        _onboard(C, 10_000e6);
        _pastMaturity(); // INV-ACME fair value = 0.988 (t = 0)
    }

    // ------------------------------------------------------------ helpers

    function _lend(address who, uint256 amt) internal {
        vm.prank(who);
        vault.supply(amt);
    }

    function _borrow(address who, uint256 coll, uint256 amt) internal {
        if (coll > 0) _giveAcme(who, coll);
        vm.prank(who);
        vault.depositCollateralAndBorrow(address(acme), coll, amt);
    }

    function _debt(address who) internal view returns (uint256) {
        return vault.debtOf(address(acme), who);
    }

    function _hf(address who) internal view returns (uint256) {
        return vault.healthFactor(address(acme), who);
    }

    function _collateral(address who) internal view returns (uint256 c) {
        (c,,) = vault.positions(address(acme), who);
    }

    // ------------------------------------------------------------ system address

    function test_collateralDeposit_revertsBeforeSetSystem_worksAfter() public {
        vm.prank(deployer);
        DefiLendingVault v2 = new DefiLendingVault(address(usdc), address(registry), address(risk), deployer);
        _giveAcme(A, 1_000e18);

        vm.startPrank(A);
        acme.approve(address(v2), type(uint256).max);
        vm.expectRevert(bytes("recipient not verified"));
        v2.depositCollateralAndBorrow(address(acme), 1_000e18, 0);
        vm.stopPrank();

        vm.prank(deployer);
        registry.setSystem(address(v2), true);

        vm.prank(A);
        v2.depositCollateralAndBorrow(address(acme), 1_000e18, 0);
        (uint256 coll,,) = v2.positions(address(acme), A);
        assertEq(coll, 1_000e18);
        assertEq(acme.balanceOf(address(v2)), 1_000e18);
    }

    // ------------------------------------------------------------ supply / withdraw

    function test_supply_requiresKyc() public {
        _fund(dave, 100e6);
        vm.startPrank(dave);
        usdc.approve(address(vault), type(uint256).max);
        vm.expectRevert(bytes("not verified"));
        vault.supply(100e6);
        vm.stopPrank();
    }

    function test_supplyWithdraw_sharesOneToOneInitially() public {
        _lend(B, 5_000e6);
        assertEq(vault.shares(B), 5_000e6);
        assertEq(vault.totalShares(), 5_000e6);
        assertEq(vault.cash(), 5_000e6);
        assertEq(vault.lenderAssets(), 5_000e6);

        _lend(C, 1_000e6);
        assertEq(vault.shares(C), 1_000e6);

        vm.prank(B);
        vault.withdraw(2_000e6);
        assertEq(usdc.balanceOf(B), 10_000e6 - 5_000e6 + 2_000e6);
        assertEq(vault.shares(B), 3_000e6);
        assertEq(vault.cash(), 4_000e6);

        vm.prank(B);
        vm.expectRevert(); // more shares than owned
        vault.withdraw(3_000e6 + 1);
    }

    function test_supply_afterInterest_getsFewerSharesButFairValue() public {
        _lend(B, 5_000e6);
        _borrow(A, 4_000e18, 2_500e6);
        vm.warp(block.timestamp + 180 days);

        _lend(C, 1_000e6);
        assertLt(vault.shares(C), 1_000e6); // share price > 1 after interest
        // C can take out ~what they put in (within share rounding)
        uint256 c0 = usdc.balanceOf(C);
        uint256 sh_ = vault.shares(C);
        vm.prank(C);
        vault.withdraw(sh_);
        assertApproxEqAbs(usdc.balanceOf(C) - c0, 1_000e6, 2);
    }

    function test_withdraw_beyondCashReverts() public {
        _lend(B, 5_000e6);
        _borrow(A, 4_000e18, 2_500e6);
        assertEq(vault.cash(), 2_500e6);
        vm.prank(B);
        vm.expectRevert(bytes("insufficient liquidity"));
        vault.withdraw(5_000e6); // worth 5,000 but only 2,500 cash

        vm.prank(B);
        vault.withdraw(2_500e6); // exactly the cash is fine
        assertEq(vault.cash(), 0);
    }

    function testFuzz_supplyWithdrawRoundTrip(uint256 amt) public {
        amt = bound(amt, 1, 10_000e6);
        _lend(B, 1_000e6); // existing liquidity
        _lend(C, amt);
        uint256 before = usdc.balanceOf(C);
        uint256 sh_ = vault.shares(C);
        vm.prank(C);
        vault.withdraw(sh_);
        assertEq(usdc.balanceOf(C) - before, amt);
    }

    // ------------------------------------------------------------ rates

    function test_borrowRate_baseWhenNoDebt() public {
        assertEq(vault.borrowRateBps(), 200);
        _lend(B, 5_000e6);
        assertEq(vault.borrowRateBps(), 200);
    }

    function test_borrowRate_700bpsAt50pctUtilisation() public {
        _lend(B, 5_000e6);
        _borrow(A, 4_000e18, 2_500e6);
        assertEq(vault.borrowRateBps(), 700);
    }

    function test_borrowRate_6000bpsAt90pctUtilisation() public {
        _lend(B, 5_000e6);
        _borrow(A, 6_000e18, 4_500e6); // 4500 / (500 + 4500) = 90%
        assertEq(_debt(A), 4_500e6);
        assertEq(vault.borrowRateBps(), 6_000);
    }

    function test_borrowRate_atKink() public {
        _lend(B, 5_000e6);
        _borrow(A, 6_000e18, 4_000e6); // 80% util -> 200 + 800
        assertEq(vault.borrowRateBps(), 1_000);
    }

    // ------------------------------------------------------------ LTV

    function test_borrow_ltvCap() public {
        _lend(B, 5_000e6);
        _giveAcme(A, 1_000e18); // value 988, max LTV 80% -> 790.4
        vm.startPrank(A);
        vm.expectRevert(bytes("exceeds max LTV"));
        vault.depositCollateralAndBorrow(address(acme), 1_000e18, 790_400_001);
        vault.depositCollateralAndBorrow(address(acme), 1_000e18, 790_400_000);
        vm.stopPrank();
        assertEq(_debt(A), 790_400_000);
        assertEq(usdc.balanceOf(A), 10_000e6 + 790_400_000);
    }

    function test_borrow_cannotExceedCashOrUnlisted() public {
        _lend(B, 100e6);
        _giveAcme(A, 1_000e18);
        vm.prank(A);
        vm.expectRevert(bytes("insufficient liquidity"));
        vault.depositCollateralAndBorrow(address(acme), 1_000e18, 100e6 + 1);

        vm.prank(A);
        vm.expectRevert(bytes("not listed"));
        vault.depositCollateralAndBorrow(makeAddr("junk"), 0, 0);
    }

    function test_borrow_requiresKyc() public {
        _lend(B, 5_000e6);
        // dave gets tokens via an approved-then-revoked path: verify, deposit, then lose KYC
        _kyc(dave);
        _giveAcme(dave, 1_000e18);
        vm.startPrank(dave);
        acme.approve(address(vault), type(uint256).max);
        vm.stopPrank();
        vm.prank(deployer);
        registry.setKYC(dave, false, 0, bytes32(0));
        vm.prank(dave);
        vm.expectRevert(bytes("not verified"));
        vault.depositCollateralAndBorrow(address(acme), 0, 1e6);
    }

    function test_withdrawCollateral_respectsLtv() public {
        _lend(B, 5_000e6);
        _borrow(A, 4_000e18, 2_500e6);
        vm.prank(A);
        vm.expectRevert(bytes("exceeds max LTV"));
        vault.withdrawCollateral(address(acme), 1_000e18);

        // 2500 / 0.8 / 0.988 = 3162.9 tokens needed -> can free 837
        vm.prank(A);
        vault.withdrawCollateral(address(acme), 800e18);
        assertEq(_collateral(A), 3_200e18);
        assertEq(acme.balanceOf(A), 800e18);
    }

    function test_repay_reducesDebtAndRepaysOnBehalf() public {
        _lend(B, 5_000e6);
        _borrow(A, 4_000e18, 2_500e6);
        vm.prank(C);
        vault.repay(address(acme), A, 1_000e6); // anyone can repay on behalf
        assertEq(_debt(A), 1_500e6);
        assertEq(usdc.balanceOf(C), 9_000e6);

        vm.prank(A);
        vault.repay(address(acme), A, type(uint256).max); // capped to debt
        assertEq(_debt(A), 0);
        assertEq(usdc.balanceOf(A), 10_000e6 + 2_500e6 - 1_500e6);
        assertEq(vault.healthFactor(address(acme), A), type(uint256).max);
    }

    // ------------------------------------------------------------ dividends

    function test_dividends_splitSeventyFiveTwentyFiveBetweenBorrowers() public {
        _lend(B, 8_000e6);
        _borrow(A, 3_000e18, 2_000e6);
        _borrow(C, 1_000e18, 600e6);

        // vault holds 4,000 of 100,000 tokens -> 4% of 1,000 = 40
        vm.prank(deployer);
        acme.distributeProfit(1_000e6);
        assertEq(acme.earned(address(vault)), 40e6);

        vault.sync(address(acme), A);
        vault.sync(address(acme), C);

        // 75 / 25 split => 30 / 10, auto-repaid against debt
        assertEq(_debt(A), 2_000e6 - 30e6);
        assertEq(_debt(C), 600e6 - 10e6);
        assertEq(vault.divClaimable(address(acme), A), 0);
        assertEq(vault.divClaimable(address(acme), C), 0);
        assertEq(acme.earned(address(vault)), 0);
    }

    function test_dividends_excessOverDebtBecomesClaimable() public {
        _lend(B, 8_000e6);
        _borrow(A, 3_000e18, 2_000e6);
        _borrow(C, 1_000e18, 5e6); // tiny debt, dividend share 10 > 5

        vm.prank(deployer);
        acme.distributeProfit(1_000e6);
        vault.sync(address(acme), A);
        vault.sync(address(acme), C);

        assertEq(_debt(C), 0);
        assertEq(vault.divClaimable(address(acme), C), 5e6);
        assertEq(vault.divClaimable(address(acme), A), 0);
        assertEq(_debt(A), 2_000e6 - 30e6);

        uint256 c0 = usdc.balanceOf(C);
        vm.prank(C);
        assertEq(vault.claimDividends(address(acme)), 5e6);
        assertEq(usdc.balanceOf(C) - c0, 5e6);
        vm.prank(C);
        vm.expectRevert(bytes("nothing owed"));
        vault.claimDividends(address(acme));
    }

    function test_dividends_collateralOnlyDepositorGetsClaimable() public {
        _giveAcme(C, 2_000e18);
        vm.prank(C);
        vault.depositCollateralAndBorrow(address(acme), 2_000e18, 0);
        vm.prank(deployer);
        acme.distributeProfit(1_000e6); // 2% of supply -> 20
        vm.prank(C);
        assertEq(vault.claimDividends(address(acme)), 20e6);
    }

    function test_dividends_newDepositorDoesNotStealEarlierDividends() public {
        _lend(B, 8_000e6);
        _borrow(A, 4_000e18, 2_000e6);
        vm.prank(deployer);
        acme.distributeProfit(1_000e6); // A's 4% = 40, accrued before C joins
        _borrow(C, 4_000e18, 0); // C joins; this syncs and harvests first
        vault.sync(address(acme), A);
        vault.sync(address(acme), C);
        assertEq(_debt(A), 2_000e6 - 40e6);
        assertEq(vault.divClaimable(address(acme), C), 0);
    }

    // ------------------------------------------------------------ liquidation

    function test_liquidate_revertsWhenHealthy() public {
        _lend(B, 5_000e6);
        _borrow(A, 4_000e18, 2_500e6);
        assertEq(_hf(A), 1_343_680_000_000_000_000); // 3952 * 0.85 / 2500
        vm.prank(B);
        vm.expectRevert(bytes("healthy"));
        vault.liquidate(address(acme), A, 100e6);
    }

    function test_liquidate_closeFactor50pctWhenHfBetween095And1() public {
        _lend(B, 5_000e6);
        _borrow(A, 4_000e18, 2_500e6);
        _setAcmePd(5000); // fair 0.70 -> value 2800 -> HF = 0.952
        assertEq(_hf(A), 952_000_000_000_000_000);

        uint256 b0 = usdc.balanceOf(B);
        vm.prank(B);
        vault.liquidate(address(acme), A, 2_500e6); // ask for everything
        assertEq(b0 - usdc.balanceOf(B), 1_250e6); // only 50%
        assertEq(_debt(A), 1_250e6);
        assertEq(acme.balanceOf(B), 1_875e18); // 1250 * 1.05 / 0.70
        assertEq(_collateral(A), 4_000e18 - 1_875e18);
        assertEq(vault.totalCollateral(address(acme)), 2_125e18);
    }

    function test_liquidate_fullCloseWhenHfBelow095() public {
        _lend(B, 5_000e6);
        _borrow(A, 4_000e18, 3_000e6);
        // PD 2917 -> fair 0.825 -> value 3300 -> HF = 0.935 (< 0.95), seizure (3818) fits in collateral
        _setAcmePd(2917);
        assertEq(risk.fairValue(address(acme)), 825_000);
        assertEq(_hf(A), 935_000_000_000_000_000);

        uint256 b0 = usdc.balanceOf(B);
        vm.prank(B);
        vault.liquidate(address(acme), A, 3_000e6);
        assertEq(b0 - usdc.balanceOf(B), 3_000e6); // 100% close allowed
        assertEq(_debt(A), 0);
        uint256 repaidAmt = 3_000e6;
        uint256 seized = (repaidAmt * 10_500 * 1e18) / (10_000 * 825_000);
        assertEq(acme.balanceOf(B), seized);
        assertEq(_collateral(A), 4_000e18 - seized);
        assertGt(_collateral(A), 0);
    }

    function test_liquidate_partialRepayAmountHonoured() public {
        _lend(B, 5_000e6);
        _borrow(A, 4_000e18, 2_500e6);
        _setAcmePd(5000);
        vm.prank(B);
        vault.liquidate(address(acme), A, 500e6); // below the cap
        assertEq(_debt(A), 2_000e6);
        uint256 repaidAmt = 500e6;
        assertEq(acme.balanceOf(B), (repaidAmt * 10_500 * 1e18) / (10_000 * 700_000));
    }

    /// Seizure capped at collateral; with no reserves lenders absorb the shortfall.
    function test_liquidate_seizureCappedAtCollateral_badDebtHitsLenders() public {
        _lend(B, 5_000e6);
        _borrow(A, 4_000e18, 2_500e6);
        assertEq(vault.lenderAssets(), 5_000e6);
        _setAcmePd(7000); // fair 0.58 -> value 2320 -> HF 0.789

        vm.prank(B);
        vault.liquidate(address(acme), A, 2_500e6);

        // all 4000 tokens seized; repay = 4000 * 0.58 / 1.05 = 2209.523809
        uint256 coll = 4_000e18;
        uint256 repaid = (coll * 580_000 * 10_000) / (1e18 * 10_500);
        assertEq(repaid, 2_209_523_809);
        assertEq(acme.balanceOf(B), 4_000e18);
        assertEq(_collateral(A), 0);
        assertEq(vault.totalCollateral(address(acme)), 0);
        assertEq(_debt(A), 0, "bad debt must be written off");
        assertEq(vault.totalScaledDebt(), 0);
        assertEq(vault.reserves(), 0);
        // lenders lose exactly the uncovered shortfall
        assertEq(vault.lenderAssets(), 5_000e6 - (2_500e6 - repaid));
    }

    function test_liquidate_badDebtAbsorbedByReservesFirst() public {
        _lend(B, 5_000e6);
        _borrow(A, 4_000e18, 2_500e6);
        vm.prank(deployer);
        vault.seedReserve(1_000e6);
        assertEq(vault.reserves(), 1_000e6);
        assertEq(vault.lenderAssets(), 5_000e6);
        _setAcmePd(7000);

        vm.prank(B);
        vault.liquidate(address(acme), A, 2_500e6);

        uint256 bad = 2_500e6 - 2_209_523_809;
        assertEq(vault.reserves(), 1_000e6 - bad); // reserves took the whole hit
        assertEq(vault.lenderAssets(), 5_000e6); // lenders untouched
    }

    function test_liquidate_badDebtExceedingReservesReducesLenderAssets() public {
        _lend(B, 5_000e6);
        _borrow(A, 4_000e18, 2_500e6);
        vm.prank(deployer);
        vault.seedReserve(100e6);
        _setAcmePd(7000);

        vm.prank(B);
        vault.liquidate(address(acme), A, 2_500e6);

        uint256 bad = 2_500e6 - 2_209_523_809; // 290.476191
        assertEq(vault.reserves(), 0);
        assertEq(vault.lenderAssets(), 5_000e6 - (bad - 100e6));
    }

    function test_liquidate_dustDebtAllowsFullClose() public {
        _lend(B, 5_000e6);
        _borrow(A, 80e18, 50e6); // debt 50 <= 100 USDC dust threshold
        _setAcmePd(5000); // fair 0.70 -> value 56 -> HF 0.952 (in the 50% band for normal debts)
        assertEq(_hf(A), 952_000_000_000_000_000);
        vm.prank(B);
        vault.liquidate(address(acme), A, 50e6);
        assertEq(_debt(A), 0); // closed fully despite HF >= 0.95
        assertEq(acme.balanceOf(B), 75e18); // 50 * 1.05 / 0.70
    }

    function test_goldCollateral_borrowAndStalePriceGuard() public {
        _lend(B, 5_000e6);
        _giveGold(A, 100e18); // 100 g * $65 = 6,500; max LTV 75% -> 4,875
        vm.startPrank(A);
        vm.expectRevert(bytes("exceeds max LTV"));
        vault.depositCollateralAndBorrow(address(gold), 100e18, 4_876e6);
        vault.depositCollateralAndBorrow(address(gold), 100e18, 1_000e6);
        vm.stopPrank();
        // threshold 80%: HF = 6500 * 0.8 / 1000 = 5.2
        assertEq(vault.healthFactor(address(gold), A), 5.2e18);

        vm.warp(block.timestamp + 1 days + 1); // price now stale -> health/borrow math refuses to run
        vm.expectRevert(bytes("stale price"));
        vault.healthFactor(address(gold), A);
        vm.prank(deployer);
        risk.setPrice(address(gold), 66e6);
        assertGt(vault.healthFactor(address(gold), A), 1e18);
    }

    function _giveGold(address to, uint256 amt) internal {
        vm.prank(deployer);
        gold.transfer(to, amt);
    }

    function test_seedReserve_adminOnly() public {
        bytes32 role = vault.DEFAULT_ADMIN_ROLE();
        _expectUnauthorized(A, role);
        vm.prank(A);
        vault.seedReserve(1e6);
    }

    // ------------------------------------------------------------ settlement

    function test_settleCollateral_repaysDebtAndSendsRemainder() public {
        _lend(B, 5_000e6);
        _borrow(A, 4_000e18, 2_000e6);

        vm.expectRevert(bytes("not settled"));
        vault.settleCollateral(address(acme), A);

        vm.warp(block.timestamp + 30 days);
        _fundAndSettle();
        vault.sync(address(acme), A); // accrue interest first so debtOf is current
        uint256 debt = _debt(A);
        assertGt(debt, 2_000e6);

        uint256 a0 = usdc.balanceOf(A);
        uint256 cash0 = vault.cash();
        vault.settleCollateral(address(acme), A);

        assertEq(_collateral(A), 0);
        assertEq(_debt(A), 0);
        assertEq(vault.totalCollateral(address(acme)), 0);
        assertEq(usdc.balanceOf(A) - a0, 4_000e6 - debt); // par 4000 minus debt
        assertEq(vault.cash() - cash0, debt);
        assertGe(vault.lenderAssets(), 5_000e6);

        vm.expectRevert(bytes("no collateral"));
        vault.settleCollateral(address(acme), A);
    }

    /// Interest compounds past the collateral's par value: shortfall is written off, reserves first.
    function _settleUnderwater(uint256 seed) internal returns (uint256 paid, uint256 debt, uint256 reserves0) {
        _lend(B, 5_000e6);
        _borrow(A, 4_000e18, 2_500e6);
        if (seed > 0) {
            vm.prank(deployer);
            vault.seedReserve(seed);
        }
        vm.warp(block.timestamp + 3650 days); // 7% base rate -> debt ~ 4,250 > 4,000 par
        _fundAndSettle();
        vault.sync(address(acme), A);
        debt = _debt(A);
        paid = 4_000e6;
        assertGt(debt, paid);
        reserves0 = vault.reserves();
    }

    function _settleAndReadBadDebt() internal returns (uint256 amount, uint256 covered) {
        vm.recordLogs();
        vault.settleCollateral(address(acme), A);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        bool found;
        for (uint256 i; i < logs.length; i++) {
            if (logs[i].emitter == address(vault) && logs[i].topics[0] == DefiLendingVault.BadDebt.selector) {
                assertEq(address(uint160(uint256(logs[i].topics[1]))), address(acme));
                assertEq(address(uint160(uint256(logs[i].topics[2]))), A);
                (amount, covered) = abi.decode(logs[i].data, (uint256, uint256));
                found = true;
            }
        }
        assertTrue(found, "BadDebt not emitted");
    }

    function test_settleCollateral_residualDebtWrittenOff_reservesCoverFirst() public {
        (uint256 paid, uint256 debt, uint256 reserves0) = _settleUnderwater(1_000e6);
        uint256 bad = debt - paid;
        assertLt(bad, reserves0); // reserves fully cover
        uint256 a0 = usdc.balanceOf(A);

        (uint256 badEmitted, uint256 covered) = _settleAndReadBadDebt();
        assertApproxEqAbs(badEmitted, bad, 2); // scaled-debt rounding
        assertEq(covered, badEmitted); // reserves cover fully
        bad = badEmitted;

        assertEq(_debt(A), 0);
        (, uint256 scaled,) = vault.positions(address(acme), A);
        assertEq(scaled, 0);
        assertEq(vault.totalScaledDebt(), 0);
        assertEq(_collateral(A), 0);
        assertEq(usdc.balanceOf(A), a0); // nothing left over for the borrower
        assertEq(vault.reserves(), reserves0 - bad);
        assertGe(vault.lenderAssets(), 5_000e6); // lenders untouched
    }

    function test_settleCollateral_residualDebtExceedingReservesHitsLenders() public {
        (uint256 paid, uint256 debt, uint256 reserves0) = _settleUnderwater(0);
        uint256 bad = debt - paid;
        assertGt(bad, reserves0);
        uint256 la0 = vault.lenderAssets();

        (uint256 badEmitted, uint256 covered) = _settleAndReadBadDebt();
        assertApproxEqAbs(badEmitted, bad, 2); // scaled-debt rounding
        assertEq(covered, reserves0); // reserves exhausted first
        bad = badEmitted;

        assertEq(_debt(A), 0);
        assertEq(vault.totalScaledDebt(), 0);
        assertEq(vault.reserves(), 0);
        assertApproxEqAbs(vault.lenderAssets(), la0 - (bad - reserves0), 2);
    }

    // ------------------------------------------------------------ interest & reserves

    function test_interestAccrues_andReservesGetTenPercent() public {
        _lend(B, 5_000e6);
        _borrow(A, 4_000e18, 2_500e6); // 50% util -> 7% APR
        assertEq(vault.reserves(), 0);

        vm.warp(block.timestamp + 365 days);
        vault.sync(address(acme), A);

        // 2500 * 7% = 175 interest; 10% -> 17.5 to reserves
        assertApproxEqAbs(_debt(A), 2_675e6, 2);
        assertApproxEqAbs(vault.reserves(), 17_500_000, 2);
        // lenders get the other 90%: 5000 + 157.5
        assertApproxEqAbs(vault.lenderAssets(), 5_157_500_000, 3);
        assertEq(vault.cash(), 2_500e6);
    }

    function test_interestAccrues_gradually() public {
        _lend(B, 5_000e6);
        _borrow(A, 4_000e18, 2_500e6);
        uint256 d0 = _debt(A);
        vm.warp(block.timestamp + 1 days);
        vault.sync(address(acme), A);
        uint256 d1 = _debt(A);
        vm.warp(block.timestamp + 1 days);
        vault.sync(address(acme), A);
        uint256 d2 = _debt(A);
        assertGt(d1, d0);
        assertGt(d2, d1);
    }

    function test_lenderCanWithdrawMoreThanSupplied_afterInterestRepaid() public {
        _lend(B, 5_000e6);
        _borrow(A, 4_000e18, 2_500e6);
        vm.warp(block.timestamp + 365 days);
        vault.sync(address(acme), A);
        vm.prank(A);
        vault.repay(address(acme), A, type(uint256).max);
        assertEq(_debt(A), 0);

        uint256 b0 = usdc.balanceOf(B);
        uint256 sh_ = vault.shares(B);
        vm.prank(B);
        vault.withdraw(sh_);
        assertApproxEqAbs(usdc.balanceOf(B) - b0, 5_157_500_000, 3);
    }

    // ------------------------------------------------------------ solvency (deterministic sequence)

    function test_usdcBalanceCoversCashPlusClaimables_deterministicSequence() public {
        _lend(B, 8_000e6);
        _borrow(A, 3_000e18, 2_000e6);
        _borrow(C, 1_000e18, 5e6);
        _assertSolvent();

        vm.prank(deployer);
        acme.distributeProfit(777_777_777); // awkward amount -> rounding
        vault.sync(address(acme), A);
        vault.sync(address(acme), C);
        _assertSolvent();

        vm.warp(block.timestamp + 90 days);
        vault.sync(address(acme), A);
        _setAcmePd(5000);
        vm.prank(B);
        vault.liquidate(address(acme), A, 100e6);
        _assertSolvent();

        vm.prank(C);
        vault.claimDividends(address(acme));
        _assertSolvent();
    }

    function _assertSolvent() internal view {
        uint256 claimables = vault.divClaimable(address(acme), A) + vault.divClaimable(address(acme), B)
            + vault.divClaimable(address(acme), C);
        assertGe(usdc.balanceOf(address(vault)), vault.cash() + claimables, "vault insolvent");
    }
}
