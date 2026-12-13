// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {BaseTest} from "./BaseTest.sol";

/// @notice Reproduces the 8-step SPEC demo exactly. A = alice (borrower), B = bob (lender/liquidator),
/// deployer = SPV / operator / risk admin. "≈" in the SPEC means within 1 USDC; HF within 0.01.
contract DemoScriptTest is BaseTest {
    uint256 internal constant USDC_TOL = 1e6; // 1 USDC
    uint256 internal constant HF_TOL = 0.01e18;

    address internal A;
    address internal B;
    address internal asset;

    function setUp() public override {
        super.setUp();
        A = alice;
        B = bob;
        asset = address(acme);
        // Setup: INV-ACME maturity already passed (t = 0) -> fair value 0.988; SPV listing live; no reserves.
        _pastMaturity();
        assertEq(risk.fairValue(asset), 988_000, "setup: fair value");
        assertEq(vault.reserves(), 0, "setup: no reserve seeding");
        (, , uint256 remaining,) = market.listings(acmeListingId);
        assertEq(remaining, 10_000e18, "setup: SPV listing");
    }

    function _tick() internal {
        vm.warp(block.timestamp + 3 minutes);
    }

    function _debt() internal view returns (uint256) {
        return vault.debtOf(asset, A);
    }

    function _hf() internal view returns (uint256) {
        return vault.healthFactor(asset, A);
    }

    function _collateral(address who) internal view returns (uint256 c) {
        (c,,) = vault.positions(asset, who);
    }

    function test_demo_fullScript() public {
        // ---------------------------------------------------------------- 1. faucet + self-attest
        vm.startPrank(A);
        usdc.faucet(10_000e6);
        registry.selfAttest(keccak256("A-claim"));
        usdc.approve(address(market), type(uint256).max);
        usdc.approve(address(vault), type(uint256).max);
        acme.approve(address(vault), type(uint256).max);
        vm.stopPrank();
        vm.startPrank(B);
        usdc.faucet(10_000e6);
        registry.selfAttest(keccak256("B-claim"));
        usdc.approve(address(market), type(uint256).max);
        usdc.approve(address(vault), type(uint256).max);
        vm.stopPrank();
        assertTrue(registry.isVerified(A), "1: A verified");
        assertTrue(registry.isVerified(B), "1: B verified");
        assertEq(usdc.balanceOf(A), 10_000e6);
        assertEq(usdc.balanceOf(B), 10_000e6);
        _tick();

        // ---------------------------------------------------------------- 2. B supplies 5,000
        vm.prank(B);
        vault.supply(5_000e6);
        assertEq(vault.shares(B), 5_000e6, "2: B shares");
        assertEq(vault.cash(), 5_000e6, "2: cash");
        _tick();

        // ---------------------------------------------------------------- 3. A buys 4,000 INV-ACME @0.98
        vm.prank(A);
        market.buy(acmeListingId, 4_000e18);
        assertEq(acme.balanceOf(A), 4_000e18, "3: A tokens");
        assertEq(10_000e6 - usdc.balanceOf(A), 3_920e6, "3: A pays 3,920");
        assertEq(usdc.balanceOf(A), 6_080e6, "3: A USDC 6,080");
        _tick();

        // ---------------------------------------------------------------- 4. A deposits 4,000, borrows 2,500
        vm.prank(A);
        vault.depositCollateralAndBorrow(asset, 4_000e18, 2_500e6);
        uint256 collValue = risk.collateralValue(asset, _collateral(A));
        assertEq(collValue, 3_952e6, "4: collateral value");
        uint256 ltvBps = (_debt() * 10_000) / collValue;
        assertApproxEqAbs(ltvBps, 6_330, 5, "4: LTV 63.3%"); // 2500 / 3952 = 63.26%
        assertApproxEqAbs(_hf(), 1.3437e18, HF_TOL, "4: HF ~1.3437");
        uint256 utilBps = (_debt() * 10_000) / (vault.cash() + _debt());
        assertEq(utilBps, 5_000, "4: utilisation 50%");
        assertEq(vault.borrowRateBps(), 700, "4: rate 700 bps");
        assertEq(usdc.balanceOf(A), 6_080e6 + 2_500e6);
        _tick();

        // ---------------------------------------------------------------- 5. operator distributes 2,500; sync(A)
        vm.prank(deployer);
        acme.distributeProfit(2_500e6);
        assertEq(acme.earned(address(vault)), 100e6, "5: vault's 4,000 tokens earn 100");
        vault.sync(asset, A);
        assertApproxEqAbs(_debt(), 2_400e6, USDC_TOL, "5: debt ~2,400");
        assertApproxEqAbs(_hf(), 1.40e18, HF_TOL, "5: HF ~1.40");
        _tick();

        // ---------------------------------------------------------------- 6. RISK_ADMIN sets PD 5000
        _setAcmePd(5000);
        assertEq(risk.fairValue(asset), 700_000, "6: fair 0.70");
        assertEq(risk.collateralValue(asset, _collateral(A)), 2_800e6, "6: collateral 2,800");
        assertApproxEqAbs(_hf(), 0.9917e18, HF_TOL, "6: HF ~0.9917");
        assertLt(_hf(), 1e18, "6: liquidatable");
        _tick();

        // ---------------------------------------------------------------- 7. B liquidates 1,200
        vm.prank(B);
        vault.liquidate(asset, A, 1_200e6);
        assertEq(acme.balanceOf(B), 1_800e18, "7: B gets 1,800 tokens");
        assertEq(_collateral(A), 2_200e18, "7: A keeps 2,200");
        assertApproxEqAbs(_debt(), 1_200e6, USDC_TOL, "7: debt ~1,200");
        assertApproxEqAbs(_hf(), 1.09e18, HF_TOL, "7: HF ~1.09");
        assertEq(usdc.balanceOf(B), 10_000e6 - 5_000e6 - 1_200e6, "7: B paid 1,200");
        _tick();

        // ---------------------------------------------------------------- 8. settlement
        uint256 aBefore = usdc.balanceOf(A);
        vm.startPrank(deployer);
        acme.fundSettlement(100_000e6);
        acme.markSettled();
        vm.stopPrank();
        assertEq(risk.fairValue(asset), 1e6, "8: settled at par");
        vault.settleCollateral(asset, A);
        assertApproxEqAbs(usdc.balanceOf(A) - aBefore, 1_000e6, USDC_TOL, "8: A receives ~1,000");
        assertEq(_collateral(A), 0);
        assertEq(_debt(), 0);

        uint256 bBefore = usdc.balanceOf(B);
        vm.prank(B);
        acme.redeem(1_800e18);
        assertEq(usdc.balanceOf(B) - bBefore, 1_800e6, "8: B receives 1,800");

        // ---------------------------------------------------------------- end state
        assertApproxEqAbs(usdc.balanceOf(A), 9_580e6, USDC_TOL, "end: A ~9,580");
        assertEq(usdc.balanceOf(B), 5_600e6, "end: B 5,600 USDC");
        assertEq(vault.shares(B), 5_000e6, "end: B 5,000 shares");
        assertGe(vault.lenderAssets(), 5_000e6, "end: lenders lose nothing");
        assertEq(vault.totalScaledDebt(), 0, "end: no debt outstanding");

        // lender exits whole
        uint256 sh = vault.shares(B);
        uint256 b1 = usdc.balanceOf(B);
        vm.prank(B);
        vault.withdraw(sh);
        assertGe(usdc.balanceOf(B) - b1, 5_000e6, "end: B withdraws >= principal");
    }
}
