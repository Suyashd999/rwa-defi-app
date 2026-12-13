// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test, console} from "forge-std/Test.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {BaseTest} from "./BaseTest.sol";
import {DefiLendingVault} from "../src/DefiLendingVault.sol";
import {RWAAssetToken} from "../src/RWAAssetToken.sol";
import {MockUSDC} from "../src/MockUSDC.sol";
import {RiskEngine} from "../src/RiskEngine.sol";

/// @dev Randomised actor driving the vault. Every call is wrapped so reverts don't abort a run.
contract VaultHandler is Test {
    DefiLendingVault public vault;
    MockUSDC public usdc;
    RWAAssetToken public acme;
    RiskEngine public risk;
    address public deployer;
    address[] public actors;
    mapping(bytes32 => uint256) public ok; // successful call counts per action (coverage check)

    constructor(DefiLendingVault v, MockUSDC u, RWAAssetToken a, RiskEngine r, address d, address[] memory actors_) {
        vault = v;
        usdc = u;
        acme = a;
        risk = r;
        deployer = d;
        actors = actors_;
    }

    function actorCount() external view returns (uint256) {
        return actors.length;
    }

    function _a(uint256 seed) internal view returns (address) {
        return actors[seed % actors.length];
    }

    function supply(uint256 seed, uint256 amt) external {
        address a = _a(seed);
        amt = bound(amt, 1, 2_000e6);
        vm.prank(a);
        try vault.supply(amt) { ok["supply"]++; } catch {}
    }

    function withdraw(uint256 seed, uint256 amt) external {
        address a = _a(seed);
        uint256 sh = vault.shares(a);
        if (sh == 0) return;
        amt = bound(amt, 1, sh);
        vm.prank(a);
        try vault.withdraw(amt) {} catch {}
    }

    function borrow(uint256 seed, uint256 coll, uint256 frac) external {
        address a = _a(seed);
        coll = bound(coll, 0, acme.balanceOf(a));
        (uint256 have,,) = vault.positions(address(acme), a);
        uint256 value = ((have + coll) * risk.fairValue(address(acme))) / 1e18;
        uint256 maxDebt = (value * 8000) / 10_000;
        uint256 debt = vault.debtOf(address(acme), a);
        uint256 room = maxDebt > debt ? maxDebt - debt : 0;
        uint256 amt = (Math.min(room, vault.cash()) * bound(frac, 50, 100)) / 100; // lean towards max leverage
        vm.prank(a);
        try vault.depositCollateralAndBorrow(address(acme), coll, amt) {
            if (amt > 0) ok["borrow"]++;
        } catch {}
    }

    function repay(uint256 seed, uint256 amt) external {
        address a = _a(seed);
        amt = bound(amt, 1, 3_000e6);
        vm.prank(a);
        try vault.repay(address(acme), a, amt) { ok["repay"]++; } catch {}
    }

    function withdrawCollateral(uint256 seed, uint256 amt) external {
        address a = _a(seed);
        (uint256 c,,) = vault.positions(address(acme), a);
        if (c == 0) return;
        amt = bound(amt, 1, c);
        vm.prank(a);
        try vault.withdrawCollateral(address(acme), amt) {} catch {}
    }

    function distribute(uint256 amt) external {
        amt = bound(amt, 1, 300e6);
        vm.prank(deployer);
        try acme.distributeProfit(amt) {} catch {}
    }

    function sync(uint256 seed) external {
        try vault.sync(address(acme), _a(seed)) {} catch {}
    }

    function claim(uint256 seed) external {
        address a = _a(seed);
        vm.prank(a);
        try vault.claimDividends(address(acme)) { ok["claim"]++; } catch {}
    }

    function shock(uint256 pd) external {
        pd = bound(pd, 2_000, 8_000);
        vm.prank(deployer);
        risk.setConfig(
            address(acme),
            RiskEngine.Config(RiskEngine.Kind.CashFlow, true, 8000, 8500, 500, 1200, uint16(pd), 6000, 0)
        );
    }

    function liquidate(uint256 liqSeed, uint256 borrowerSeed, uint256 amt) external {
        address liq = _a(liqSeed);
        address who = _a(borrowerSeed);
        amt = bound(amt, 1, 5_000e6);
        vm.prank(liq);
        try vault.liquidate(address(acme), who, amt) { ok["liquidate"]++; } catch {}
    }

    function warp(uint256 dt) external {
        vm.warp(block.timestamp + bound(dt, 1, 20 days));
    }
}

/// @notice Stateful fuzz: the vault must always hold enough USDC for pool cash + unclaimed dividends,
/// hold exactly the collateral it books, and keep its debt ledger consistent.
contract VaultInvariantTest is BaseTest {
    VaultHandler internal handler;
    address[] internal actors;

    function setUp() public override {
        super.setUp();
        actors.push(alice);
        actors.push(bob);
        actors.push(carol);
        for (uint256 i; i < actors.length; i++) {
            _onboard(actors[i], 50_000e6);
            _giveAcme(actors[i], 5_000e18);
        }
        _pastMaturity();
        vm.prank(deployer);
        usdc.mint(deployer, 100_000_000e6);

        vm.prank(carol);
        vault.supply(30_000e6); // seed pool liquidity

        handler = new VaultHandler(vault, usdc, acme, risk, deployer, actors);
        targetContract(address(handler));
    }

    function _sum(function(address) view returns (uint256) f) internal view returns (uint256 t) {
        for (uint256 i; i < actors.length; i++) {
            t += f(actors[i]);
        }
    }

    function _claimable(address a) internal view returns (uint256) {
        return vault.divClaimable(address(acme), a);
    }

    function _scaledDebt(address a) internal view returns (uint256 d) {
        (, d,) = vault.positions(address(acme), a);
    }

    function _coll(address a) internal view returns (uint256 c) {
        (c,,) = vault.positions(address(acme), a);
    }

    /// forge-config: default.invariant.runs = 128
    /// forge-config: default.invariant.depth = 60
    function invariant_usdcCoversCashAndClaimableDividends() public view {
        assertGe(usdc.balanceOf(address(vault)), vault.cash() + _sum(_claimable), "vault USDC < cash + claimables");
    }

    /// forge-config: default.invariant.runs = 128
    /// forge-config: default.invariant.depth = 60
    /// @dev Prints how often the interesting paths actually succeeded (visible with -vv).
    function afterInvariant() public view {
        console.log("ok borrow/liquidate/supply:", handler.ok("borrow"), handler.ok("liquidate"), handler.ok("supply"));
        console.log("ok repay/claim:", handler.ok("repay"), handler.ok("claim"));
    }

    /// forge-config: default.invariant.runs = 128
    /// forge-config: default.invariant.depth = 60
    function invariant_collateralLedgerMatchesBalance() public view {
        assertEq(acme.balanceOf(address(vault)), vault.totalCollateral(address(acme)), "token balance != booked");
        assertEq(_sum(_coll), vault.totalCollateral(address(acme)), "sum positions != total");
    }

    /// forge-config: default.invariant.runs = 128
    /// forge-config: default.invariant.depth = 60
    function invariant_debtLedgerConsistent() public view {
        assertEq(_sum(_scaledDebt), vault.totalScaledDebt(), "sum scaled debt != total");
        vault.lenderAssets(); // must never underflow
    }
}
