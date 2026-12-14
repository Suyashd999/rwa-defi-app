// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {OnboardingBase} from "./OnboardingBase.sol";
import {AssetOnboarding} from "../src/AssetOnboarding.sol";
import {RWAAssetToken} from "../src/RWAAssetToken.sol";
import {RiskEngine} from "../src/RiskEngine.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20Errors} from "@openzeppelin/contracts/interfaces/draft-IERC6093.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @dev Malicious 6dp ERC-20 that re-enters AssetOnboarding.payOrder from transferFrom (C46).
contract ReentrantUSDC is ERC20 {
    AssetOnboarding public target;
    uint256 public targetId;
    bool public armed;

    constructor() ERC20("Evil USDC", "eUSDC") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amt) external {
        _mint(to, amt);
    }

    function arm(AssetOnboarding t, uint256 id) external {
        target = t;
        targetId = id;
        armed = true;
    }

    function transferFrom(address from, address to, uint256 value) public override returns (bool) {
        if (armed) {
            armed = false;
            target.payOrder(targetId);
        }
        return super.transferFrom(from, to, value);
    }
}

contract AssetOnboardingTest is OnboardingBase {
    // ================================================================== helpers

    function _pn(uint256 i, uint256 face) internal view returns (AssetOnboarding.SubmitParams memory) {
        return _p(debtor, string.concat("SC-2026-", vm.toString(1000 + i)), face, keccak256(abi.encode("doc", i)));
    }

    function _expectPaused() internal {
        vm.expectRevert(Pausable.EnforcedPause.selector);
    }

    function _rev(string memory s) internal {
        vm.expectRevert(bytes(s));
    }

    function _toInReview() internal returns (uint256 id) {
        id = _submit();
        _claim(id);
    }

    function _toChangesRequested() internal returns (uint256 id) {
        id = _toInReview();
        vm.prank(validator);
        ob.requestChanges(id, "Attach page 2 of the signed PO");
    }

    function _settleOutOfBand(RWAAssetToken t, uint256 amt) internal {
        vm.startPrank(deployer);
        usdc.approve(address(t), amt);
        t.fundSettlement(amt);
        t.markSettled();
        vm.stopPrank();
    }

    function _default(RWAAssetToken t) internal {
        vm.prank(deployer);
        t.enterGrace();
        vm.warp(block.timestamp + 48 hours);
        vm.prank(deployer);
        t.markDefaulted();
    }

    // ================================================================== constructor / setters

    function test_constructor_state() public view {
        assertTrue(ob.hasRole(ADMIN_R, deployer));
        assertEq(ob.tokenAdmin(), deployer);
        assertEq(ob.servicer(), deployer);
        assertEq(address(ob.usdc()), address(usdc));
        assertEq(ob.minTenor(), 1 days);
        assertEq(ob.maxTenor(), 365 days);
        assertEq(ob.defaultExposureLimit(), 250_000e6);
        assertTrue(ob.hasRole(VALIDATOR, validator));
        assertEq(address(lens.onboarding()), address(ob));
    }

    function test_revert_constructorZeroAddress() public {
        _rev("zero address");
        new AssetOnboarding(address(0), deployer, address(usdc), address(registry), address(risk), address(factory));
        _rev("zero address");
        new AssetOnboarding(deployer, address(0), address(usdc), address(registry), address(risk), address(factory));
        _rev("zero address");
        new AssetOnboarding(deployer, deployer, address(usdc), address(registry), address(risk), address(0));
    }

    function test_adminSetters_emit() public {
        vm.startPrank(admin);
        vm.expectEmit(address(ob));
        emit AssetOnboarding.IssuerExposureLimitSet(issuer, 75_000e6);
        ob.setIssuerExposureLimit(issuer, 75_000e6);
        assertEq(ob.exposureLimitOf(issuer), 75_000e6);
        ob.setIssuerExposureLimit(issuer, 0);
        assertEq(ob.exposureLimitOf(issuer), 250_000e6);

        vm.expectEmit(address(ob));
        emit AssetOnboarding.DefaultExposureLimitSet(1_000_000e6);
        ob.setDefaultExposureLimit(1_000_000e6);
        assertEq(ob.exposureLimitOf(issuer), 1_000_000e6);

        vm.expectEmit(address(ob));
        emit AssetOnboarding.TenorBoundsSet(2 days, 90 days);
        ob.setTenorBounds(2 days, 90 days);
        assertEq(ob.minTenor(), 2 days);
        assertEq(ob.maxTenor(), 90 days);

        vm.expectEmit(address(ob));
        emit AssetOnboarding.ServicerSet(outsider);
        ob.setServicer(outsider);
        vm.expectEmit(address(ob));
        emit AssetOnboarding.TokenAdminSet(outsider);
        ob.setTokenAdmin(outsider);
        vm.stopPrank();
    }

    function test_revert_adminSetters_onlyAdmin() public {
        _expectUnauthorized(outsider, ADMIN_R);
        vm.prank(outsider);
        ob.setDefaultExposureLimit(1);
        _expectUnauthorized(validator, ADMIN_R);
        vm.prank(validator);
        ob.pause();
        _expectUnauthorized(issuer, ADMIN_R);
        vm.prank(issuer);
        ob.approveIssuer(issuer);
    }

    function test_revert_badTenorBounds() public {
        vm.startPrank(admin);
        _rev("bad tenor bounds");
        ob.setTenorBounds(0, 10 days);
        _rev("bad tenor bounds");
        ob.setTenorBounds(10 days, 9 days);
        _rev("bad tenor bounds");
        ob.setTenorBounds(1 days, 3651 days);
        ob.setTenorBounds(1 days, 3650 days); // boundary ok
        vm.stopPrank();
    }

    function test_revert_zeroLimit() public {
        vm.prank(admin);
        _rev("zero limit");
        ob.setDefaultExposureLimit(0);
    }

    function test_revert_setServicer_zeroAddress() public {
        vm.startPrank(admin);
        _rev("zero address");
        ob.setServicer(address(0));
        _rev("zero address");
        ob.setTokenAdmin(address(0));
        vm.stopPrank();
    }

    // ================================================================== issuer lifecycle

    function test_apply_pending() public {
        vm.expectEmit(address(ob));
        emit AssetOnboarding.IssuerApplied(issuer, "Harbor Metalworks Ltd", PROFILE);
        vm.prank(issuer);
        ob.applyAsIssuer("Harbor Metalworks Ltd", PROFILE);
        AssetOnboarding.IssuerProfile memory p = ob.getIssuer(issuer);
        assertEq(uint8(p.status), uint8(AssetOnboarding.IssuerStatus.Pending));
        assertEq(p.appliedAt, block.timestamp);
        assertEq(p.decidedAt, 0);
        assertEq(p.profileHash, PROFILE);
        assertEq(p.companyName, "Harbor Metalworks Ltd");
        assertEq(ob.issuerCount(), 1);
        assertEq(ob.issuerList(0), issuer);
        assertFalse(ob.isActiveIssuer(issuer));
    }

    function test_approveIssuer() public {
        vm.prank(issuer);
        ob.applyAsIssuer("Harbor Metalworks Ltd", PROFILE);
        vm.warp(block.timestamp + 1 hours);
        vm.expectEmit(address(ob));
        emit AssetOnboarding.IssuerStatusChanged(issuer, AssetOnboarding.IssuerStatus.Approved, "", admin);
        vm.prank(admin);
        ob.approveIssuer(issuer);
        assertTrue(ob.isActiveIssuer(issuer));
        assertEq(ob.getIssuer(issuer).decidedAt, block.timestamp);
    }

    function test_rejectIssuer_thenReapply() public {
        vm.prank(issuer);
        ob.applyAsIssuer("Harbor Metalworks Ltd", PROFILE);
        vm.expectEmit(address(ob));
        emit AssetOnboarding.IssuerStatusChanged(
            issuer, AssetOnboarding.IssuerStatus.Rejected, "Profile document unreadable", admin
        );
        vm.prank(admin);
        ob.rejectIssuer(issuer, "Profile document unreadable");
        assertEq(uint8(ob.getIssuer(issuer).status), uint8(AssetOnboarding.IssuerStatus.Rejected));

        vm.warp(block.timestamp + 1 days);
        vm.prank(issuer);
        ob.applyAsIssuer("Harbor Metalworks Ltd", keccak256("profile-v2.pdf"));
        AssetOnboarding.IssuerProfile memory p = ob.getIssuer(issuer);
        assertEq(uint8(p.status), uint8(AssetOnboarding.IssuerStatus.Pending));
        assertEq(p.decidedAt, 0);
        assertEq(p.profileHash, keccak256("profile-v2.pdf"));
        assertEq(ob.issuerCount(), 1, "not pushed twice");
    }

    function test_revert_reapplyCooldown() public {
        vm.prank(issuer);
        ob.applyAsIssuer("Harbor Metalworks Ltd", PROFILE);
        vm.prank(admin);
        ob.rejectIssuer(issuer, "Incomplete");
        vm.warp(block.timestamp + 1 days - 1);
        vm.prank(issuer);
        _rev("reapply cooldown");
        ob.applyAsIssuer("Harbor Metalworks Ltd", PROFILE);
    }

    function test_suspend_reinstate() public {
        _activeIssuer(issuer);
        vm.expectEmit(address(ob));
        emit AssetOnboarding.IssuerStatusChanged(
            issuer, AssetOnboarding.IssuerStatus.Suspended, "Late filings", admin
        );
        vm.prank(admin);
        ob.suspendIssuer(issuer, "Late filings");
        assertFalse(ob.isActiveIssuer(issuer));
        vm.expectEmit(address(ob));
        emit AssetOnboarding.IssuerStatusChanged(issuer, AssetOnboarding.IssuerStatus.Approved, "", admin);
        vm.prank(admin);
        ob.reinstateIssuer(issuer);
        assertTrue(ob.isActiveIssuer(issuer));
    }

    function test_revert_issuerAdminFns_badIssuerStatus() public {
        vm.startPrank(admin);
        _rev("bad issuer status");
        ob.approveIssuer(issuer); // None
        _rev("bad issuer status");
        ob.suspendIssuer(issuer, "x");
        _rev("bad issuer status");
        ob.reinstateIssuer(issuer);
        _rev("bad issuer status");
        ob.rejectIssuer(issuer, "x");
        vm.stopPrank();
        _activeIssuer(issuer);
        vm.prank(admin);
        _rev("bad issuer status");
        ob.approveIssuer(issuer); // already Approved
    }

    function test_revert_applyUnverified() public {
        vm.prank(dave);
        _rev("not verified");
        ob.applyAsIssuer("Dave Co", PROFILE);
    }

    function test_revert_validatorCannotApply() public {
        vm.prank(validator);
        _rev("validator cannot be issuer");
        ob.applyAsIssuer("Desk", PROFILE);
    }

    function test_revert_adminCannotApply() public {
        vm.prank(admin);
        _rev("admin cannot be issuer");
        ob.applyAsIssuer("Platform", PROFILE);
    }

    function test_revert_servicerCannotApply() public {
        vm.prank(admin);
        ob.setServicer(outsider);
        vm.prank(outsider);
        _rev("servicer cannot be issuer");
        ob.applyAsIssuer("Servicer Co", PROFILE);
    }

    function test_revert_tokenAdminCannotApply() public {
        vm.prank(admin);
        ob.setTokenAdmin(outsider);
        vm.prank(outsider);
        _rev("token admin cannot be issuer");
        ob.applyAsIssuer("Token Admin Co", PROFILE);
    }

    function test_revert_alreadyApplied() public {
        vm.startPrank(issuer);
        ob.applyAsIssuer("Harbor Metalworks Ltd", PROFILE);
        _rev("already applied");
        ob.applyAsIssuer("Harbor Metalworks Ltd", PROFILE);
        vm.stopPrank();
    }

    function test_revert_applyBadName() public {
        vm.startPrank(issuer);
        _rev("bad name");
        ob.applyAsIssuer("", PROFILE);
        _rev("bad name");
        ob.applyAsIssuer(string(new bytes(65)), PROFILE);
        vm.stopPrank();
    }

    function test_revert_applyMissingProfile() public {
        vm.prank(issuer);
        _rev("missing document");
        ob.applyAsIssuer("Harbor Metalworks Ltd", bytes32(0));
    }

    function test_revert_approveIssuerUnverified() public {
        vm.prank(issuer);
        ob.applyAsIssuer("Harbor Metalworks Ltd", PROFILE);
        vm.prank(deployer);
        registry.setKYC(issuer, false, 0, bytes32(0));
        vm.prank(admin);
        _rev("issuer not verified");
        ob.approveIssuer(issuer);
    }

    function test_revert_reinstateIssuerUnverified() public {
        _activeIssuer(issuer);
        vm.prank(admin);
        ob.suspendIssuer(issuer, "Review");
        vm.prank(deployer);
        registry.setKYC(issuer, false, 0, bytes32(0));
        vm.prank(admin);
        _rev("issuer not verified");
        ob.reinstateIssuer(issuer);
    }

    function test_revert_issuerDecisionBadNote() public {
        vm.prank(issuer);
        ob.applyAsIssuer("Harbor Metalworks Ltd", PROFILE);
        vm.startPrank(admin);
        _rev("bad note");
        ob.rejectIssuer(issuer, "");
        ob.approveIssuer(issuer);
        _rev("bad note");
        ob.suspendIssuer(issuer, string(new bytes(281)));
        vm.stopPrank();
    }

    function test_getIssuers_paging() public {
        (address[] memory a0, AssetOnboarding.IssuerProfile[] memory p0) = lens.getIssuers(0, 10);
        assertEq(a0.length, 0);
        assertEq(p0.length, 0);

        address[3] memory who = [issuer, issuer2, outsider];
        for (uint256 i; i < 3; ++i) {
            vm.prank(who[i]);
            ob.applyAsIssuer("Fictitious Co", PROFILE);
        }
        (address[] memory a, AssetOnboarding.IssuerProfile[] memory p) = lens.getIssuers(0, 1000);
        assertEq(a.length, 3);
        assertEq(a[2], outsider);
        assertEq(uint8(p[1].status), uint8(AssetOnboarding.IssuerStatus.Pending));
        (a,) = lens.getIssuers(1, 1);
        assertEq(a.length, 1);
        assertEq(a[0], issuer2);
        (a,) = lens.getIssuers(5, 9);
        assertEq(a.length, 0);
        (a,) = lens.getIssuers(2, 1);
        assertEq(a.length, 0);
    }

    function test_revert_getIssuers_rangeTooLarge() public {
        for (uint256 i; i < 101; ++i) {
            address u = address(uint160(0x10000 + i));
            _kyc(u);
            vm.prank(u);
            ob.applyAsIssuer("Fictitious Co", PROFILE);
        }
        (address[] memory a,) = lens.getIssuers(0, 99);
        assertEq(a.length, 100);
        _rev("range too large");
        lens.getIssuers(0, 100);
    }

    function test_getApplications_paging_and_rangeTooLarge() public {
        assertEq(lens.getApplications(1, 10).length, 0);
        _activeIssuer(issuer);
        vm.prank(admin);
        ob.setDefaultExposureLimit(1_000_000_000e6);
        for (uint256 i; i < 101; ++i) {
            vm.prank(issuer);
            ob.submitApplication(_pn(i, 1e6));
        }
        AssetOnboarding.Application[] memory apps = lens.getApplications(0, 5);
        assertEq(apps.length, 5);
        assertEq(apps[0].id, 1);
        assertEq(lens.getApplications(100, 1000).length, 2);
        assertEq(lens.getApplications(1, 100).length, 100);
        _rev("range too large");
        lens.getApplications(1, 101);
    }

    // ================================================================== SoD (1.3)

    function test_revert_grantValidatorToIssuer() public {
        vm.prank(issuer);
        ob.applyAsIssuer("Harbor Metalworks Ltd", PROFILE); // Pending is already an issuer
        vm.prank(admin);
        _rev("issuer cannot be validator");
        ob.grantRole(VALIDATOR, issuer);
    }

    function test_ok_grantValidatorToRejectedIssuer() public {
        vm.prank(issuer);
        ob.applyAsIssuer("Harbor Metalworks Ltd", PROFILE);
        vm.prank(admin);
        ob.rejectIssuer(issuer, "Not eligible");
        vm.prank(admin);
        ob.grantRole(VALIDATOR, issuer);
        assertTrue(ob.hasRole(VALIDATOR, issuer));
    }

    function test_revert_grantAdminToIssuer() public {
        _activeIssuer(issuer);
        vm.prank(admin);
        _rev("issuer cannot be admin");
        ob.grantRole(ADMIN_R, issuer);
    }

    function test_revert_grantAdminToValidator() public {
        vm.prank(admin);
        _rev("validator cannot be admin");
        ob.grantRole(ADMIN_R, validator);
    }

    function test_revert_grantValidatorToAdmin() public {
        vm.prank(admin);
        _rev("admin cannot be validator");
        ob.grantRole(VALIDATOR, admin); // self-grant
        vm.prank(admin);
        ob.grantRole(ADMIN_R, outsider);
        vm.prank(admin);
        _rev("admin cannot be validator");
        ob.grantRole(VALIDATOR, outsider);
    }

    function test_revert_grantRole_onlyAdmin() public {
        _expectUnauthorized(validator, ADMIN_R);
        vm.prank(validator);
        ob.grantRole(VALIDATOR, outsider);
    }

    function test_revert_setServicerToIssuer() public {
        _activeIssuer(issuer);
        vm.prank(admin);
        _rev("servicer cannot be issuer");
        ob.setServicer(issuer);
    }

    function test_revert_setTokenAdminToIssuer() public {
        _activeIssuer(issuer);
        vm.prank(admin);
        _rev("token admin cannot be issuer");
        ob.setTokenAdmin(issuer);
    }

    // ================================================================== submit

    function test_submit() public {
        _activeIssuer(issuer);
        AssetOnboarding.SubmitParams memory p = _p();
        vm.expectEmit(address(ob));
        emit AssetOnboarding.ApplicationSubmitted(
            1, issuer, debtor, FACE, p.dueDate, DOC, REF, "Summit Construction Co"
        );
        vm.prank(issuer);
        uint256 id = ob.submitApplication(p);
        assertEq(id, 1);
        assertEq(ob.applicationCount(), 1);
        AssetOnboarding.Application memory a = _app(id);
        assertEq(a.id, 1);
        assertEq(a.issuer, issuer);
        assertEq(a.debtor, debtor);
        assertEq(a.validator, address(0));
        assertEq(uint8(a.state), uint8(AssetOnboarding.AppState.Submitted));
        assertEq(uint8(a.debtorStatus), uint8(AssetOnboarding.DebtorStatus.Pending));
        assertEq(a.revision, 1);
        assertEq(a.dueDate, p.dueDate);
        assertEq(a.submittedAt, block.timestamp);
        assertEq(a.faceAmount, FACE);
        assertEq(a.documentHash, DOC);
        bytes32 rk = ob.refKeyOf(debtor, REF);
        assertEq(a.refKey, rk);
        assertEq(rk, keccak256(abi.encode(debtor, REF)));
        assertEq(a.workOrderRef, REF);
        assertEq(a.debtorName, "Summit Construction Co");
        assertEq(a.priorDocApp, 0);
        assertEq(a.priorRefApp, 0);
        assertEq(ob.docHashOwner(DOC), 1);
        assertEq(ob.refKeyOwner(rk), 1);
        assertEq(ob.lastAppByDoc(DOC), 1);
        assertEq(ob.lastAppByRefKey(rk), 1);
        assertEq(_exposure(issuer), FACE);
    }

    function test_revert_submit_notActiveIssuer() public {
        vm.prank(issuer);
        _rev("issuer not active");
        ob.submitApplication(_p()); // None
        vm.prank(issuer);
        ob.applyAsIssuer("Harbor Metalworks Ltd", PROFILE);
        vm.prank(issuer);
        _rev("issuer not active");
        ob.submitApplication(_p()); // Pending
    }

    function test_revert_suspendedIssuerSubmit() public {
        _activeIssuer(issuer);
        vm.prank(admin);
        ob.suspendIssuer(issuer, "Under review");
        vm.prank(issuer);
        _rev("issuer not active");
        ob.submitApplication(_p());
    }

    function test_revert_submit_issuerKycExpired() public {
        _activeIssuer(issuer);
        vm.prank(deployer);
        registry.setKYC(issuer, true, uint64(block.timestamp + 1), bytes32(0));
        vm.warp(block.timestamp + 2);
        AssetOnboarding.SubmitParams memory p = _p();
        vm.prank(issuer);
        _rev("not verified");
        ob.submitApplication(p);
    }

    function test_revert_badDebtor() public {
        _activeIssuer(issuer);
        AssetOnboarding.SubmitParams memory p = _p();
        p.debtor = address(0);
        vm.prank(issuer);
        _rev("bad debtor");
        ob.submitApplication(p);
    }

    function test_revert_debtorIsIssuer() public {
        _activeIssuer(issuer);
        AssetOnboarding.SubmitParams memory p = _p();
        p.debtor = issuer;
        vm.prank(issuer);
        _rev("debtor is issuer");
        ob.submitApplication(p);
    }

    function test_revert_badDebtorName() public {
        _activeIssuer(issuer);
        AssetOnboarding.SubmitParams memory p = _p();
        p.debtorName = "";
        vm.prank(issuer);
        _rev("bad name");
        ob.submitApplication(p);
        p.debtorName = string(new bytes(65));
        vm.prank(issuer);
        _rev("bad name");
        ob.submitApplication(p);
    }

    function test_revert_badRefCharset() public {
        _activeIssuer(issuer);
        AssetOnboarding.SubmitParams memory p = _p();
        string[5] memory bad = ["sc-2026-0142", "SC 2026", "SC-2026-0142-ABCDEFGHIJKLMNOPQRST", "", "SC#1"];
        assertEq(bytes(bad[2]).length, 33);
        for (uint256 i; i < bad.length; ++i) {
            p.workOrderRef = bad[i];
            vm.prank(issuer);
            _rev("bad reference");
            ob.submitApplication(p);
        }
        p.workOrderRef = "AZ09-_/.AZ09-_/.AZ09-_/.AZ09-_/."; // 32 bytes, every allowed char class
        vm.prank(issuer);
        ob.submitApplication(p);
    }

    function test_revert_zeroAmount() public {
        _activeIssuer(issuer);
        AssetOnboarding.SubmitParams memory p = _p();
        p.faceAmount = 0;
        vm.prank(issuer);
        _rev("zero amount");
        ob.submitApplication(p);
    }

    function test_revert_exposureLimit() public {
        _activeIssuer(issuer);
        vm.prank(admin);
        ob.setIssuerExposureLimit(issuer, 60_000e6);
        uint256 id = _submit(); // 50k
        AssetOnboarding.SubmitParams memory p = _p(debtor, REF2, 10_000e6 + 1, DOC2);
        vm.prank(issuer);
        _rev("exposure limit");
        ob.submitApplication(p);

        // resubmit delta: 50k -> 60k ok, 60k + 1 not
        _claim(id);
        vm.prank(validator);
        ob.requestChanges(id, "Amount");
        AssetOnboarding.SubmitParams memory r = _p();
        r.faceAmount = 60_000e6 + 1;
        vm.prank(issuer);
        _rev("exposure limit");
        ob.resubmit(id, r, "Updated amount");
        r.faceAmount = 60_000e6;
        vm.prank(issuer);
        ob.resubmit(id, r, "Updated amount");
        assertEq(_exposure(issuer), 60_000e6);
    }

    function test_revert_tenorTooSoon() public {
        _activeIssuer(issuer);
        vm.warp(block.timestamp + 3 days);
        AssetOnboarding.SubmitParams memory p = _p();
        p.dueDate = uint64(block.timestamp + 1 days - 1);
        vm.prank(issuer);
        _rev("due date too soon");
        ob.submitApplication(p);
        p.dueDate = uint64(block.timestamp + 1 days);
        vm.prank(issuer);
        ob.submitApplication(p);
    }

    function test_revert_tenorTooFar() public {
        _activeIssuer(issuer);
        vm.warp(block.timestamp + 3 days);
        AssetOnboarding.SubmitParams memory p = _p();
        p.dueDate = uint64(block.timestamp + 365 days + 1);
        vm.prank(issuer);
        _rev("due date too far");
        ob.submitApplication(p);
        p.dueDate = uint64(block.timestamp + 365 days);
        vm.prank(issuer);
        ob.submitApplication(p);
    }

    function test_revert_missingDocument() public {
        _activeIssuer(issuer);
        AssetOnboarding.SubmitParams memory p = _p();
        p.documentHash = bytes32(0);
        vm.prank(issuer);
        _rev("missing document");
        ob.submitApplication(p);
    }

    function test_revert_documentInUse() public {
        _submit();
        AssetOnboarding.SubmitParams memory p = _p(debtor, REF2, FACE, DOC);
        vm.prank(issuer);
        _rev("document in use");
        ob.submitApplication(p);
    }

    function test_revert_documentAlreadyTokenized() public {
        _activeIssuer(issuer);
        AssetOnboarding.SubmitParams memory p = _p(debtor, REF, FACE, ACME_DOC);
        vm.prank(issuer);
        _rev("document already tokenized");
        ob.submitApplication(p);
    }

    function test_revert_referenceInUse_sameDebtor() public {
        _submit();
        AssetOnboarding.SubmitParams memory p = _p(debtor, REF, FACE, DOC2);
        vm.prank(issuer);
        _rev("reference in use");
        ob.submitApplication(p);
    }

    function test_ok_sameRef_otherDebtor() public {
        _submit();
        AssetOnboarding.SubmitParams memory p = _p(outsider, REF, FACE, DOC2);
        vm.prank(issuer);
        uint256 id = ob.submitApplication(p);
        assertEq(id, 2);
    }

    // ================================================================== debtor

    function test_confirm() public {
        uint256 id = _submit();
        bytes32 th = ob.termsHash(id);
        AssetOnboarding.Application memory a = _app(id);
        assertEq(
            th,
            keccak256(
                abi.encode(
                    block.chainid, address(ob), id, a.revision, a.issuer, a.debtor, a.faceAmount, a.dueDate,
                    a.documentHash, a.refKey
                )
            )
        );
        vm.expectEmit(address(ob));
        emit AssetOnboarding.DebtorConfirmed(id, debtor, 1, th);
        vm.prank(debtor);
        ob.confirmOrder(id, th);
        a = _app(id);
        assertEq(uint8(a.debtorStatus), uint8(AssetOnboarding.DebtorStatus.Confirmed));
        assertEq(a.debtorTermsHash, th);
        assertEq(uint8(a.state), uint8(AssetOnboarding.AppState.Submitted));
    }

    function test_confirm_whileInReview() public {
        uint256 id = _toInReview();
        _confirm(id);
        assertEq(uint8(_app(id).debtorStatus), uint8(AssetOnboarding.DebtorStatus.Confirmed));
    }

    function test_dispute() public {
        uint256 id = _submit();
        vm.expectEmit(address(ob));
        emit AssetOnboarding.DebtorDisputed(id, debtor, 1, "We never ordered these items");
        vm.prank(debtor);
        ob.disputeOrder(id, "We never ordered these items");
        AssetOnboarding.Application memory a = _app(id);
        assertEq(uint8(a.debtorStatus), uint8(AssetOnboarding.DebtorStatus.Disputed));
        assertEq(uint8(a.state), uint8(AssetOnboarding.AppState.Submitted));
    }

    function test_revert_notDebtor() public {
        uint256 id = _submit();
        bytes32 th = ob.termsHash(id);
        vm.startPrank(outsider);
        _rev("not debtor");
        ob.confirmOrder(id, th);
        _rev("not debtor");
        ob.disputeOrder(id, "x");
        _rev("not debtor");
        ob.payOrder(id);
        vm.stopPrank();
    }

    function test_revert_confirmNotOpen() public {
        uint256 id = _toChangesRequested();
        bytes32 th = ob.termsHash(id);
        vm.prank(debtor);
        _rev("not open");
        ob.confirmOrder(id, th);
        vm.prank(debtor);
        _rev("not open");
        ob.disputeOrder(id, "x");
    }

    function test_revert_alreadyResponded() public {
        uint256 id = _submit();
        _confirm(id);
        bytes32 th = ob.termsHash(id);
        vm.startPrank(debtor);
        _rev("already responded");
        ob.confirmOrder(id, th);
        _rev("already responded");
        ob.disputeOrder(id, "Changed my mind");
        vm.stopPrank();
    }

    function test_revert_confirmUnverifiedDebtor() public {
        uint256 id = _submit();
        bytes32 th = ob.termsHash(id);
        vm.prank(deployer);
        registry.setKYC(debtor, false, 0, bytes32(0));
        vm.prank(debtor);
        _rev("debtor not verified");
        ob.confirmOrder(id, th);
    }

    function test_ok_disputeUnverifiedDebtor() public {
        uint256 id = _submit();
        vm.prank(deployer);
        registry.setKYC(debtor, false, 0, bytes32(0));
        vm.prank(debtor);
        ob.disputeOrder(id, "Not ours");
        assertEq(uint8(_app(id).debtorStatus), uint8(AssetOnboarding.DebtorStatus.Disputed));
    }

    function test_revert_disputeBadNote() public {
        uint256 id = _submit();
        vm.prank(debtor);
        _rev("bad note");
        ob.disputeOrder(id, "");
    }

    function test_revert_confirmStaleTerms() public {
        uint256 id = _toInReview();
        bytes32 stale = ob.termsHash(id); // debtor loads rev 1
        vm.prank(validator);
        ob.requestChanges(id, "Fix amount");
        AssetOnboarding.SubmitParams memory p = _p();
        p.faceAmount = 48_000e6;
        vm.prank(issuer);
        ob.resubmit(id, p, "Amount fixed");
        vm.prank(debtor);
        _rev("terms changed");
        ob.confirmOrder(id, stale);
        _confirm(id); // fresh hash works
    }

    // ================================================================== validator

    function test_claim() public {
        uint256 id = _submit();
        vm.expectEmit(address(ob));
        emit AssetOnboarding.ReviewClaimed(id, validator);
        _claim(id);
        AssetOnboarding.Application memory a = _app(id);
        assertEq(uint8(a.state), uint8(AssetOnboarding.AppState.InReview));
        assertEq(a.validator, validator);
    }

    function test_revert_claim_notValidator() public {
        uint256 id = _submit();
        _expectUnauthorized(outsider, VALIDATOR);
        vm.prank(outsider);
        ob.claimReview(id);
    }

    function test_revert_notClaimable() public {
        uint256 id = _toInReview();
        vm.prank(validator);
        _rev("not claimable");
        ob.claimReview(id);
    }

    function test_revert_conflictOfInterest() public {
        // validator named as debtor
        _activeIssuer(issuer);
        AssetOnboarding.SubmitParams memory p = _p(validator, REF, FACE, DOC);
        vm.prank(issuer);
        uint256 id = ob.submitApplication(p);
        vm.prank(validator);
        _rev("conflict of interest");
        ob.claimReview(id);
    }

    function test_revert_suspendedIssuerClaim() public {
        uint256 id = _submit();
        vm.prank(admin);
        ob.suspendIssuer(issuer, "Under review");
        vm.prank(validator);
        _rev("issuer not active");
        ob.claimReview(id);
    }

    function test_release_byClaimer() public {
        uint256 id = _toInReview();
        vm.expectEmit(address(ob));
        emit AssetOnboarding.ReviewReleased(id, validator, validator);
        vm.prank(validator);
        ob.releaseReview(id);
        AssetOnboarding.Application memory a = _app(id);
        assertEq(uint8(a.state), uint8(AssetOnboarding.AppState.Submitted));
        assertEq(a.validator, address(0));
    }

    function test_release_byAdmin() public {
        uint256 id = _toInReview();
        vm.expectEmit(address(ob));
        emit AssetOnboarding.ReviewReleased(id, validator, admin);
        vm.prank(admin);
        ob.releaseReview(id);
        assertEq(uint8(_state(id)), uint8(AssetOnboarding.AppState.Submitted));
    }

    function test_revert_release() public {
        uint256 id = _submit();
        vm.prank(validator);
        _rev("not in review");
        ob.releaseReview(id);
        _claim(id);
        vm.prank(outsider);
        _rev("not claimer");
        ob.releaseReview(id);
    }

    function test_requestChanges() public {
        uint256 id = _toInReview();
        vm.expectEmit(address(ob));
        emit AssetOnboarding.ChangesRequested(id, validator, "Attach page 2");
        vm.prank(validator);
        ob.requestChanges(id, "Attach page 2");
        AssetOnboarding.Application memory a = _app(id);
        assertEq(uint8(a.state), uint8(AssetOnboarding.AppState.ChangesRequested));
        assertEq(a.validator, address(0));
        assertEq(_exposure(issuer), FACE);
        assertEq(ob.docHashOwner(DOC), id);
    }

    function test_resubmit_resetsDebtor_bumpsRevision_movesReservations() public {
        uint256 id = _submit();
        _confirm(id);
        _claim(id);
        vm.prank(validator);
        ob.requestChanges(id, "Wrong PO");
        bytes32 oldRk = ob.refKeyOf(debtor, REF);
        bytes32 newRk = ob.refKeyOf(debtor, REF2);
        vm.warp(block.timestamp + 1 hours);
        AssetOnboarding.SubmitParams memory p = _p(debtor, REF2, 48_000e6, DOC2);
        p.debtorName = "Summit Construction Company";
        vm.expectEmit(address(ob));
        emit AssetOnboarding.ApplicationResubmitted(
            id, issuer, debtor, 2, 48_000e6, p.dueDate, DOC2, REF2, "Summit Construction Company", "New PO attached"
        );
        vm.prank(issuer);
        ob.resubmit(id, p, "New PO attached");
        AssetOnboarding.Application memory a = _app(id);
        assertEq(a.revision, 2);
        assertEq(uint8(a.state), uint8(AssetOnboarding.AppState.Submitted));
        assertEq(uint8(a.debtorStatus), uint8(AssetOnboarding.DebtorStatus.Pending));
        assertEq(a.debtorTermsHash, bytes32(0));
        assertEq(a.validator, address(0));
        assertEq(a.submittedAt, block.timestamp);
        assertEq(a.faceAmount, 48_000e6);
        assertEq(a.documentHash, DOC2);
        assertEq(a.refKey, newRk);
        assertEq(a.workOrderRef, REF2);
        assertEq(ob.docHashOwner(DOC), 0);
        assertEq(ob.docHashOwner(DOC2), id);
        assertEq(ob.refKeyOwner(oldRk), 0);
        assertEq(ob.refKeyOwner(newRk), id);
        assertEq(ob.lastAppByDoc(DOC2), id);
        assertEq(ob.lastAppByDoc(DOC), id, "history head of old doc stays");
        assertEq(_exposure(issuer), 48_000e6);
    }

    function test_resubmit_onlyDebtorName_bumpsRevision_resetsDebtor_emitsName() public {
        uint256 id = _submit();
        _confirm(id);
        bytes32 th1 = ob.termsHash(id);
        _claim(id);
        vm.prank(validator);
        ob.requestChanges(id, "Debtor legal name");
        AssetOnboarding.SubmitParams memory p = _p();
        p.dueDate = _app(id).dueDate;
        p.debtorName = "Summit Construction Co (Holdings)";
        vm.expectEmit(address(ob));
        emit AssetOnboarding.ApplicationResubmitted(
            id, issuer, debtor, 2, FACE, p.dueDate, DOC, REF, "Summit Construction Co (Holdings)", "Legal name"
        );
        vm.prank(issuer);
        ob.resubmit(id, p, "Legal name");
        AssetOnboarding.Application memory a = _app(id);
        assertEq(a.revision, 2);
        assertEq(uint8(a.debtorStatus), uint8(AssetOnboarding.DebtorStatus.Pending));
        assertEq(a.debtorName, "Summit Construction Co (Holdings)");
        assertTrue(ob.termsHash(id) != th1, "revision is in termsHash");
        assertEq(ob.docHashOwner(DOC), id, "unchanged lock kept");
        assertEq(_exposure(issuer), FACE);
    }

    function test_revert_resubmit_checks() public {
        uint256 id = _toInReview();
        AssetOnboarding.SubmitParams memory p = _p();
        vm.prank(outsider);
        _rev("not issuer");
        ob.resubmit(id, p, "x");
        vm.prank(issuer);
        _rev("not awaiting changes");
        ob.resubmit(id, p, "x");
        vm.prank(validator);
        ob.requestChanges(id, "x");
        vm.prank(issuer);
        _rev("bad note");
        ob.resubmit(id, p, "");
        // other submit checks apply to resubmit
        p.debtor = issuer;
        vm.prank(issuer);
        _rev("debtor is issuer");
        ob.resubmit(id, p, "x");
        // doc held by another open application
        AssetOnboarding.SubmitParams memory other = _p(debtor, REF2, 1e6, DOC2);
        vm.prank(issuer);
        ob.submitApplication(other);
        p = _p(debtor, REF, FACE, DOC2);
        vm.prank(issuer);
        _rev("document in use");
        ob.resubmit(id, p, "x");
        p = _p(debtor, REF2, FACE, DOC);
        vm.prank(issuer);
        _rev("reference in use");
        ob.resubmit(id, p, "x");
        // suspended / expired KYC
        vm.prank(admin);
        ob.suspendIssuer(issuer, "Hold");
        vm.prank(issuer);
        _rev("issuer not active");
        ob.resubmit(id, _p(), "x");
        vm.prank(admin);
        ob.reinstateIssuer(issuer);
        vm.prank(deployer);
        registry.setKYC(issuer, false, 0, bytes32(0));
        vm.prank(issuer);
        _rev("not verified");
        ob.resubmit(id, _p(), "x");
    }

    function test_approve() public {
        uint256 id = _submit();
        _confirm(id);
        _claim(id);
        vm.warp(block.timestamp + 1 hours);
        AssetOnboarding.RiskParams memory r = _risk();
        vm.expectEmit(address(ob));
        emit AssetOnboarding.ApplicationApproved(id, validator, r, "Called Summit AP desk; PO confirmed");
        _approveApp(id);
        AssetOnboarding.Application memory a = _app(id);
        assertEq(uint8(a.state), uint8(AssetOnboarding.AppState.Approved));
        assertEq(a.approvedBy, validator);
        assertEq(a.validator, validator);
        assertEq(a.decidedAt, block.timestamp);
        assertEq(a.debtorCheck, "Called Summit AP desk; PO confirmed");
        assertEq(a.risk.pdBps, 300);
        assertEq(a.risk.liqThresholdBps, 8000);
    }

    function test_revert_approveWithoutConfirmation() public {
        uint256 id = _toInReview();
        vm.prank(validator);
        _rev("debtor not confirmed");
        ob.approve(id, _risk(), "check");
    }

    function test_revert_approveDisputed() public {
        uint256 id = _toInReview();
        vm.prank(debtor);
        ob.disputeOrder(id, "We never ordered these items");
        vm.prank(validator);
        _rev("debtor not confirmed");
        ob.approve(id, _risk(), "check");
    }

    function test_revert_approveAfterDueDate() public {
        uint256 id = _submit();
        _confirm(id);
        _claim(id);
        _toDue(id);
        vm.prank(validator);
        _rev("due date passed");
        ob.approve(id, _risk(), "check");
    }

    function test_revert_approveWithoutDebtorCheck() public {
        uint256 id = _submit();
        _confirm(id);
        _claim(id);
        vm.startPrank(validator);
        _rev("debtor check required");
        ob.approve(id, _risk(), "");
        _rev("debtor check required");
        ob.approve(id, _risk(), string(new bytes(281)));
        vm.stopPrank();
    }

    function test_revert_approveDebtorKycExpired() public {
        uint256 id = _submit();
        _confirm(id);
        _claim(id);
        vm.prank(deployer);
        registry.setKYC(debtor, false, 0, bytes32(0));
        vm.prank(validator);
        _rev("debtor not verified");
        ob.approve(id, _risk(), "check");
    }

    function test_revert_suspendedIssuerApprove() public {
        uint256 id = _submit();
        _confirm(id);
        _claim(id);
        vm.prank(admin);
        ob.suspendIssuer(issuer, "Hold");
        vm.prank(validator);
        _rev("issuer not active");
        ob.approve(id, _risk(), "check");
    }

    function test_revert_notClaimer() public {
        uint256 id = _submit();
        _confirm(id);
        address v2 = makeAddr("validator2");
        vm.prank(admin);
        ob.grantRole(VALIDATOR, v2);
        // not in review yet
        vm.prank(validator);
        _rev("not in review");
        ob.approve(id, _risk(), "check");
        _claim(id);
        vm.startPrank(v2);
        _rev("not claimer");
        ob.approve(id, _risk(), "check");
        _rev("not claimer");
        ob.reject(id, "x");
        _rev("not claimer");
        ob.requestChanges(id, "x");
        vm.stopPrank();
        // a non-validator gets "not validator" (role checked before claimer)
        vm.prank(outsider);
        _rev("not validator");
        ob.reject(id, "x");
    }

    function test_revert_revokedValidatorApprove() public {
        uint256 id = _submit();
        _confirm(id);
        _claim(id);
        vm.prank(admin);
        ob.revokeRole(VALIDATOR, validator);
        vm.startPrank(validator);
        _rev("not validator");
        ob.approve(id, _risk(), "check");
        _rev("not validator");
        ob.reject(id, "x");
        _rev("not validator");
        ob.requestChanges(id, "x");
        vm.stopPrank();
        vm.prank(admin);
        ob.releaseReview(id);
        assertEq(uint8(_state(id)), uint8(AssetOnboarding.AppState.Submitted));
    }

    function test_revert_validatorRenouncedThenApplied() public {
        uint256 id = _submit();
        _confirm(id);
        _claim(id);
        vm.startPrank(validator);
        ob.renounceRole(VALIDATOR, validator);
        ob.applyAsIssuer("Desk Spinoff Ltd", PROFILE);
        _rev("not validator");
        ob.approve(id, _risk(), "check");
        vm.stopPrank();
        // and it can no longer be granted VALIDATOR while an issuer (I7)
        vm.prank(admin);
        _rev("issuer cannot be validator");
        ob.grantRole(VALIDATOR, validator);
    }

    function test_revert_validatorNoteChecks() public {
        uint256 id = _toInReview();
        vm.startPrank(validator);
        _rev("bad note");
        ob.requestChanges(id, "");
        _rev("bad note");
        ob.reject(id, string(new bytes(281)));
        vm.stopPrank();
    }

    function test_reject_releasesLocks_keepsHistory() public {
        uint256 id = _toInReview();
        bytes32 rk = ob.refKeyOf(debtor, REF);
        vm.expectEmit(address(ob));
        emit AssetOnboarding.ApplicationRejected(id, validator, "Debtor signature missing");
        vm.prank(validator);
        ob.reject(id, "Debtor signature missing");
        AssetOnboarding.Application memory a = _app(id);
        assertEq(uint8(a.state), uint8(AssetOnboarding.AppState.Rejected));
        assertEq(a.decidedAt, block.timestamp);
        assertEq(ob.docHashOwner(DOC), 0);
        assertEq(ob.refKeyOwner(rk), 0);
        assertEq(ob.lastAppByDoc(DOC), id);
        assertEq(ob.lastAppByRefKey(rk), id);
        assertEq(_exposure(issuer), 0);
    }

    // ================================================================== withdraw / cancel / expire

    function _openInEachState() internal returns (uint256[4] memory ids) {
        _activeIssuer(issuer);
        vm.startPrank(issuer);
        for (uint256 i; i < 4; ++i) ids[i] = ob.submitApplication(_pn(i, 10_000e6));
        vm.stopPrank();
        _claim(ids[1]); // InReview
        _claim(ids[2]);
        vm.prank(validator);
        ob.requestChanges(ids[2], "x"); // ChangesRequested
        _confirm(ids[3]);
        _claim(ids[3]);
        _approveApp(ids[3]); // Approved
    }

    function test_withdraw_fromEachOpenState() public {
        uint256[4] memory ids = _openInEachState();
        for (uint256 i; i < 3; ++i) {
            AssetOnboarding.Application memory before = _app(ids[i]);
            vm.expectEmit(address(ob));
            emit AssetOnboarding.ApplicationWithdrawn(ids[i], issuer);
            vm.prank(issuer);
            ob.withdraw(ids[i]);
            AssetOnboarding.Application memory a = _app(ids[i]);
            assertEq(uint8(a.state), uint8(AssetOnboarding.AppState.Withdrawn));
            assertEq(a.validator, address(0));
            assertEq(a.decidedAt, block.timestamp);
            assertEq(ob.docHashOwner(before.documentHash), 0);
            assertEq(ob.refKeyOwner(before.refKey), 0);
        }
        assertEq(_exposure(issuer), 10_000e6, "only the Approved one left");
        vm.prank(issuer);
        _rev("cannot withdraw");
        ob.withdraw(ids[3]);
        vm.prank(outsider);
        _rev("not issuer");
        ob.withdraw(ids[3]);
    }

    function test_cancel_fromEachOpenState_releases() public {
        uint256[4] memory ids = _openInEachState();
        for (uint256 i; i < 4; ++i) {
            AssetOnboarding.Application memory before = _app(ids[i]);
            vm.expectEmit(address(ob));
            emit AssetOnboarding.ApplicationCancelled(ids[i], admin, "Debtor entered administration");
            vm.prank(admin);
            ob.cancel(ids[i], "Debtor entered administration");
            AssetOnboarding.Application memory a = _app(ids[i]);
            assertEq(uint8(a.state), uint8(AssetOnboarding.AppState.Cancelled));
            assertEq(a.validator, i == 3 ? validator : address(0), "claim cleared unless Approved");
            assertEq(ob.docHashOwner(before.documentHash), 0);
            assertEq(ob.refKeyOwner(before.refKey), 0);
        }
        assertEq(_exposure(issuer), 0);
        vm.prank(issuer);
        _rev("not approved");
        ob.tokenize(ids[3]);
    }

    function test_revert_cancel() public {
        (uint256 id,) = _toTokenized();
        vm.prank(admin);
        _rev("cannot cancel");
        ob.cancel(id, "x");
        uint256 id2 = _submitAs(issuer, _pn(1, 1e6));
        vm.prank(admin);
        _rev("bad note");
        ob.cancel(id2, "");
        _expectUnauthorized(outsider, ADMIN_R);
        vm.prank(outsider);
        ob.cancel(id2, "x");
    }

    function test_revert_cancel_tokenized() public {
        (uint256 id,) = _toTokenized();
        vm.prank(admin);
        _rev("cannot cancel");
        ob.cancel(id, "Too late");
    }

    function test_expire_fromEachPreTokenizedState() public {
        uint256[4] memory ids = _openInEachState();
        _toDue(ids[0]);
        for (uint256 i; i < 4; ++i) {
            vm.expectEmit(address(ob));
            emit AssetOnboarding.ApplicationExpired(ids[i], outsider);
            vm.prank(outsider);
            ob.expire(ids[i]);
            AssetOnboarding.Application memory a = _app(ids[i]);
            assertEq(uint8(a.state), uint8(AssetOnboarding.AppState.Expired));
            assertEq(a.validator, i == 3 ? validator : address(0));
            assertEq(ob.docHashOwner(a.documentHash), 0);
        }
        assertEq(_exposure(issuer), 0);
    }

    function test_revert_expire_beforeDue() public {
        uint256 id = _submit();
        vm.warp(uint256(_app(id).dueDate) - 1);
        _rev("not expired");
        ob.expire(id);
    }

    function test_revert_expire_notOpen() public {
        (uint256 id,) = _toTokenized();
        _toDue(id);
        _rev("cannot expire");
        ob.expire(id);
    }

    // ================================================================== history / re-shopping

    function test_history_priorDocApp_priorRefApp() public {
        uint256 id1 = _toInReview();
        vm.prank(validator);
        ob.reject(id1, "Debtor signature missing");
        _activeIssuer(issuer2);
        vm.prank(issuer2);
        uint256 id2 = ob.submitApplication(_p());
        AssetOnboarding.Application memory a = _app(id2);
        assertEq(a.priorDocApp, id1);
        assertEq(a.priorRefApp, id1);
        assertEq(ob.lastAppByDoc(DOC), id2);
        assertEq(ob.lastAppByRefKey(ob.refKeyOf(debtor, REF)), id2);
    }

    function test_reshopping_withdrawBeforeReject() public {
        uint256 id1 = _toInReview();
        vm.prank(issuer);
        ob.withdraw(id1);
        vm.prank(issuer);
        uint256 id2 = ob.submitApplication(_p());
        assertEq(_app(id2).priorDocApp, id1);
        assertEq(_app(id2).priorRefApp, id1);
    }

    function test_squat_recovery() public {
        // outsider issuer squats the victim's document
        _activeIssuer(issuer2);
        vm.prank(issuer2);
        uint256 squat = ob.submitApplication(_p());
        _activeIssuer(issuer);
        vm.prank(issuer);
        _rev("document in use");
        ob.submitApplication(_p());
        vm.prank(admin);
        ob.cancel(squat, "Document belongs to another issuer");
        vm.prank(issuer);
        uint256 id = ob.submitApplication(_p());
        assertEq(_app(id).priorDocApp, squat);

        // second squat cleared by a validator reject
        AssetOnboarding.SubmitParams memory p2 = _p(debtor, REF2, FACE, DOC2);
        vm.prank(issuer2);
        uint256 squat2 = ob.submitApplication(p2);
        _claim(squat2);
        vm.prank(validator);
        ob.reject(squat2, "Not the originator");
        vm.prank(issuer);
        ob.submitApplication(p2);
    }

    // ================================================================== tokenize

    function test_tokenize_byIssuer() public {
        uint256 id = _toApproved();
        vm.prank(issuer);
        address t = ob.tokenize(id);
        assertEq(uint8(_state(id)), uint8(AssetOnboarding.AppState.Tokenized));
        assertEq(_app(id).token, t);
    }

    function test_tokenize_byAdmin() public {
        uint256 id = _toApproved();
        vm.prank(admin);
        address t = ob.tokenize(id);
        assertEq(RWAAssetToken(t).balanceOf(issuer), FACE * 1e12);
    }

    function test_tokenize_effects() public {
        uint256 id = _toApproved();
        uint64 due = _app(id).dueDate;
        vm.warp(block.timestamp + 1 hours);
        address expected = vm.computeCreateAddress(address(factory), vm.getNonce(address(factory)));
        vm.expectEmit(address(ob));
        emit AssetOnboarding.ApplicationTokenized(id, expected, issuer, FACE * 1e12, "WO-1");
        vm.prank(issuer);
        RWAAssetToken t = RWAAssetToken(ob.tokenize(id));
        assertEq(address(t), expected);
        assertEq(t.symbol(), "WO-1");
        assertEq(t.name(), "Work Order SC-2026-0142");
        assertEq(t.totalSupply(), FACE * 1e12);
        assertEq(t.maxSupply(), FACE * 1e12);
        assertEq(t.faceValuePerToken(), 1e6);
        assertEq(t.maturity(), due);
        assertEq(t.documentHash(), DOC);
        assertEq(address(t.usdc()), address(usdc));
        assertEq(t.balanceOf(issuer), FACE * 1e12);
        assertEq(factory.tokenByDocHash(DOC), address(t));
        assertEq(ob.applicationIdByToken(address(t)), id);
        AssetOnboarding.Application memory a = _app(id);
        assertEq(a.tokenizedAt, block.timestamp);

        (
            RiskEngine.Kind kind, bool listed, uint16 ltv, uint16 thr, uint16 bonus, uint16 rate, uint16 pd, uint16 lgd,
            uint32 age
        ) = risk.config(address(t));
        assertEq(uint8(kind), uint8(RiskEngine.Kind.CashFlow));
        assertTrue(listed);
        assertEq(ltv, 7000);
        assertEq(thr, 8000);
        assertEq(bonus, 500);
        assertEq(rate, 1200);
        assertEq(pd, 300);
        assertEq(lgd, 6000);
        assertEq(age, 0);
        assertGt(risk.fairValue(address(t)), 0);

        // roles
        assertTrue(t.hasRole(OPERATOR, deployer), "servicer OPERATOR");
        assertTrue(t.hasRole(ADMIN_R, deployer), "tokenAdmin DEFAULT_ADMIN");
        assertTrue(t.hasRole(OPERATOR, address(ob)), "onboarding keeps OPERATOR");
        assertFalse(t.hasRole(ADMIN_R, address(ob)));
        assertFalse(t.hasRole(ISSUER_R, address(ob)));
        assertFalse(t.hasRole(ISSUER_R, deployer));
        assertFalse(t.hasRole(ISSUER_R, issuer));
        // nobody can mint
        _expectUnauthorized(deployer, ISSUER_R);
        vm.prank(deployer);
        t.mintAsset(deployer, 1);
        _expectUnauthorized(address(ob), ISSUER_R);
        vm.prank(address(ob));
        t.mintAsset(issuer, 1);
    }

    function test_revert_tokenize_checks() public {
        uint256 id = _submit();
        vm.prank(issuer);
        _rev("not approved");
        ob.tokenize(id);
        _confirm(id);
        _claim(id);
        _approveApp(id);
        vm.prank(outsider);
        _rev("not issuer or admin");
        ob.tokenize(id);
        vm.prank(validator);
        _rev("not issuer or admin");
        ob.tokenize(id);
    }

    function test_revert_suspendedIssuerTokenize() public {
        uint256 id = _toApproved();
        vm.prank(admin);
        ob.suspendIssuer(issuer, "Hold");
        vm.prank(issuer);
        _rev("issuer not active");
        ob.tokenize(id);
        vm.prank(admin);
        _rev("issuer not active");
        ob.tokenize(id);
    }

    function test_revert_tokenize_issuerKycExpired() public {
        uint256 id = _toApproved();
        vm.prank(deployer);
        registry.setKYC(issuer, false, 0, bytes32(0));
        vm.prank(admin);
        _rev("issuer not verified");
        ob.tokenize(id);
    }

    function test_revert_tokenize_afterDueDate() public {
        uint256 id = _toApproved();
        _toDue(id);
        vm.prank(issuer);
        _rev("due date passed");
        ob.tokenize(id);
    }

    function test_revert_tokenize_documentAlreadyTokenized() public {
        uint256 id = _toApproved();
        // the factory admin tokenizes the same document out of band
        vm.prank(deployer);
        factory.createAsset("Out of band", "OOB", address(usdc), address(registry), deployer, 1e18, 1e6, 0, DOC);
        vm.prank(issuer);
        _rev("document already tokenized");
        ob.tokenize(id);
    }

    function test_setTokenAdmin_appliesToFutureTokens() public {
        (, RWAAssetToken t1) = _toTokenized();
        vm.prank(admin);
        ob.setTokenAdmin(outsider);
        uint256 id2 = _toApprovedWith(_pn(2, 1_000e6));
        vm.prank(issuer);
        RWAAssetToken t2 = RWAAssetToken(ob.tokenize(id2));
        assertTrue(t1.hasRole(ADMIN_R, deployer));
        assertFalse(t1.hasRole(ADMIN_R, outsider));
        assertTrue(t2.hasRole(ADMIN_R, outsider));
        assertFalse(t2.hasRole(ADMIN_R, deployer));
    }

    function test_setServicer_appliesToFutureTokens() public {
        (, RWAAssetToken t1) = _toTokenized();
        vm.prank(admin);
        ob.setServicer(outsider);
        uint256 id2 = _toApprovedWith(_pn(2, 1_000e6));
        vm.prank(issuer);
        RWAAssetToken t2 = RWAAssetToken(ob.tokenize(id2));
        assertTrue(t1.hasRole(OPERATOR, deployer));
        assertFalse(t1.hasRole(OPERATOR, outsider));
        assertTrue(t2.hasRole(OPERATOR, outsider));
        assertFalse(t2.hasRole(OPERATOR, deployer));
        assertTrue(t2.hasRole(OPERATOR, address(ob)));
    }

    // ================================================================== payOrder / settlement

    function test_payOrder_settles() public {
        (uint256 id, RWAAssetToken t) = _toTokenized();
        _toDue(id);
        uint256 before = usdc.balanceOf(debtor);
        vm.expectEmit(address(ob));
        emit AssetOnboarding.OrderPaid(id, debtor, address(t), FACE, false);
        vm.prank(debtor);
        ob.payOrder(id);
        AssetOnboarding.Application memory a = _app(id);
        assertEq(uint8(a.state), uint8(AssetOnboarding.AppState.Repaid));
        assertEq(a.repaidAt, block.timestamp);
        assertEq(uint8(t.status()), uint8(RWAAssetToken.Status.Settled));
        assertEq(t.settlementPool(), FACE);
        assertEq(before - usdc.balanceOf(debtor), FACE);
        assertEq(usdc.balanceOf(address(ob)), 0);
        assertEq(risk.fairValue(address(t)), 1e6);
        // holders redeem at par
        uint256 ib = usdc.balanceOf(issuer);
        vm.prank(issuer);
        t.redeem(FACE * 1e12);
        assertEq(usdc.balanceOf(issuer) - ib, FACE);
        // locks stay on Repaid
        assertEq(ob.docHashOwner(DOC), id);
    }

    function test_payOrder_exposureReleased() public {
        (uint256 id,) = _toTokenized();
        assertEq(_exposure(issuer), FACE);
        _toDue(id);
        vm.prank(debtor);
        ob.payOrder(id);
        assertEq(_exposure(issuer), 0);
    }

    function test_payOrder_inGrace_cures_and_settles() public {
        (uint256 id, RWAAssetToken t) = _toTokenized();
        _toDue(id);
        vm.prank(deployer);
        t.enterGrace();
        vm.expectEmit(address(ob));
        emit AssetOnboarding.OrderPaid(id, debtor, address(t), FACE, true);
        vm.prank(debtor);
        ob.payOrder(id);
        assertEq(uint8(t.status()), uint8(RWAAssetToken.Status.Settled));
    }

    function test_payOrder_afterGraceEnd_beforeDefault() public {
        (uint256 id, RWAAssetToken t) = _toTokenized();
        _toDue(id);
        vm.prank(deployer);
        t.enterGrace();
        vm.warp(uint256(t.graceEndsAt()) + 1 hours);
        vm.prank(debtor);
        ob.payOrder(id);
        assertEq(uint8(t.status()), uint8(RWAAssetToken.Status.Settled));
        assertEq(uint8(_state(id)), uint8(AssetOnboarding.AppState.Repaid));
    }

    function test_onboardingHoldsNoUsdc() public {
        (uint256 id,) = _toTokenized();
        assertEq(usdc.balanceOf(address(ob)), 0);
        _toDue(id);
        vm.prank(debtor);
        ob.payOrder(id);
        assertEq(usdc.balanceOf(address(ob)), 0);
    }

    function test_revert_payBeforeDue() public {
        (uint256 id,) = _toTokenized();
        vm.warp(uint256(_app(id).dueDate) - 1);
        vm.prank(debtor);
        _rev("not due yet");
        ob.payOrder(id);
    }

    function test_revert_payAfterDefault() public {
        (uint256 id, RWAAssetToken t) = _toTokenized();
        _toDue(id);
        _default(t);
        vm.prank(debtor);
        _rev("asset defaulted");
        ob.payOrder(id);
    }

    function test_revert_payTwice() public {
        (uint256 id,) = _toTokenized();
        _toDue(id);
        vm.prank(debtor);
        ob.payOrder(id);
        vm.prank(debtor);
        _rev("not payable");
        ob.payOrder(id);
    }

    function test_revert_payNotTokenized() public {
        uint256 id = _toApproved();
        _toDue(id);
        vm.prank(debtor);
        _rev("not payable");
        ob.payOrder(id);
    }

    function test_revert_payInsufficientAllowance() public {
        (uint256 id,) = _toTokenized();
        _toDue(id);
        vm.prank(debtor);
        usdc.approve(address(ob), FACE - 1);
        vm.expectRevert(
            abi.encodeWithSelector(IERC20Errors.ERC20InsufficientAllowance.selector, address(ob), FACE - 1, FACE)
        );
        vm.prank(debtor);
        ob.payOrder(id);
    }

    function test_revert_payInsufficientBalance() public {
        (uint256 id,) = _toTokenized();
        _toDue(id);
        uint256 bal = usdc.balanceOf(debtor);
        vm.prank(debtor);
        usdc.transfer(outsider, bal - (FACE - 1));
        vm.expectRevert(
            abi.encodeWithSelector(IERC20Errors.ERC20InsufficientBalance.selector, debtor, FACE - 1, FACE)
        );
        vm.prank(debtor);
        ob.payOrder(id);
    }

    function test_revert_payOrder_onboardingNotOperator() public {
        (uint256 id, RWAAssetToken t) = _toTokenized();
        _toDue(id);
        vm.prank(deployer); // token admin
        t.revokeRole(OPERATOR, address(ob));
        vm.prank(debtor);
        _rev("onboarding not operator");
        ob.payOrder(id);
        vm.prank(deployer);
        t.grantRole(OPERATOR, address(ob));
        vm.prank(debtor);
        ob.payOrder(id);
    }

    function test_revert_payOrder_externallySettled() public {
        (uint256 id, RWAAssetToken t) = _toTokenized();
        _toDue(id);
        _settleOutOfBand(t, FACE);
        vm.prank(debtor);
        _rev("already settled");
        ob.payOrder(id);
        vm.prank(outsider);
        ob.reconcileSettled(id);
        assertEq(uint8(_state(id)), uint8(AssetOnboarding.AppState.Repaid));
    }

    function test_reconcileSettled_afterOutOfBandSettlement() public {
        (uint256 id, RWAAssetToken t) = _toTokenized();
        _toDue(id);
        _settleOutOfBand(t, FACE);
        vm.expectEmit(address(ob));
        emit AssetOnboarding.OrderSettledExternally(id, address(t), outsider);
        vm.prank(outsider);
        ob.reconcileSettled(id);
        AssetOnboarding.Application memory a = _app(id);
        assertEq(uint8(a.state), uint8(AssetOnboarding.AppState.Repaid));
        assertEq(a.repaidAt, block.timestamp);
        assertEq(_exposure(issuer), 0);
        assertEq(usdc.balanceOf(address(ob)), 0);
    }

    function test_revert_reconcile() public {
        uint256 id = _toApproved();
        _rev("not tokenized");
        ob.reconcileSettled(id);
        vm.prank(issuer);
        ob.tokenize(id);
        _rev("not settled");
        ob.reconcileSettled(id);
    }

    function test_writeOff_afterDefault_movesExposureToWrittenOff() public {
        (uint256 id, RWAAssetToken t) = _toTokenized();
        _toDue(id);
        _default(t);
        vm.expectEmit(address(ob));
        emit AssetOnboarding.ApplicationWrittenOff(id, admin, FACE, "Debtor insolvent");
        vm.prank(admin);
        ob.writeOff(id, "Debtor insolvent");
        AssetOnboarding.Application memory a = _app(id);
        assertEq(uint8(a.state), uint8(AssetOnboarding.AppState.WrittenOff));
        assertEq(a.decidedAt, block.timestamp);
        AssetOnboarding.IssuerProfile memory p = ob.getIssuer(issuer);
        assertEq(p.exposure, 0);
        assertEq(p.writtenOff, FACE);
        assertEq(ob.docHashOwner(DOC), id, "locks stay");
        assertEq(uint8(t.status()), uint8(RWAAssetToken.Status.Defaulted));
        assertEq(risk.fairValue(address(t)), 0.4e6);
    }

    function test_revert_writeOff_notDefaulted() public {
        uint256 id = _toApproved();
        vm.prank(admin);
        _rev("not tokenized");
        ob.writeOff(id, "x");
        vm.prank(issuer);
        ob.tokenize(id);
        vm.prank(admin);
        _rev("not defaulted");
        ob.writeOff(id, "x");
    }

    function test_revert_writeOff_badNote_and_onlyAdmin() public {
        (uint256 id, RWAAssetToken t) = _toTokenized();
        _toDue(id);
        _default(t);
        vm.prank(admin);
        _rev("bad note");
        ob.writeOff(id, "");
        _expectUnauthorized(outsider, ADMIN_R);
        vm.prank(outsider);
        ob.writeOff(id, "x");
    }

    // ================================================================== unknown ids (C42)

    function test_revert_unknownApplication() public {
        _rev("unknown application");
        ob.getApplication(0);
        _rev("unknown application");
        ob.getApplication(1);
        _rev("unknown application");
        ob.termsHash(1);
        vm.prank(debtor);
        _rev("unknown application");
        ob.confirmOrder(7, bytes32(0));
        _rev("unknown application");
        ob.expire(7);
        _rev("unknown application");
        ob.reconcileSettled(7);
        vm.prank(validator);
        _rev("unknown application");
        ob.claimReview(7);
        vm.prank(validator);
        _rev("unknown application");
        ob.approve(7, _risk(), "x");
    }

    // ================================================================== pause (C09)

    function test_paused_blocks_and_allows() public {
        _activeIssuer(issuer);
        // A: Submitted; B: InReview; C: Approved; D/E/F: Tokenized; G: Submitted (for expire); H: ChangesRequested
        uint256 a = _submitAs(issuer, _pn(1, 10_000e6));
        uint256 b = _submitAs(issuer, _pn(2, 10_000e6));
        _confirm(b);
        _claim(b);
        uint256 c = _toApprovedWith(_pn(3, 10_000e6));
        uint256 d = _toApprovedWith(_pn(4, 10_000e6));
        uint256 e = _toApprovedWith(_pn(5, 10_000e6));
        uint256 f = _toApprovedWith(_pn(6, 10_000e6));
        vm.startPrank(issuer);
        RWAAssetToken td = RWAAssetToken(ob.tokenize(d));
        RWAAssetToken te = RWAAssetToken(ob.tokenize(e));
        RWAAssetToken tf = RWAAssetToken(ob.tokenize(f));
        vm.stopPrank();
        uint256 g = _submitAs(issuer, _pn(7, 10_000e6));
        uint256 h = _submitAs(issuer, _pn(8, 10_000e6));
        _claim(h);
        vm.prank(validator);
        ob.requestChanges(h, "x");

        vm.expectEmit(address(ob));
        emit Pausable.Paused(admin);
        vm.prank(admin);
        ob.pause();

        // blocked
        _expectPaused();
        vm.prank(issuer);
        ob.submitApplication(_pn(9, 1e6));
        _expectPaused();
        vm.prank(issuer);
        ob.resubmit(h, _pn(8, 10_000e6), "x");
        _expectPaused();
        vm.prank(outsider);
        ob.applyAsIssuer("Fictitious Co", PROFILE);
        bytes32 th = ob.termsHash(a);
        _expectPaused();
        vm.prank(debtor);
        ob.confirmOrder(a, th);
        _expectPaused();
        vm.prank(validator);
        ob.claimReview(a);
        vm.startPrank(validator);
        _expectPaused();
        ob.approve(b, _risk(), "check");
        _expectPaused();
        ob.reject(b, "x");
        _expectPaused();
        ob.requestChanges(b, "x");
        vm.stopPrank();
        _expectPaused();
        vm.prank(issuer);
        ob.tokenize(c);

        // allowed
        vm.prank(debtor);
        ob.disputeOrder(a, "Not ours");
        vm.prank(issuer);
        ob.withdraw(a);
        vm.prank(validator);
        ob.releaseReview(b);
        vm.prank(admin);
        ob.cancel(c, "Paused for audit");
        _toDue(d);
        vm.prank(debtor);
        ob.payOrder(d);
        assertEq(uint8(td.status()), uint8(RWAAssetToken.Status.Settled));
        _settleOutOfBand(te, 10_000e6);
        ob.reconcileSettled(e);
        _default(tf);
        vm.prank(admin);
        ob.writeOff(f, "Insolvent");
        ob.expire(g);
        assertEq(uint8(_state(g)), uint8(AssetOnboarding.AppState.Expired));

        vm.prank(admin);
        ob.unpause();
        vm.prank(issuer);
        ob.submitApplication(_pn(10, 1e6));
    }

    // ================================================================== reentrancy (C46)

    function test_reentrancy_payOrder() public {
        ReentrantUSDC evil = new ReentrantUSDC();
        vm.startPrank(deployer);
        AssetOnboarding ob2 =
            new AssetOnboarding(deployer, deployer, address(evil), address(registry), address(risk), address(factory));
        factory.grantRole(factory.DEFAULT_ADMIN_ROLE(), address(ob2));
        risk.grantRole(risk.RISK_ADMIN(), address(ob2));
        ob2.grantRole(VALIDATOR, validator);
        vm.stopPrank();

        vm.prank(issuer);
        ob2.applyAsIssuer("Harbor Metalworks Ltd", PROFILE);
        vm.prank(deployer);
        ob2.approveIssuer(issuer);
        vm.prank(issuer);
        uint256 id = ob2.submitApplication(_p());
        bytes32 th = ob2.termsHash(id);
        vm.prank(debtor);
        ob2.confirmOrder(id, th);
        vm.startPrank(validator);
        ob2.claimReview(id);
        ob2.approve(id, _risk(), "check");
        vm.stopPrank();
        vm.prank(issuer);
        ob2.tokenize(id);

        vm.warp(uint256(ob2.getApplication(id).dueDate));
        evil.mint(debtor, FACE);
        vm.prank(debtor);
        evil.approve(address(ob2), FACE);
        evil.arm(ob2, id);
        vm.expectRevert(ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        vm.prank(debtor);
        ob2.payOrder(id);
    }

    // ================================================================== C-RISK

    function _riskWith(uint256 field, uint16 v) internal pure returns (AssetOnboarding.RiskParams memory r) {
        r = _risk();
        if (field == 0) r.pdBps = v;
        else if (field == 1) r.lgdBps = v;
        else if (field == 2) r.discountRateBps = v;
        else if (field == 3) r.maxLtvBps = v;
        else if (field == 4) r.liqThresholdBps = v;
        else r.liqBonusBps = v;
    }

    function test_revert_riskParams_eachString() public {
        _rev("bad PD");
        ob.validateRiskParams(_riskWith(0, 0));
        _rev("bad PD");
        ob.validateRiskParams(_riskWith(0, 5001));
        _rev("bad LGD");
        ob.validateRiskParams(_riskWith(1, 999));
        _rev("bad LGD");
        ob.validateRiskParams(_riskWith(1, 10_001));
        _rev("bad rate");
        ob.validateRiskParams(_riskWith(2, 99));
        _rev("bad rate");
        ob.validateRiskParams(_riskWith(2, 5001));
        _rev("bad LTV");
        ob.validateRiskParams(_riskWith(3, 999));
        _rev("bad LTV");
        ob.validateRiskParams(_riskWith(3, 8001));
        _rev("bad threshold");
        ob.validateRiskParams(_riskWith(4, 7000)); // == maxLtv
        _rev("bad threshold");
        ob.validateRiskParams(_riskWith(4, 9001));
        _rev("bad bonus");
        ob.validateRiskParams(_riskWith(5, 99));
        _rev("bad bonus");
        ob.validateRiskParams(_riskWith(5, 1501));
        AssetOnboarding.RiskParams memory r = _risk();
        r.liqThresholdBps = 9000;
        r.liqBonusBps = 1500; // 9000 * 11500 >= 1e8
        _rev("bonus unpayable");
        ob.validateRiskParams(r);
        // boundaries accepted
        ob.validateRiskParams(
            AssetOnboarding.RiskParams({
                pdBps: 1, lgdBps: 1000, discountRateBps: 100, maxLtvBps: 1000, liqThresholdBps: 1001, liqBonusBps: 100
            })
        );
        ob.validateRiskParams(
            AssetOnboarding.RiskParams({
                pdBps: 5000, lgdBps: 10_000, discountRateBps: 5000, maxLtvBps: 8000, liqThresholdBps: 8600,
                liqBonusBps: 1500
            })
        );
    }

    function test_revert_approve_badRisk() public {
        uint256 id = _submit();
        _confirm(id);
        _claim(id);
        vm.prank(validator);
        _rev("bad LTV");
        ob.approve(id, _riskWith(3, 9000), "check");
    }

    // ================================================================== fuzz

    function testFuzz_submit(uint256 face, uint256 offset) public {
        _activeIssuer(issuer);
        face = bound(face, 0, 400_000e6);
        offset = bound(offset, 0, 400 days);
        AssetOnboarding.SubmitParams memory p = _p();
        p.faceAmount = face;
        p.dueDate = uint64(block.timestamp + offset);
        bool expectOk = face > 0 && face <= ob.exposureLimitOf(issuer) - _exposure(issuer) && offset >= ob.minTenor()
            && offset <= ob.maxTenor();
        vm.prank(issuer);
        (bool ok,) = address(ob).call(abi.encodeCall(AssetOnboarding.submitApplication, (p)));
        assertEq(ok, expectOk);
        if (ok) assertEq(_exposure(issuer), face);
    }

    function testFuzz_validateRiskParams_passesRiskEngine(uint16 pd, uint16 lgd, uint16 rate, uint16 ltv, uint16 thr, uint16 bonus)
        public
    {
        AssetOnboarding.RiskParams memory r = AssetOnboarding.RiskParams(pd, lgd, rate, ltv, thr, bonus);
        (bool ok,) = address(ob).call(abi.encodeCall(AssetOnboarding.validateRiskParams, (r)));
        if (!ok) return; // rejected by the stricter policy; nothing to check against the engine
        RiskEngine.Config memory c = RiskEngine.Config(RiskEngine.Kind.CashFlow, true, ltv, thr, bonus, rate, pd, lgd, 0);
        vm.prank(deployer);
        risk.setConfig(address(0xBEEF), c);
    }

    function testFuzz_validateRiskParams_inPolicy(uint16 pd, uint16 lgd, uint16 rate, uint16 ltv, uint16 thr, uint16 bonus)
        public
    {
        pd = uint16(bound(pd, 1, 5000));
        lgd = uint16(bound(lgd, 1000, 10_000));
        rate = uint16(bound(rate, 100, 5000));
        ltv = uint16(bound(ltv, 1000, 8000));
        thr = uint16(bound(thr, ltv + 1, 9000));
        bonus = uint16(bound(bonus, 100, 1500));
        vm.assume(uint256(thr) * (10_000 + bonus) < 1e8);
        AssetOnboarding.RiskParams memory r = AssetOnboarding.RiskParams(pd, lgd, rate, ltv, thr, bonus);
        ob.validateRiskParams(r);
        vm.prank(deployer);
        risk.setConfig(address(0xBEEF), RiskEngine.Config(RiskEngine.Kind.CashFlow, true, ltv, thr, bonus, rate, pd, lgd, 0));
    }

    /// @dev Fixed vector for the web termsHash parity test (spec 8.3): prints the inputs and the hash.
    function test_termsHash_vector() public {
        uint256 id = _submit();
        AssetOnboarding.Application memory a = _app(id);
        bytes32 h = keccak256(
            abi.encode(
                uint256(31337), address(ob), id, uint32(1), a.issuer, a.debtor, a.faceAmount, a.dueDate, a.documentHash,
                a.refKey
            )
        );
        vm.chainId(31337);
        assertEq(ob.termsHash(id), h);
        emit log_named_address("onboarding", address(ob));
        emit log_named_address("issuer", a.issuer);
        emit log_named_address("debtor", a.debtor);
        emit log_named_uint("faceAmount", a.faceAmount);
        emit log_named_uint("dueDate", a.dueDate);
        emit log_named_bytes32("documentHash", a.documentHash);
        emit log_named_bytes32("refKey", a.refKey);
        emit log_named_bytes32("termsHash", h);
    }
}
