// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {BaseTest} from "./BaseTest.sol";
import {AssetOnboarding} from "../src/AssetOnboarding.sol";
import {AssetOnboardingLens} from "../src/AssetOnboardingLens.sol";
import {RWAAssetToken} from "../src/RWAAssetToken.sol";

/// @notice Fixture for the asset-onboarding suites: the full stack from BaseTest plus AssetOnboarding
/// deployed and wired exactly as Deploy.s.sol step 11 does (factory DEFAULT_ADMIN, RiskEngine RISK_ADMIN,
/// VALIDATOR_ROLE to `validator`). `deployer` is the platform admin, servicer and token admin.
/// All company names are fictitious.
abstract contract OnboardingBase is BaseTest {
    AssetOnboarding internal ob;
    AssetOnboardingLens internal lens;

    address internal admin; // = deployer
    address internal issuer = makeAddr("issuer"); // Harbor Metalworks Ltd
    address internal debtor = makeAddr("debtor"); // Summit Construction Co
    address internal validator = makeAddr("validator"); // Platform validation desk (admin team)
    address internal outsider = makeAddr("outsider");
    address internal issuer2 = makeAddr("issuer2"); // Northwind Fabrication Ltd

    bytes32 internal constant PROFILE = keccak256("profile.pdf");
    bytes32 internal constant DOC = keccak256("work-order-0142.pdf");
    bytes32 internal constant DOC2 = keccak256("work-order-0143.pdf");
    string internal constant REF = "SC-2026-0142";
    string internal constant REF2 = "SC-2026-0143";
    uint256 internal constant FACE = 50_000e6;
    uint64 internal constant TENOR = 7 days;

    bytes32 internal constant OPERATOR = keccak256("OPERATOR_ROLE");
    bytes32 internal constant ISSUER_R = keccak256("ISSUER_ROLE");
    bytes32 internal constant ADMIN_R = 0x00;
    bytes32 internal VALIDATOR;

    function setUp() public virtual override {
        super.setUp();
        admin = deployer;
        vm.startPrank(deployer);
        ob = new AssetOnboarding(deployer, deployer, address(usdc), address(registry), address(risk), address(factory));
        lens = new AssetOnboardingLens(address(ob));
        factory.grantRole(factory.DEFAULT_ADMIN_ROLE(), address(ob));
        risk.grantRole(risk.RISK_ADMIN(), address(ob));
        VALIDATOR = ob.VALIDATOR_ROLE();
        ob.grantRole(VALIDATOR, validator);
        vm.stopPrank();

        _kyc(issuer);
        _kyc(debtor);
        _kyc(validator);
        _kyc(outsider);
        _kyc(issuer2);
        _fund(debtor, 1_000_000e6);
        vm.prank(debtor);
        usdc.approve(address(ob), type(uint256).max);
    }

    // ------------------------------------------------------------------ builders

    function _risk() internal pure returns (AssetOnboarding.RiskParams memory) {
        return AssetOnboarding.RiskParams({
            pdBps: 300, lgdBps: 6000, discountRateBps: 1200, maxLtvBps: 7000, liqThresholdBps: 8000, liqBonusBps: 500
        });
    }

    function _p() internal view returns (AssetOnboarding.SubmitParams memory) {
        return _p(debtor, REF, FACE, DOC);
    }

    function _p(address d, string memory ref, uint256 face, bytes32 doc)
        internal
        view
        returns (AssetOnboarding.SubmitParams memory)
    {
        return AssetOnboarding.SubmitParams({
            debtor: d,
            debtorName: "Summit Construction Co",
            workOrderRef: ref,
            faceAmount: face,
            dueDate: uint64(block.timestamp) + TENOR,
            documentHash: doc
        });
    }

    // ------------------------------------------------------------------ journey steps

    function _activeIssuer(address who) internal {
        vm.prank(who);
        ob.applyAsIssuer("Harbor Metalworks Ltd", PROFILE);
        vm.prank(admin);
        ob.approveIssuer(who);
    }

    function _submit() internal returns (uint256 id) {
        return _submitAs(issuer, _p());
    }

    function _submitAs(address who, AssetOnboarding.SubmitParams memory p) internal returns (uint256 id) {
        if (!ob.isActiveIssuer(who)) _activeIssuer(who);
        vm.prank(who);
        id = ob.submitApplication(p);
    }

    function _confirm(uint256 id) internal {
        AssetOnboarding.Application memory a = ob.getApplication(id);
        bytes32 th = ob.termsHash(id);
        vm.prank(a.debtor);
        ob.confirmOrder(id, th);
    }

    function _claim(uint256 id) internal {
        vm.prank(validator);
        ob.claimReview(id);
    }

    function _approveApp(uint256 id) internal {
        vm.prank(validator);
        ob.approve(id, _risk(), "Called Summit AP desk; PO confirmed");
    }

    /// @dev Submitted -> debtor confirmed -> claimed -> Approved.
    function _toApproved() internal returns (uint256 id) {
        id = _submit();
        _confirm(id);
        _claim(id);
        _approveApp(id);
    }

    function _toApprovedWith(AssetOnboarding.SubmitParams memory p) internal returns (uint256 id) {
        id = _submitAs(issuer, p);
        _confirm(id);
        _claim(id);
        _approveApp(id);
    }

    function _toTokenized() internal returns (uint256 id, RWAAssetToken t) {
        id = _toApproved();
        vm.prank(issuer);
        t = RWAAssetToken(ob.tokenize(id));
    }

    function _app(uint256 id) internal view returns (AssetOnboarding.Application memory) {
        return ob.getApplication(id);
    }

    function _state(uint256 id) internal view returns (AssetOnboarding.AppState) {
        return ob.getApplication(id).state;
    }

    function _exposure(address who) internal view returns (uint256) {
        return ob.getIssuer(who).exposure;
    }

    function _toDue(uint256 id) internal {
        vm.warp(uint256(ob.getApplication(id).dueDate));
    }
}
