// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {BaseTest} from "./BaseTest.sol";
import {RiskEngine} from "../src/RiskEngine.sol";
import {RWAAssetToken} from "../src/RWAAssetToken.sol";

contract RiskEngineTest is BaseTest {
    address internal feeder = makeAddr("feeder");

    function test_fairValue_60days_workedExample() public {
        // 60 days, PD 2%, LGD 60%, r 12%, face 1 USDC -> 0.988 / 1.019726 = 0.968888
        RWAAssetToken t = _newAsset(1_000e18, 1e6, uint64(block.timestamp + 60 days), keccak256("w60"), 0);
        assertApproxEqAbs(risk.fairValue(address(t)), 968_888, 1);
    }

    function test_fairValue_atMaturityIsPdLgdOnly() public {
        _pastMaturity();
        assertEq(risk.fairValue(address(acme)), 988_000);
    }

    function test_fairValue_decreasesWithTimeToMaturity() public {
        RWAAssetToken far = _newAsset(1e18, 1e6, uint64(block.timestamp + 365 days), keccak256("far"), 0);
        RWAAssetToken near = _newAsset(1e18, 1e6, uint64(block.timestamp + 30 days), keccak256("near"), 0);
        assertLt(risk.fairValue(address(far)), risk.fairValue(address(near)));
        // 365 days at 12%: 0.988/1.12
        assertApproxEqAbs(risk.fairValue(address(far)), 882_142, 1);
    }

    function test_fairValue_defaulted_isFaceTimesOneMinusLgd() public {
        _pastMaturity();
        vm.startPrank(deployer);
        acme.enterGrace();
        vm.warp(block.timestamp + 48 hours);
        acme.markDefaulted();
        vm.stopPrank();
        assertEq(risk.fairValue(address(acme)), 400_000);
    }

    function test_fairValue_settled_isFace() public {
        _pastMaturity();
        _setAcmePd(5000); // PD is irrelevant once settled
        _fundAndSettle();
        assertEq(risk.fairValue(address(acme)), 1e6);
    }

    function test_fairValue_pdChangeReprices() public {
        _pastMaturity();
        _setAcmePd(5000);
        assertEq(risk.fairValue(address(acme)), 700_000);
        assertEq(risk.collateralValue(address(acme), 4_000e18), 2_800e6);
    }

    function test_fairValue_notListedReverts() public {
        vm.expectRevert(bytes("not listed"));
        risk.fairValue(makeAddr("random"));
    }

    function test_commodity_spotAndStale() public {
        assertEq(risk.fairValue(address(gold)), 65e6);
        vm.warp(block.timestamp + 1 days); // exactly maxPriceAge: still fresh
        assertEq(risk.fairValue(address(gold)), 65e6);
        vm.warp(block.timestamp + 1);
        vm.expectRevert(bytes("stale price"));
        risk.fairValue(address(gold));

        vm.prank(deployer);
        risk.setPrice(address(gold), 66e6);
        assertEq(risk.fairValue(address(gold)), 66e6);
        assertEq(risk.collateralValue(address(gold), 10e18), 660e6);
    }

    function test_setPrice_over20pctRevertsForFeederOnly() public {
        bytes32 feederRole = risk.PRICE_FEEDER();
        vm.prank(deployer);
        risk.grantRole(feederRole, feeder);
        assertFalse(risk.hasRole(risk.RISK_ADMIN(), feeder));

        vm.startPrank(feeder);
        vm.expectRevert(bytes("move too large"));
        risk.setPrice(address(gold), 78_000_001); // +20.0000015%
        vm.expectRevert(bytes("move too large"));
        risk.setPrice(address(gold), 51_999_999); // -20.0000015%
        risk.setPrice(address(gold), 78e6); // exactly +20%
        risk.setPrice(address(gold), 62_400_000); // exactly -20%
        vm.stopPrank();
        assertEq(risk.fairValue(address(gold)), 62_400_000);
    }

    function test_setPrice_riskAdminCanOverrideGuard() public {
        vm.prank(deployer); // holds RISK_ADMIN and PRICE_FEEDER
        risk.setPrice(address(gold), 130e6); // +100%
        assertEq(risk.fairValue(address(gold)), 130e6);
    }

    function test_setPrice_requiresFeederRole() public {
        bytes32 role = risk.PRICE_FEEDER();
        _expectUnauthorized(alice, role);
        vm.prank(alice);
        risk.setPrice(address(gold), 65e6);
    }

    function test_setPrice_firstPushUnguarded() public {
        address newAsset = makeAddr("newAsset");
        vm.startPrank(deployer);
        risk.setConfig(newAsset, goldCfg());
        vm.stopPrank();
        bytes32 feederRole = risk.PRICE_FEEDER();
        vm.prank(deployer);
        risk.grantRole(feederRole, feeder);
        vm.prank(feeder);
        risk.setPrice(newAsset, 1_000e6); // old == 0: any value accepted
        assertEq(risk.fairValue(newAsset), 1_000e6);
    }

    function test_setConfig_rejectsThresholdNotAboveLtv() public {
        vm.startPrank(deployer);
        RiskEngine.Config memory c = acmeCfg(200);
        c.liqThresholdBps = c.maxLtvBps; // equal
        vm.expectRevert(bytes("threshold <= LTV"));
        risk.setConfig(address(acme), c);
        c.liqThresholdBps = c.maxLtvBps - 1; // below
        vm.expectRevert(bytes("threshold <= LTV"));
        risk.setConfig(address(acme), c);
        c.liqThresholdBps = c.maxLtvBps + 1; // just above: ok
        risk.setConfig(address(acme), c);
        vm.stopPrank();
    }

    function test_setConfig_rejectsPdLgdOver100pct() public {
        vm.startPrank(deployer);
        RiskEngine.Config memory c = acmeCfg(10_001);
        vm.expectRevert(bytes("bad PD/LGD"));
        risk.setConfig(address(acme), c);
        c = acmeCfg(200);
        c.lgdBps = 10_001;
        vm.expectRevert(bytes("bad PD/LGD"));
        risk.setConfig(address(acme), c);
        c.lgdBps = 10_000;
        c.pdBps = 10_000; // boundary ok
        risk.setConfig(address(acme), c);
        vm.stopPrank();
    }

    function test_setConfig_rejectsUnpayableBonus() public {
        vm.startPrank(deployer);
        RiskEngine.Config memory c = acmeCfg(200);
        c.maxLtvBps = 8000;
        c.liqThresholdBps = 9500;
        c.liqBonusBps = 600; // 0.95 * 1.06 = 1.007 >= 1
        vm.expectRevert(bytes("bonus unpayable"));
        risk.setConfig(address(acme), c);
        c.liqBonusBps = 527; // 0.95 * 1.0527 = 1.0000650 >= 1
        vm.expectRevert(bytes("bonus unpayable"));
        risk.setConfig(address(acme), c);
        c.liqBonusBps = 526; // 0.95 * 1.0526 = 0.99997 < 1
        risk.setConfig(address(acme), c);
        vm.stopPrank();
    }

    function test_setConfig_onlyRiskAdmin() public {
        bytes32 role = risk.RISK_ADMIN();
        _expectUnauthorized(alice, role);
        vm.prank(alice);
        risk.setConfig(address(acme), acmeCfg(200));

        // PRICE_FEEDER alone is not enough
        bytes32 feederRole = risk.PRICE_FEEDER();
        vm.prank(deployer);
        risk.grantRole(feederRole, feeder);
        _expectUnauthorized(feeder, role);
        vm.prank(feeder);
        risk.setConfig(address(acme), acmeCfg(200));
    }
}
