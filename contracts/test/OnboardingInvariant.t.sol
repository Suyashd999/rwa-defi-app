// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {OnboardingBase} from "./OnboardingBase.sol";
import {AssetOnboarding} from "../src/AssetOnboarding.sol";
import {RWAAssetToken} from "../src/RWAAssetToken.sol";
import {MockUSDC} from "../src/MockUSDC.sol";

/// @dev Randomised driver for AssetOnboarding (spec 8.2). Every call is a low-level call as a chosen persona,
/// so reverts never abort a run; each successful call's state change is checked against the 2.2 diagram.
contract OnboardingHandler is Test {
    AssetOnboarding public ob;
    MockUSDC public usdc;
    address public admin;

    address[] public issuers;
    address[] public debtors;
    address[] public validators; // ever granted VALIDATOR_ROLE
    address[] public everyone; // every persona (for I7)
    bytes32[] public docs;
    string[] public refs;

    // ghost state
    bool public badEdge; // I5
    bool public revokedValidatorActed; // I6
    string public lastBadEdge;
    mapping(bytes32 => uint256) public calls; // successful calls per action (coverage)

    bytes32 internal constant OPERATOR = keccak256("OPERATOR_ROLE");

    constructor(
        AssetOnboarding ob_,
        MockUSDC usdc_,
        address admin_,
        address[] memory issuers_,
        address[] memory debtors_,
        address[] memory validators_,
        address[] memory everyone_
    ) {
        ob = ob_;
        usdc = usdc_;
        admin = admin_;
        issuers = issuers_;
        debtors = debtors_;
        validators = validators_;
        everyone = everyone_;
        for (uint256 i; i < 16; ++i) docs.push(keccak256(abi.encode("inv-doc", i)));
        refs.push("WO-1");
        refs.push("WO-2");
        refs.push("WO-3");
        refs.push("WO-4");
        refs.push("WO-5");
    }

    function everyoneCount() external view returns (uint256) {
        return everyone.length;
    }

    function docCount() external view returns (uint256) {
        return docs.length;
    }

    function refCount() external view returns (uint256) {
        return refs.length;
    }

    function debtorCount() external view returns (uint256) {
        return debtors.length;
    }

    // ------------------------------------------------------------------ helpers

    function _id(uint256 seed) internal view returns (uint256) {
        uint256 n = ob.applicationCount();
        return n == 0 ? 0 : 1 + (seed % n);
    }

    function _st(uint256 id) internal view returns (AssetOnboarding.AppState) {
        return id == 0 ? AssetOnboarding.AppState.None : ob.getApplication(id).state;
    }

    function _call(address who, bytes memory data) internal returns (bool ok) {
        vm.prank(who);
        (ok,) = address(ob).call(data);
    }

    function _validEdge(AssetOnboarding.AppState f, AssetOnboarding.AppState t) internal pure returns (bool) {
        AssetOnboarding.AppState S = AssetOnboarding.AppState.Submitted;
        AssetOnboarding.AppState R = AssetOnboarding.AppState.InReview;
        AssetOnboarding.AppState C = AssetOnboarding.AppState.ChangesRequested;
        AssetOnboarding.AppState A = AssetOnboarding.AppState.Approved;
        AssetOnboarding.AppState W = AssetOnboarding.AppState.Withdrawn;
        AssetOnboarding.AppState X = AssetOnboarding.AppState.Cancelled;
        AssetOnboarding.AppState E = AssetOnboarding.AppState.Expired;
        if (f == AssetOnboarding.AppState.None) return t == S;
        if (f == S) return t == R || t == W || t == X || t == E;
        if (f == R) return t == S || t == C || t == A || t == AssetOnboarding.AppState.Rejected || t == W || t == X || t == E;
        if (f == C) return t == S || t == W || t == X || t == E;
        if (f == A) return t == X || t == E || t == AssetOnboarding.AppState.Tokenized;
        if (f == AssetOnboarding.AppState.Tokenized) {
            return t == AssetOnboarding.AppState.Repaid || t == AssetOnboarding.AppState.WrittenOff;
        }
        return false; // terminal states have no exits
    }

    /// @dev Runs `data` as `who` on application `id` and records the edge taken (I5) and I6.
    function _act(bytes32 tag, uint256 id, address who, bytes memory data) internal {
        AssetOnboarding.AppState before = _st(id);
        bool claimerLostRole;
        if (before == AssetOnboarding.AppState.InReview) {
            address v = ob.getApplication(id).validator;
            claimerLostRole = !ob.hasRole(ob.VALIDATOR_ROLE(), v);
        }
        if (!_call(who, data)) return;
        calls[tag]++;
        AssetOnboarding.AppState after_ = _st(id);
        if (after_ != before && !_validEdge(before, after_)) {
            badEdge = true;
            lastBadEdge = string.concat(vm.toString(uint8(before)), "->", vm.toString(uint8(after_)));
        }
        if (
            claimerLostRole
                && (
                    after_ == AssetOnboarding.AppState.Approved || after_ == AssetOnboarding.AppState.Rejected
                        || after_ == AssetOnboarding.AppState.ChangesRequested
                )
        ) revokedValidatorActed = true;
    }

    function _params(uint256 dSeed, uint256 rSeed, uint256 docSeed, uint256 face, uint256 tenor)
        internal
        view
        returns (AssetOnboarding.SubmitParams memory)
    {
        return AssetOnboarding.SubmitParams({
            debtor: debtors[dSeed % debtors.length],
            debtorName: "Summit Construction Co",
            workOrderRef: refs[rSeed % refs.length],
            faceAmount: bound(face, 1e6, 120_000e6),
            dueDate: uint64(block.timestamp + bound(tenor, 1 days, 20 days)),
            documentHash: docs[docSeed % docs.length]
        });
    }

    // ------------------------------------------------------------------ issuer

    function submit(uint256 iSeed, uint256 dSeed, uint256 rSeed, uint256 docSeed, uint256 face, uint256 tenor) external {
        address who = issuers[iSeed % issuers.length];
        AssetOnboarding.SubmitParams memory p = _params(dSeed, rSeed, docSeed, face, tenor);
        uint256 next = ob.applicationCount() + 1;
        vm.prank(who);
        (bool ok,) = address(ob).call(abi.encodeCall(AssetOnboarding.submitApplication, (p)));
        if (!ok) return;
        calls["submit"]++;
        if (_st(next) != AssetOnboarding.AppState.Submitted) badEdge = true;
    }

    function resubmit(uint256 idSeed, uint256 dSeed, uint256 rSeed, uint256 docSeed, uint256 face, uint256 tenor)
        external
    {
        uint256 id = _id(idSeed);
        if (id == 0) return;
        AssetOnboarding.SubmitParams memory p = _params(dSeed, rSeed, docSeed, face, tenor);
        _act("resubmit", id, ob.getApplication(id).issuer, abi.encodeCall(AssetOnboarding.resubmit, (id, p, "fix")));
    }

    function withdraw(uint256 idSeed, uint256 gateSeed) external {
        if (gateSeed % 3 != 0) return; // destructive: keep runs progressing most of the time
        uint256 id = _id(idSeed);
        if (id == 0) return;
        _act("withdraw", id, ob.getApplication(id).issuer, abi.encodeCall(AssetOnboarding.withdraw, (id)));
    }

    function tokenize(uint256 idSeed, bool asAdmin) external {
        uint256 id = _id(idSeed);
        if (id == 0) return;
        address who = asAdmin ? admin : ob.getApplication(id).issuer;
        _act("tokenize", id, who, abi.encodeCall(AssetOnboarding.tokenize, (id)));
    }

    // ------------------------------------------------------------------ debtor

    function confirm(uint256 idSeed) external {
        uint256 id = _id(idSeed);
        if (id == 0) return;
        bytes32 th = ob.termsHash(id);
        _act("confirm", id, ob.getApplication(id).debtor, abi.encodeCall(AssetOnboarding.confirmOrder, (id, th)));
    }

    function dispute(uint256 idSeed) external {
        uint256 id = _id(idSeed);
        if (id == 0) return;
        _act("dispute", id, ob.getApplication(id).debtor, abi.encodeCall(AssetOnboarding.disputeOrder, (id, "no")));
    }

    function pay(uint256 idSeed) external {
        uint256 id = _id(idSeed);
        if (id == 0) return;
        _act("pay", id, ob.getApplication(id).debtor, abi.encodeCall(AssetOnboarding.payOrder, (id)));
    }

    // ------------------------------------------------------------------ validator

    function claim(uint256 idSeed, uint256 vSeed) external {
        uint256 id = _id(idSeed);
        if (id == 0) return;
        _act("claim", id, validators[vSeed % validators.length], abi.encodeCall(AssetOnboarding.claimReview, (id)));
    }

    function release(uint256 idSeed, bool asAdmin) external {
        uint256 id = _id(idSeed);
        if (id == 0) return;
        address who = asAdmin ? admin : ob.getApplication(id).validator;
        _act("release", id, who, abi.encodeCall(AssetOnboarding.releaseReview, (id)));
    }

    function requestChanges(uint256 idSeed) external {
        uint256 id = _id(idSeed);
        if (id == 0) return;
        _act("changes", id, ob.getApplication(id).validator, abi.encodeCall(AssetOnboarding.requestChanges, (id, "x")));
    }

    function approve(uint256 idSeed) external {
        uint256 id = _id(idSeed);
        if (id == 0) return;
        AssetOnboarding.RiskParams memory r = AssetOnboarding.RiskParams(300, 6000, 1200, 7000, 8000, 500);
        _act(
            "approve", id, ob.getApplication(id).validator, abi.encodeCall(AssetOnboarding.approve, (id, r, "checked"))
        );
    }

    function reject(uint256 idSeed, uint256 gateSeed) external {
        if (gateSeed % 3 != 0) return; // destructive: keep runs progressing most of the time
        uint256 id = _id(idSeed);
        if (id == 0) return;
        _act("reject", id, ob.getApplication(id).validator, abi.encodeCall(AssetOnboarding.reject, (id, "x")));
    }

    // ------------------------------------------------------------------ admin / anyone

    function cancel(uint256 idSeed, uint256 gateSeed) external {
        if (gateSeed % 3 != 0) return; // destructive: keep runs progressing most of the time
        uint256 id = _id(idSeed);
        if (id == 0) return;
        _act("cancel", id, admin, abi.encodeCall(AssetOnboarding.cancel, (id, "x")));
    }

    function expire(uint256 idSeed) external {
        uint256 id = _id(idSeed);
        if (id == 0) return;
        _act("expire", id, address(this), abi.encodeCall(AssetOnboarding.expire, (id)));
    }

    function writeOff(uint256 idSeed) external {
        uint256 id = _id(idSeed);
        if (id == 0) return;
        _act("writeOff", id, admin, abi.encodeCall(AssetOnboarding.writeOff, (id, "loss")));
    }

    function reconcile(uint256 idSeed) external {
        uint256 id = _id(idSeed);
        if (id == 0) return;
        _act("reconcile", id, address(this), abi.encodeCall(AssetOnboarding.reconcileSettled, (id)));
    }

    /// @dev Pause, run one pause-exempt action on an application, unpause (pause is not left sticky so
    /// the rest of the run keeps exploring; C09 blocking is unit-tested in test_paused_blocks_and_allows).
    function pausedHousekeeping(uint256 idSeed, uint256 which) external {
        uint256 id = _id(idSeed);
        if (id == 0) return;
        if (!_call(admin, abi.encodeCall(ob.pause, ()))) return;
        AssetOnboarding.Application memory a = ob.getApplication(id);
        uint256 w = which % 6;
        if (w == 0) _act("p.withdraw", id, a.issuer, abi.encodeCall(AssetOnboarding.withdraw, (id)));
        else if (w == 1) _act("p.pay", id, a.debtor, abi.encodeCall(AssetOnboarding.payOrder, (id)));
        else if (w == 2) _act("p.expire", id, address(this), abi.encodeCall(AssetOnboarding.expire, (id)));
        else if (w == 3) _act("p.cancel", id, admin, abi.encodeCall(AssetOnboarding.cancel, (id, "x")));
        else if (w == 4) _act("p.release", id, admin, abi.encodeCall(AssetOnboarding.releaseReview, (id)));
        else _act("p.writeOff", id, admin, abi.encodeCall(AssetOnboarding.writeOff, (id, "loss")));
        // blocked while paused: must not change state
        AssetOnboarding.AppState before = _st(id);
        bytes32 th = ob.termsHash(id);
        if (_call(a.debtor, abi.encodeCall(AssetOnboarding.confirmOrder, (id, th)))) badEdge = true;
        if (_call(a.issuer, abi.encodeCall(AssetOnboarding.tokenize, (id)))) badEdge = true;
        if (_st(id) != before) badEdge = true;
        _call(admin, abi.encodeCall(ob.unpause, ()));
    }


    function drive2(uint256 idSeed, uint256 vSeed) external {
        this.drive(idSeed, vSeed);
    }

    function drive3(uint256 idSeed, uint256 vSeed) external {
        this.drive(idSeed, vSeed);
    }

    function drive4(uint256 idSeed, uint256 vSeed) external {
        this.drive(idSeed, vSeed);
    }

    /// @dev Advance one application one step along the happy path with the right actor.
    function drive(uint256 idSeed, uint256 vSeed) external {
        uint256 id = _id(idSeed);
        if (id == 0) return;
        AssetOnboarding.Application memory a = ob.getApplication(id);
        if (a.state == AssetOnboarding.AppState.Submitted) {
            if (a.debtorStatus == AssetOnboarding.DebtorStatus.Pending) {
                bytes32 th = ob.termsHash(id);
                _act("confirm", id, a.debtor, abi.encodeCall(AssetOnboarding.confirmOrder, (id, th)));
            } else {
                _act("claim", id, validators[vSeed % validators.length], abi.encodeCall(AssetOnboarding.claimReview, (id)));
            }
        } else if (a.state == AssetOnboarding.AppState.InReview) {
            if (!ob.hasRole(ob.VALIDATOR_ROLE(), a.validator)) {
                // a revoked / renounced validator's claim: first try to decide anyway (must fail, I6), then release
                AssetOnboarding.RiskParams memory r0 = AssetOnboarding.RiskParams(300, 6000, 1200, 7000, 8000, 500);
                _act("approve", id, a.validator, abi.encodeCall(AssetOnboarding.approve, (id, r0, "checked")));
                _act("release", id, admin, abi.encodeCall(AssetOnboarding.releaseReview, (id)));
            } else if (a.debtorStatus == AssetOnboarding.DebtorStatus.Pending) {
                bytes32 th = ob.termsHash(id);
                _act("confirm", id, a.debtor, abi.encodeCall(AssetOnboarding.confirmOrder, (id, th)));
            } else {
                AssetOnboarding.RiskParams memory r = AssetOnboarding.RiskParams(300, 6000, 1200, 7000, 8000, 500);
                _act("approve", id, a.validator, abi.encodeCall(AssetOnboarding.approve, (id, r, "checked")));
            }
        } else if (a.state == AssetOnboarding.AppState.Approved) {
            _act("tokenize", id, a.issuer, abi.encodeCall(AssetOnboarding.tokenize, (id)));
        } else if (a.state == AssetOnboarding.AppState.Tokenized) {
            if (block.timestamp < a.dueDate) vm.warp(a.dueDate);
            RWAAssetToken t = RWAAssetToken(a.token);
            uint256 w = vSeed % 3;
            if (w == 0 || t.status() == RWAAssetToken.Status.Settled) {
                // debtor pays (cures if in grace); reconcile if someone settled out of band
                _act("pay", id, a.debtor, abi.encodeCall(AssetOnboarding.payOrder, (id)));
                _act("reconcile", id, address(this), abi.encodeCall(AssetOnboarding.reconcileSettled, (id)));
            } else if (w == 1) {
                // late -> grace -> default -> write-off
                this.enterGrace(idSeed);
                if (t.status() == RWAAssetToken.Status.GracePeriod && block.timestamp < t.graceEndsAt()) {
                    vm.warp(t.graceEndsAt());
                }
                this.markDefaulted(idSeed);
                _act("writeOff", id, admin, abi.encodeCall(AssetOnboarding.writeOff, (id, "loss")));
            } else {
                this.servicerSettle(idSeed);
            }
        }
    }

    function warp(uint256 secs) external {
        vm.warp(block.timestamp + bound(secs, 1 minutes, 3 days));
    }

    // ------------------------------------------------------------------ token servicing (servicer = admin)

    /// @dev Out-of-band settlement by the servicer, followed by the handler's reconcile step (I5).
    function servicerSettle(uint256 idSeed) external {
        uint256 id = _id(idSeed);
        if (id == 0) return;
        AssetOnboarding.Application memory a = ob.getApplication(id);
        if (a.state != AssetOnboarding.AppState.Tokenized) return;
        RWAAssetToken t = RWAAssetToken(a.token);
        if (t.status() != RWAAssetToken.Status.Active || block.timestamp < t.maturity()) return;
        vm.startPrank(admin);
        usdc.approve(address(t), a.faceAmount);
        t.fundSettlement(a.faceAmount);
        t.markSettled();
        vm.stopPrank();
        calls["servicerSettle"]++;
        _act("reconcile", id, address(this), abi.encodeCall(AssetOnboarding.reconcileSettled, (id)));
    }

    function enterGrace(uint256 idSeed) external {
        uint256 id = _id(idSeed);
        if (id == 0) return;
        AssetOnboarding.Application memory a = ob.getApplication(id);
        if (a.state != AssetOnboarding.AppState.Tokenized) return;
        RWAAssetToken t = RWAAssetToken(a.token);
        if (t.status() != RWAAssetToken.Status.Active) return;
        vm.prank(admin);
        t.enterGrace();
        calls["enterGrace"]++;
    }

    function markDefaulted(uint256 idSeed) external {
        uint256 id = _id(idSeed);
        if (id == 0) return;
        AssetOnboarding.Application memory a = ob.getApplication(id);
        if (a.state != AssetOnboarding.AppState.Tokenized) return;
        RWAAssetToken t = RWAAssetToken(a.token);
        if (t.status() != RWAAssetToken.Status.GracePeriod || block.timestamp < t.graceEndsAt()) return;
        vm.prank(admin);
        t.markDefaulted();
        calls["markDefaulted"]++;
    }

    // ------------------------------------------------------------------ roles (SoD, I6, I7)

    function revokeValidator(uint256 vSeed, uint256 gateSeed) external {
        if (gateSeed % 3 != 0) return; // destructive: keep runs progressing most of the time
        address v = validators[vSeed % validators.length];
        if (_call(admin, abi.encodeCall(ob.revokeRole, (ob.VALIDATOR_ROLE(), v)))) calls["revoke"]++;
    }

    function renounceValidator(uint256 vSeed, uint256 gateSeed) external {
        if (gateSeed % 3 != 0) return; // destructive: keep runs progressing most of the time
        address v = validators[vSeed % validators.length];
        if (_call(v, abi.encodeCall(ob.renounceRole, (ob.VALIDATOR_ROLE(), v)))) calls["renounce"]++;
    }

    function grantValidator(uint256 pSeed) external {
        address who = everyone[pSeed % everyone.length];
        if (_call(admin, abi.encodeCall(ob.grantRole, (ob.VALIDATOR_ROLE(), who)))) {
            calls["grantValidator"]++;
            for (uint256 i; i < validators.length; ++i) if (validators[i] == who) return;
            validators.push(who);
        }
    }

    function grantAdmin(uint256 pSeed) external {
        address who = everyone[pSeed % everyone.length];
        if (_call(admin, abi.encodeCall(ob.grantRole, (bytes32(0), who)))) calls["grantAdmin"]++;
    }

    /// @dev Any persona applies as issuer (renounced validators included); admin decides.
    function applyIssuer(uint256 pSeed, uint256 decision) external {
        address who = everyone[pSeed % everyone.length];
        if (_call(who, abi.encodeCall(ob.applyAsIssuer, ("Fictitious Co", keccak256("p"))))) calls["apply"]++;
        AssetOnboarding.IssuerStatus s = ob.getIssuer(who).status;
        if (s != AssetOnboarding.IssuerStatus.Pending) return;
        if (decision % 2 == 0) {
            if (_call(admin, abi.encodeCall(ob.approveIssuer, (who)))) {
                issuers.push(who);
                calls["approveIssuer"]++;
            }
        } else if (_call(admin, abi.encodeCall(ob.rejectIssuer, (who, "no")))) {
            calls["rejectIssuer"]++;
        }
    }

    function suspendToggle(uint256 iSeed, uint256 gateSeed) external {
        if (gateSeed % 3 != 0) return; // destructive: keep runs progressing most of the time
        address who = issuers[iSeed % issuers.length];
        AssetOnboarding.IssuerStatus s = ob.getIssuer(who).status;
        if (s == AssetOnboarding.IssuerStatus.Approved) _call(admin, abi.encodeCall(ob.suspendIssuer, (who, "hold")));
        else if (s == AssetOnboarding.IssuerStatus.Suspended) _call(admin, abi.encodeCall(ob.reinstateIssuer, (who)));
    }
}

contract OnboardingInvariantTest is OnboardingBase {
    OnboardingHandler internal handler;
    address internal debtor2 = makeAddr("debtor2"); // Lakeside Builders Inc
    address internal validator2 = makeAddr("validator2");

    function setUp() public override {
        super.setUp();
        _kyc(debtor2);
        _kyc(validator2);
        _fund(debtor2, 10_000_000e6);
        _fund(debtor, 10_000_000e6);
        vm.prank(debtor2);
        usdc.approve(address(ob), type(uint256).max);
        vm.prank(admin);
        ob.grantRole(VALIDATOR, validator2);
        _activeIssuer(issuer);
        _activeIssuer(issuer2);

        address[] memory iss = new address[](2);
        iss[0] = issuer;
        iss[1] = issuer2;
        address[] memory deb = new address[](3);
        deb[0] = debtor;
        deb[1] = debtor2;
        deb[2] = validator; // conflict-of-interest case
        address[] memory val = new address[](2);
        val[0] = validator;
        val[1] = validator2;
        address[] memory all = new address[](8);
        all[0] = issuer;
        all[1] = issuer2;
        all[2] = debtor;
        all[3] = debtor2;
        all[4] = validator;
        all[5] = validator2;
        all[6] = outsider;
        all[7] = admin;
        handler = new OnboardingHandler(ob, usdc, admin, iss, deb, val, all);
        targetContract(address(handler));
    }

    function _lockState(AssetOnboarding.AppState s) internal pure returns (bool) {
        return s == AssetOnboarding.AppState.Submitted || s == AssetOnboarding.AppState.InReview
            || s == AssetOnboarding.AppState.ChangesRequested || s == AssetOnboarding.AppState.Approved
            || s == AssetOnboarding.AppState.Tokenized || s == AssetOnboarding.AppState.Repaid
            || s == AssetOnboarding.AppState.WrittenOff;
    }

    function _exposureState(AssetOnboarding.AppState s) internal pure returns (bool) {
        return s == AssetOnboarding.AppState.Submitted || s == AssetOnboarding.AppState.InReview
            || s == AssetOnboarding.AppState.ChangesRequested || s == AssetOnboarding.AppState.Approved
            || s == AssetOnboarding.AppState.Tokenized;
    }

    /// forge-config: default.invariant.runs = 48
    /// forge-config: default.invariant.depth = 200
    function invariant_I1_exposureMatchesOpenApplications() public view {
        uint256 n = ob.applicationCount();
        uint256 count = handler.everyoneCount();
        for (uint256 k; k < count; ++k) {
            address who = handler.everyone(k);
            uint256 exp;
            uint256 wo;
            for (uint256 id = 1; id <= n; ++id) {
                AssetOnboarding.Application memory a = ob.getApplication(id);
                if (a.issuer != who) continue;
                if (_exposureState(a.state)) exp += a.faceAmount;
                if (a.state == AssetOnboarding.AppState.WrittenOff) wo += a.faceAmount;
            }
            AssetOnboarding.IssuerProfile memory p = ob.getIssuer(who);
            assertEq(p.exposure, exp, "I1 exposure");
            assertEq(p.writtenOff, wo, "I1 writtenOff");
        }
    }

    /// forge-config: default.invariant.runs = 48
    /// forge-config: default.invariant.depth = 200
    function invariant_I2_locks() public view {
        uint256 n = ob.applicationCount();
        for (uint256 id = 1; id <= n; ++id) {
            AssetOnboarding.Application memory a = ob.getApplication(id);
            if (_lockState(a.state)) {
                assertEq(ob.docHashOwner(a.documentHash), id, "I2 app holds doc lock");
                assertEq(ob.refKeyOwner(a.refKey), id, "I2 app holds ref lock");
            }
        }
        for (uint256 i; i < handler.docCount(); ++i) {
            bytes32 d = handler.docs(i);
            uint256 o = ob.docHashOwner(d);
            if (o == 0) continue;
            AssetOnboarding.Application memory a = ob.getApplication(o);
            assertTrue(_lockState(a.state), "I2 doc owner state");
            assertEq(a.documentHash, d, "I2 doc owner doc");
        }
        for (uint256 j; j < handler.debtorCount(); ++j) {
            for (uint256 r; r < handler.refCount(); ++r) {
                bytes32 k = ob.refKeyOf(handler.debtors(j), handler.refs(r));
                uint256 o = ob.refKeyOwner(k);
                if (o == 0) continue;
                AssetOnboarding.Application memory a = ob.getApplication(o);
                assertTrue(_lockState(a.state), "I2 ref owner state");
                assertEq(a.refKey, k, "I2 ref owner key");
            }
        }
    }

    /// forge-config: default.invariant.runs = 48
    /// forge-config: default.invariant.depth = 200
    function invariant_I3_tokenSupplyAndRoles() public view {
        uint256 n = ob.applicationCount();
        for (uint256 id = 1; id <= n; ++id) {
            AssetOnboarding.Application memory a = ob.getApplication(id);
            if (a.token == address(0)) continue;
            RWAAssetToken t = RWAAssetToken(a.token);
            assertEq(t.totalSupply(), a.faceAmount * 1e12, "I3 supply (no redemptions in handler)");
            assertLe(t.totalSupply(), t.maxSupply());
            assertFalse(t.hasRole(ISSUER_R, address(ob)), "I3 no ISSUER_ROLE");
            assertFalse(t.hasRole(ADMIN_R, address(ob)), "I3 no DEFAULT_ADMIN_ROLE");
        }
    }

    /// forge-config: default.invariant.runs = 48
    /// forge-config: default.invariant.depth = 200
    function invariant_I4_noUsdcHeld() public view {
        assertEq(usdc.balanceOf(address(ob)), 0);
    }

    /// forge-config: default.invariant.runs = 48
    /// forge-config: default.invariant.depth = 200
    function invariant_I5_validEdges_andNoStaleTokenized() public view {
        assertFalse(handler.badEdge(), handler.lastBadEdge());
        uint256 n = ob.applicationCount();
        for (uint256 id = 1; id <= n; ++id) {
            AssetOnboarding.Application memory a = ob.getApplication(id);
            if (a.state != AssetOnboarding.AppState.Tokenized) continue;
            assertTrue(RWAAssetToken(a.token).status() != RWAAssetToken.Status.Settled, "I5 Tokenized but Settled");
        }
    }

    /// forge-config: default.invariant.runs = 48
    /// forge-config: default.invariant.depth = 200
    function invariant_I6_revokedValidatorCannotDecide() public view {
        assertFalse(handler.revokedValidatorActed());
    }

    /// forge-config: default.invariant.runs = 48
    /// forge-config: default.invariant.depth = 200
    function invariant_I7_separationOfDuties() public view {
        uint256 count = handler.everyoneCount();
        for (uint256 k; k < count; ++k) {
            address who = handler.everyone(k);
            AssetOnboarding.IssuerStatus s = ob.getIssuer(who).status;
            bool isIssuer = s == AssetOnboarding.IssuerStatus.Pending || s == AssetOnboarding.IssuerStatus.Approved
                || s == AssetOnboarding.IssuerStatus.Suspended;
            bool isValidator = ob.hasRole(VALIDATOR, who);
            bool isAdmin = ob.hasRole(ADMIN_R, who);
            assertFalse(isIssuer && isValidator, "I7 issuer+validator");
            assertFalse(isIssuer && isAdmin, "I7 issuer+admin");
            assertFalse(isValidator && isAdmin, "I7 validator+admin");
            assertFalse(isIssuer && who == ob.servicer(), "I7 issuer+servicer");
            assertFalse(isIssuer && who == ob.tokenAdmin(), "I7 issuer+tokenAdmin");
        }
    }

    /// @dev Coverage check: the handler actually reaches the interesting transitions (not an invariant, a smoke).
    function test_handler_reachesLifecycle() public {
        handler.submit(0, 0, 0, 0, 10_000e6, 7 days);
        handler.confirm(0);
        handler.claim(0, 0);
        handler.approve(0);
        handler.tokenize(0, false);
        handler.warp(3 days);
        handler.warp(3 days);
        handler.warp(3 days);
        handler.pay(0);
        assertEq(handler.calls("pay"), 1);
        assertEq(uint8(ob.getApplication(1).state), uint8(AssetOnboarding.AppState.Repaid));
        handler.submit(1, 1, 1, 1, 10_000e6, 2 days);
        handler.confirm(1);
        handler.claim(1, 1);
        handler.approve(1);
        handler.tokenize(1, true);
        handler.warp(3 days);
        handler.servicerSettle(1);
        assertEq(uint8(ob.getApplication(2).state), uint8(AssetOnboarding.AppState.Repaid));
        assertFalse(handler.badEdge());
    }
}
