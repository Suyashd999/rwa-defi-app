// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {ComplianceRegistry} from "./ComplianceRegistry.sol";
import {RiskEngine} from "./RiskEngine.sol";
import {RWAFactory} from "./RWAFactory.sol";
import {RWAAssetToken} from "./RWAAssetToken.sol";

/// @title AssetOnboarding
/// @notice Issuer onboarding, work-order validation (validator review + debtor confirmation),
/// tokenization and debtor repayment. See docs/ONBOARDING-SPEC.md (binding spec).
contract AssetOnboarding is AccessControl, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    bytes32 public constant VALIDATOR_ROLE = keccak256("VALIDATOR_ROLE");

    uint256 public constant BPS = 10_000;
    uint256 public constant TOKENS_PER_USDC_UNIT = 1e12; // 6dp USDC face -> 18dp token supply
    uint256 public constant FACE_VALUE_PER_TOKEN = 1e6; // USDC 6dp per 1e18 tokens
    uint256 public constant MAX_NAME_BYTES = 64;
    uint256 public constant MAX_REF_BYTES = 32;
    uint256 public constant MAX_NOTE_BYTES = 280;

    uint16 public constant PD_MIN = 1;
    uint16 public constant PD_MAX = 5_000;
    uint16 public constant LGD_MIN = 1_000;
    uint16 public constant LGD_MAX = 10_000;
    uint16 public constant RATE_MIN = 100;
    uint16 public constant RATE_MAX = 5_000;
    uint16 public constant LTV_MIN = 1_000;
    uint16 public constant LTV_MAX = 8_000;
    uint16 public constant LIQ_MAX = 9_000;
    uint16 public constant BONUS_MIN = 100;
    uint16 public constant BONUS_MAX = 1_500;

    uint64 public constant REAPPLY_COOLDOWN = 1 days;
    uint256 public constant MAX_PAGE = 100;

    bytes32 private constant TOKEN_ISSUER_ROLE = keccak256("ISSUER_ROLE");
    bytes32 private constant TOKEN_OPERATOR_ROLE = keccak256("OPERATOR_ROLE");

    enum IssuerStatus { None, Pending, Approved, Rejected, Suspended }
    enum AppState { None, Submitted, InReview, ChangesRequested, Approved, Rejected, Withdrawn, Cancelled, Tokenized, Repaid, WrittenOff, Expired }
    enum DebtorStatus { Pending, Confirmed, Disputed }

    struct IssuerProfile {
        IssuerStatus status;
        uint64 appliedAt;
        uint64 decidedAt;
        bytes32 profileHash;
        uint256 exposure;
        uint256 limitOverride;
        uint256 writtenOff;
        string companyName;
    }

    struct RiskParams {
        uint16 pdBps; uint16 lgdBps; uint16 discountRateBps;
        uint16 maxLtvBps; uint16 liqThresholdBps; uint16 liqBonusBps;
    }

    struct SubmitParams {
        address debtor;
        string debtorName;
        string workOrderRef;
        uint256 faceAmount;
        uint64 dueDate;
        bytes32 documentHash;
    }

    struct Application {
        uint256 id;
        address issuer;
        address debtor;
        address validator;
        address approvedBy;
        AppState state;
        DebtorStatus debtorStatus;
        uint32 revision;
        uint64 dueDate;
        uint64 submittedAt;
        uint64 decidedAt;
        uint64 tokenizedAt;
        uint64 repaidAt;
        uint256 faceAmount;
        bytes32 documentHash;
        bytes32 refKey;
        bytes32 debtorTermsHash;
        uint256 priorDocApp;
        uint256 priorRefApp;
        RiskParams risk;
        address token;
        string workOrderRef;
        string debtorName;
        string debtorCheck;
    }

    IERC20 public immutable usdc;
    ComplianceRegistry public immutable registry;
    RiskEngine public immutable risk;
    RWAFactory public immutable factory;
    address public tokenAdmin;
    address public servicer;
    uint64 public minTenor = 1 days;
    uint64 public maxTenor = 365 days;
    uint256 public defaultExposureLimit = 250_000e6;

    uint256 public applicationCount;
    mapping(uint256 => Application) internal _apps;
    mapping(address => IssuerProfile) internal _issuers;
    address[] public issuerList;
    mapping(bytes32 => uint256) public docHashOwner;
    mapping(bytes32 => uint256) public refKeyOwner;
    mapping(bytes32 => uint256) public lastAppByDoc;
    mapping(bytes32 => uint256) public lastAppByRefKey;
    mapping(address => uint256) public applicationIdByToken;

    // Revert strings (exact spec texts) stored once, packed; code = offset << 8 | length.
    // Keeps the deployed size under EIP-170 without changing any revert string.
    bytes private constant _ERRS = "zero addressbad PDbad LGDbad ratebad LTVbad thresholdbad bonusbonus unpayablenot verifiedvalidator cannot be issueradmin cannot be issuerservicer cannot be issuertoken admin cannot be issueralready appliedreapply cooldownbad namemissing documentzero limitbad tenor boundsissuer cannot be validatoradmin cannot be validatorissuer cannot be adminvalidator cannot be adminissuer not activenot issuernot awaiting changescannot withdrawdebtor not verifiedterms changednot debtornot payablenot due yetasset defaultedalready settledonboarding not operatornot claimableconflict of interestnot in reviewnot claimerdebtor not confirmeddue date passeddebtor check requiredcannot cancelnot approvednot issuer or adminissuer not verifieddocument already tokenizednot tokenizednot defaultedcannot expirenot expirednot settledunknown applicationbad notebad issuer statusbad debtordebtor is issuerzero amountexposure limitdue date too soondue date too fardocument in usereference in usebad referencenot openalready respondednot validator";
    uint256 private constant E_ZERO_ADDRESS = 12; // "zero address"
    uint256 private constant E_BAD_PD = 3078; // "bad PD"
    uint256 private constant E_BAD_LGD = 4615; // "bad LGD"
    uint256 private constant E_BAD_RATE = 6408; // "bad rate"
    uint256 private constant E_BAD_LTV = 8455; // "bad LTV"
    uint256 private constant E_BAD_THRESHOLD = 10253; // "bad threshold"
    uint256 private constant E_BAD_BONUS = 13577; // "bad bonus"
    uint256 private constant E_BONUS_UNPAYABLE = 15887; // "bonus unpayable"
    uint256 private constant E_NOT_VERIFIED = 19724; // "not verified"
    uint256 private constant E_VALIDATOR_CANNOT_BE_ISSUER = 22810; // "validator cannot be issuer"
    uint256 private constant E_ADMIN_CANNOT_BE_ISSUER = 29462; // "admin cannot be issuer"
    uint256 private constant E_SERVICER_CANNOT_BE_ISSUER = 35097; // "servicer cannot be issuer"
    uint256 private constant E_TOKEN_ADMIN_CANNOT_BE_ISSUER = 41500; // "token admin cannot be issuer"
    uint256 private constant E_ALREADY_APPLIED = 48655; // "already applied"
    uint256 private constant E_REAPPLY_COOLDOWN = 52496; // "reapply cooldown"
    uint256 private constant E_BAD_NAME = 56584; // "bad name"
    uint256 private constant E_MISSING_DOCUMENT = 58640; // "missing document"
    uint256 private constant E_ZERO_LIMIT = 62730; // "zero limit"
    uint256 private constant E_BAD_TENOR_BOUNDS = 65296; // "bad tenor bounds"
    uint256 private constant E_ISSUER_CANNOT_BE_VALIDATOR = 69402; // "issuer cannot be validator"
    uint256 private constant E_ADMIN_CANNOT_BE_VALIDATOR = 76057; // "admin cannot be validator"
    uint256 private constant E_ISSUER_CANNOT_BE_ADMIN = 82454; // "issuer cannot be admin"
    uint256 private constant E_VALIDATOR_CANNOT_BE_ADMIN = 88089; // "validator cannot be admin"
    uint256 private constant E_ISSUER_NOT_ACTIVE = 94481; // "issuer not active"
    uint256 private constant E_NOT_ISSUER = 98826; // "not issuer"
    uint256 private constant E_NOT_AWAITING_CHANGES = 101396; // "not awaiting changes"
    uint256 private constant E_CANNOT_WITHDRAW = 106511; // "cannot withdraw"
    uint256 private constant E_DEBTOR_NOT_VERIFIED = 110355; // "debtor not verified"
    uint256 private constant E_TERMS_CHANGED = 115213; // "terms changed"
    uint256 private constant E_NOT_DEBTOR = 118538; // "not debtor"
    uint256 private constant E_NOT_PAYABLE = 121099; // "not payable"
    uint256 private constant E_NOT_DUE_YET = 123915; // "not due yet"
    uint256 private constant E_ASSET_DEFAULTED = 126735; // "asset defaulted"
    uint256 private constant E_ALREADY_SETTLED = 130575; // "already settled"
    uint256 private constant E_ONBOARDING_NOT_OPERATOR = 134423; // "onboarding not operator"
    uint256 private constant E_NOT_CLAIMABLE = 140301; // "not claimable"
    uint256 private constant E_CONFLICT_OF_INTEREST = 143636; // "conflict of interest"
    uint256 private constant E_NOT_IN_REVIEW = 148749; // "not in review"
    uint256 private constant E_NOT_CLAIMER = 152075; // "not claimer"
    uint256 private constant E_DEBTOR_NOT_CONFIRMED = 154900; // "debtor not confirmed"
    uint256 private constant E_DUE_DATE_PASSED = 160015; // "due date passed"
    uint256 private constant E_DEBTOR_CHECK_REQUIRED = 163861; // "debtor check required"
    uint256 private constant E_CANNOT_CANCEL = 169229; // "cannot cancel"
    uint256 private constant E_NOT_APPROVED = 172556; // "not approved"
    uint256 private constant E_NOT_ISSUER_OR_ADMIN = 175635; // "not issuer or admin"
    uint256 private constant E_ISSUER_NOT_VERIFIED = 180499; // "issuer not verified"
    uint256 private constant E_DOCUMENT_ALREADY_TOKENIZED = 185370; // "document already tokenized"
    uint256 private constant E_NOT_TOKENIZED = 192013; // "not tokenized"
    uint256 private constant E_NOT_DEFAULTED = 195341; // "not defaulted"
    uint256 private constant E_CANNOT_EXPIRE = 198669; // "cannot expire"
    uint256 private constant E_NOT_EXPIRED = 201995; // "not expired"
    uint256 private constant E_NOT_SETTLED = 204811; // "not settled"
    uint256 private constant E_UNKNOWN_APPLICATION = 207635; // "unknown application"
    uint256 private constant E_BAD_NOTE = 212488; // "bad note"
    uint256 private constant E_BAD_ISSUER_STATUS = 214545; // "bad issuer status"
    uint256 private constant E_BAD_DEBTOR = 218890; // "bad debtor"
    uint256 private constant E_DEBTOR_IS_ISSUER = 221456; // "debtor is issuer"
    uint256 private constant E_ZERO_AMOUNT = 225547; // "zero amount"
    uint256 private constant E_EXPOSURE_LIMIT = 228366; // "exposure limit"
    uint256 private constant E_DUE_DATE_TOO_SOON = 231953; // "due date too soon"
    uint256 private constant E_DUE_DATE_TOO_FAR = 236304; // "due date too far"
    uint256 private constant E_DOCUMENT_IN_USE = 240399; // "document in use"
    uint256 private constant E_REFERENCE_IN_USE = 244240; // "reference in use"
    uint256 private constant E_BAD_REFERENCE = 248333; // "bad reference"
    uint256 private constant E_NOT_OPEN = 251656; // "not open"
    uint256 private constant E_ALREADY_RESPONDED = 253713; // "already responded"
    uint256 private constant E_NOT_VALIDATOR = 258061; // "not validator"

    // ------------------------------------------------------------------ events

    event IssuerApplied(address indexed issuer, string companyName, bytes32 profileHash);
    event IssuerStatusChanged(address indexed issuer, IssuerStatus status, string reason, address indexed by);
    event IssuerExposureLimitSet(address indexed issuer, uint256 limit);
    event DefaultExposureLimitSet(uint256 limit);
    event TenorBoundsSet(uint64 minTenor, uint64 maxTenor);
    event ServicerSet(address indexed servicer);
    event TokenAdminSet(address indexed tokenAdmin);

    event ApplicationSubmitted(uint256 indexed id, address indexed issuer, address indexed debtor,
        uint256 faceAmount, uint64 dueDate, bytes32 documentHash, string workOrderRef, string debtorName);
    event ApplicationResubmitted(uint256 indexed id, address indexed issuer, address indexed debtor,
        uint32 revision, uint256 faceAmount, uint64 dueDate, bytes32 documentHash, string workOrderRef, string debtorName, string note);
    event DebtorConfirmed(uint256 indexed id, address indexed debtor, uint32 revision, bytes32 termsHash);
    event DebtorDisputed(uint256 indexed id, address indexed debtor, uint32 revision, string reason);
    event ReviewClaimed(uint256 indexed id, address indexed validator);
    event ReviewReleased(uint256 indexed id, address indexed validator, address indexed by);
    event ChangesRequested(uint256 indexed id, address indexed validator, string note);
    event ApplicationApproved(uint256 indexed id, address indexed validator, RiskParams params, string debtorCheck);
    event ApplicationRejected(uint256 indexed id, address indexed validator, string reason);
    event ApplicationWithdrawn(uint256 indexed id, address indexed issuer);
    event ApplicationCancelled(uint256 indexed id, address indexed admin, string reason);
    event ApplicationTokenized(uint256 indexed id, address indexed token, address indexed issuer, uint256 supply, string symbol);
    event OrderPaid(uint256 indexed id, address indexed debtor, address indexed token, uint256 amount, bool curedFromGrace);
    event OrderSettledExternally(uint256 indexed id, address indexed token, address indexed by);
    event ApplicationWrittenOff(uint256 indexed id, address indexed admin, uint256 faceAmount, string reason);
    event ApplicationExpired(uint256 indexed id, address indexed by);

    constructor(address admin, address servicer_, address usdc_, address registry_, address risk_, address factory_) {
        _req(admin != address(0) && servicer_ != address(0) && usdc_ != address(0) && registry_ != address(0) && risk_ != address(0) && factory_ != address(0), E_ZERO_ADDRESS);
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        usdc = IERC20(usdc_);
        registry = ComplianceRegistry(registry_);
        risk = RiskEngine(risk_);
        factory = RWAFactory(factory_);
        tokenAdmin = admin;
        servicer = servicer_;
        emit TokenAdminSet(admin);
        emit ServicerSet(servicer_);
    }

    // ------------------------------------------------------------------ views

    function getApplication(uint256 id) external view returns (Application memory) {
        return _app(id);
    }

    function getIssuer(address issuer) external view returns (IssuerProfile memory) {
        return _issuers[issuer];
    }

    function issuerCount() public view returns (uint256) {
        return issuerList.length;
    }

    function isActiveIssuer(address a) public view returns (bool) {
        return _issuers[a].status == IssuerStatus.Approved;
    }

    function exposureLimitOf(address issuer) public view returns (uint256) {
        uint256 o = _issuers[issuer].limitOverride;
        return o != 0 ? o : defaultExposureLimit;
    }

    function termsHash(uint256 id) public view returns (bytes32) {
        Application storage a = _app(id);
        return keccak256(
            abi.encode(
                block.chainid, address(this), id, a.revision, a.issuer, a.debtor, a.faceAmount, a.dueDate,
                a.documentHash, a.refKey
            )
        );
    }

    function refKeyOf(address debtor, string calldata workOrderRef) public pure returns (bytes32) {
        return keccak256(abi.encode(debtor, workOrderRef));
    }

    function validateRiskParams(RiskParams calldata p) public pure {
        _req(p.pdBps >= PD_MIN && p.pdBps <= PD_MAX, E_BAD_PD);
        _req(p.lgdBps >= LGD_MIN && p.lgdBps <= LGD_MAX, E_BAD_LGD);
        _req(p.discountRateBps >= RATE_MIN && p.discountRateBps <= RATE_MAX, E_BAD_RATE);
        _req(p.maxLtvBps >= LTV_MIN && p.maxLtvBps <= LTV_MAX, E_BAD_LTV);
        _req(p.liqThresholdBps > p.maxLtvBps && p.liqThresholdBps <= LIQ_MAX, E_BAD_THRESHOLD);
        _req(p.liqBonusBps >= BONUS_MIN && p.liqBonusBps <= BONUS_MAX, E_BAD_BONUS);
        _req(uint256(p.liqThresholdBps) * (BPS + p.liqBonusBps) < BPS * BPS, E_BONUS_UNPAYABLE);
    }

    // ------------------------------------------------------------------ issuer onboarding

    function applyAsIssuer(string calldata companyName, bytes32 profileHash) external whenNotPaused {
        _req(registry.isVerified(msg.sender), E_NOT_VERIFIED);
        _req(!hasRole(VALIDATOR_ROLE, msg.sender), E_VALIDATOR_CANNOT_BE_ISSUER);
        _req(!hasRole(DEFAULT_ADMIN_ROLE, msg.sender), E_ADMIN_CANNOT_BE_ISSUER);
        _req(msg.sender != servicer, E_SERVICER_CANNOT_BE_ISSUER);
        _req(msg.sender != tokenAdmin, E_TOKEN_ADMIN_CANNOT_BE_ISSUER);
        IssuerProfile storage p = _issuers[msg.sender];
        IssuerStatus s = p.status;
        _req(s == IssuerStatus.None || s == IssuerStatus.Rejected, E_ALREADY_APPLIED);
        if (s == IssuerStatus.Rejected) {
            _req(block.timestamp >= uint256(p.decidedAt) + REAPPLY_COOLDOWN, E_REAPPLY_COOLDOWN);
        }
        uint256 len = bytes(companyName).length;
        _req(len > 0 && len <= MAX_NAME_BYTES, E_BAD_NAME);
        _req(profileHash != bytes32(0), E_MISSING_DOCUMENT);

        if (s == IssuerStatus.None) issuerList.push(msg.sender);
        p.status = IssuerStatus.Pending;
        p.appliedAt = uint64(block.timestamp);
        p.decidedAt = 0;
        p.profileHash = profileHash;
        p.companyName = companyName;
        emit IssuerApplied(msg.sender, companyName, profileHash);
    }

    function approveIssuer(address issuer) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _moveIssuer(issuer, IssuerStatus.Pending, IssuerStatus.Approved, "", false);
    }

    function rejectIssuer(address issuer, string calldata reason) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _moveIssuer(issuer, IssuerStatus.Pending, IssuerStatus.Rejected, reason, true);
    }

    function suspendIssuer(address issuer, string calldata reason) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _moveIssuer(issuer, IssuerStatus.Approved, IssuerStatus.Suspended, reason, true);
    }

    function reinstateIssuer(address issuer) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _moveIssuer(issuer, IssuerStatus.Suspended, IssuerStatus.Approved, "", false);
    }

    function setIssuerExposureLimit(address issuer, uint256 limit) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _issuers[issuer].limitOverride = limit;
        emit IssuerExposureLimitSet(issuer, limit);
    }

    function setDefaultExposureLimit(uint256 limit) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _req(limit > 0, E_ZERO_LIMIT);
        defaultExposureLimit = limit;
        emit DefaultExposureLimitSet(limit);
    }

    function setTenorBounds(uint64 minTenor_, uint64 maxTenor_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _req(minTenor_ > 0 && minTenor_ <= maxTenor_ && maxTenor_ <= 3650 days, E_BAD_TENOR_BOUNDS);
        minTenor = minTenor_;
        maxTenor = maxTenor_;
        emit TenorBoundsSet(minTenor_, maxTenor_);
    }

    function setServicer(address servicer_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _req(servicer_ != address(0), E_ZERO_ADDRESS);
        _req(!_isIssuer(servicer_), E_SERVICER_CANNOT_BE_ISSUER);
        servicer = servicer_;
        emit ServicerSet(servicer_);
    }

    function setTokenAdmin(address tokenAdmin_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _req(tokenAdmin_ != address(0), E_ZERO_ADDRESS);
        _req(!_isIssuer(tokenAdmin_), E_TOKEN_ADMIN_CANNOT_BE_ISSUER);
        tokenAdmin = tokenAdmin_;
        emit TokenAdminSet(tokenAdmin_);
    }

    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }

    /// @dev Separation of duties (spec 1.3): C34, C49 for VALIDATOR_ROLE; C47, C48 for DEFAULT_ADMIN_ROLE.
    function grantRole(bytes32 role, address account) public override onlyRole(getRoleAdmin(role)) {
        if (role == VALIDATOR_ROLE) {
            _req(!_isIssuer(account), E_ISSUER_CANNOT_BE_VALIDATOR);
            _req(!hasRole(DEFAULT_ADMIN_ROLE, account), E_ADMIN_CANNOT_BE_VALIDATOR);
        } else if (role == DEFAULT_ADMIN_ROLE) {
            _req(!_isIssuer(account), E_ISSUER_CANNOT_BE_ADMIN);
            _req(!hasRole(VALIDATOR_ROLE, account), E_VALIDATOR_CANNOT_BE_ADMIN);
        }
        _grantRole(role, account);
    }

    // ------------------------------------------------------------------ issuer: applications

    function submitApplication(SubmitParams calldata p) external whenNotPaused returns (uint256 id) {
        _req(isActiveIssuer(msg.sender), E_ISSUER_NOT_ACTIVE);
        _req(registry.isVerified(msg.sender), E_NOT_VERIFIED);
        bytes32 refKey = _checkTerms(msg.sender, p, 0, 0);

        id = ++applicationCount;
        Application storage a = _apps[id];
        a.id = id;
        a.issuer = msg.sender;
        a.state = AppState.Submitted;
        a.debtorStatus = DebtorStatus.Pending;
        a.revision = 1;
        a.submittedAt = uint64(block.timestamp);
        _writeTerms(a, p, refKey);

        docHashOwner[p.documentHash] = id;
        refKeyOwner[refKey] = id;
        a.priorDocApp = lastAppByDoc[p.documentHash];
        a.priorRefApp = lastAppByRefKey[refKey];
        lastAppByDoc[p.documentHash] = id;
        lastAppByRefKey[refKey] = id;
        _issuers[msg.sender].exposure += p.faceAmount;

        emit ApplicationSubmitted(id, msg.sender, p.debtor, p.faceAmount, p.dueDate, p.documentHash, p.workOrderRef, p.debtorName);
    }

    function resubmit(uint256 id, SubmitParams calldata p, string calldata note) external whenNotPaused {
        Application storage a = _app(id);
        _req(msg.sender == a.issuer, E_NOT_ISSUER);
        _req(a.state == AppState.ChangesRequested, E_NOT_AWAITING_CHANGES);
        _req(isActiveIssuer(msg.sender), E_ISSUER_NOT_ACTIVE);
        _req(registry.isVerified(msg.sender), E_NOT_VERIFIED);
        _checkNote(note);
        bytes32 refKey = _checkTerms(msg.sender, p, id, a.faceAmount);

        // document lock + history
        if (p.documentHash != a.documentHash) {
            if (docHashOwner[a.documentHash] == id) docHashOwner[a.documentHash] = 0;
            docHashOwner[p.documentHash] = id;
            uint256 head = lastAppByDoc[p.documentHash];
            if (head != id) a.priorDocApp = head;
            lastAppByDoc[p.documentHash] = id;
        }
        // reference lock + history
        if (refKey != a.refKey) {
            if (refKeyOwner[a.refKey] == id) refKeyOwner[a.refKey] = 0;
            refKeyOwner[refKey] = id;
            uint256 head = lastAppByRefKey[refKey];
            if (head != id) a.priorRefApp = head;
            lastAppByRefKey[refKey] = id;
        }
        IssuerProfile storage ip = _issuers[msg.sender];
        ip.exposure = ip.exposure - a.faceAmount + p.faceAmount;

        _writeTerms(a, p, refKey);
        a.revision += 1;
        a.state = AppState.Submitted;
        a.validator = address(0);
        a.debtorStatus = DebtorStatus.Pending;
        a.debtorTermsHash = bytes32(0);
        a.submittedAt = uint64(block.timestamp);

        _emitResubmitted(a, note);
    }

    function withdraw(uint256 id) external {
        Application storage a = _app(id);
        _req(msg.sender == a.issuer, E_NOT_ISSUER);
        AppState s = a.state;
        _req(s == AppState.Submitted || s == AppState.InReview || s == AppState.ChangesRequested, E_CANNOT_WITHDRAW);
        a.state = AppState.Withdrawn;
        a.validator = address(0);
        a.decidedAt = uint64(block.timestamp);
        _releaseLocksAndExposure(a);
        emit ApplicationWithdrawn(id, msg.sender);
    }

    // ------------------------------------------------------------------ debtor

    function confirmOrder(uint256 id, bytes32 expectedTermsHash) external whenNotPaused {
        Application storage a = _debtorOpen(id);
        _req(registry.isVerified(msg.sender), E_DEBTOR_NOT_VERIFIED);
        _req(expectedTermsHash == termsHash(id), E_TERMS_CHANGED);
        a.debtorStatus = DebtorStatus.Confirmed;
        a.debtorTermsHash = expectedTermsHash;
        emit DebtorConfirmed(id, msg.sender, a.revision, expectedTermsHash);
    }

    function disputeOrder(uint256 id, string calldata reason) external {
        Application storage a = _debtorOpen(id);
        _checkNote(reason);
        a.debtorStatus = DebtorStatus.Disputed;
        emit DebtorDisputed(id, msg.sender, a.revision, reason);
    }

    function payOrder(uint256 id) external nonReentrant {
        Application storage a = _app(id);
        _req(msg.sender == a.debtor, E_NOT_DEBTOR);
        _req(a.state == AppState.Tokenized, E_NOT_PAYABLE);
        _req(block.timestamp >= a.dueDate, E_NOT_DUE_YET);
        RWAAssetToken token = RWAAssetToken(a.token);
        RWAAssetToken.Status ts = token.status();
        _req(ts != RWAAssetToken.Status.Defaulted, E_ASSET_DEFAULTED);
        _req(ts != RWAAssetToken.Status.Settled, E_ALREADY_SETTLED);
        _req(token.hasRole(TOKEN_OPERATOR_ROLE, address(this)), E_ONBOARDING_NOT_OPERATOR);

        uint256 amount = a.faceAmount;
        a.state = AppState.Repaid;
        a.repaidAt = uint64(block.timestamp);
        _issuers[a.issuer].exposure -= amount;

        usdc.safeTransferFrom(msg.sender, address(this), amount);
        usdc.forceApprove(address(token), amount);
        token.fundSettlement(amount);
        bool cured = ts == RWAAssetToken.Status.GracePeriod;
        if (cured) token.cure();
        token.markSettled();
        emit OrderPaid(id, msg.sender, address(token), amount, cured);
    }

    // ------------------------------------------------------------------ validator

    function claimReview(uint256 id) external whenNotPaused onlyRole(VALIDATOR_ROLE) {
        Application storage a = _app(id);
        _req(a.state == AppState.Submitted, E_NOT_CLAIMABLE);
        _req(msg.sender != a.issuer && msg.sender != a.debtor, E_CONFLICT_OF_INTEREST);
        _req(isActiveIssuer(a.issuer), E_ISSUER_NOT_ACTIVE);
        a.validator = msg.sender;
        a.state = AppState.InReview;
        emit ReviewClaimed(id, msg.sender);
    }

    function releaseReview(uint256 id) external {
        Application storage a = _app(id);
        _req(a.state == AppState.InReview, E_NOT_IN_REVIEW);
        address prev = a.validator;
        _req(msg.sender == prev || hasRole(DEFAULT_ADMIN_ROLE, msg.sender), E_NOT_CLAIMER);
        a.state = AppState.Submitted;
        a.validator = address(0);
        emit ReviewReleased(id, prev, msg.sender);
    }

    function requestChanges(uint256 id, string calldata note) external whenNotPaused {
        Application storage a = _claimed(id);
        _checkNote(note);
        a.state = AppState.ChangesRequested;
        a.validator = address(0);
        emit ChangesRequested(id, msg.sender, note);
    }

    function approve(uint256 id, RiskParams calldata params, string calldata debtorCheck) external whenNotPaused {
        Application storage a = _claimed(id);
        _req(msg.sender != a.issuer && msg.sender != a.debtor, E_CONFLICT_OF_INTEREST);
        _req(isActiveIssuer(a.issuer), E_ISSUER_NOT_ACTIVE);
        _req(a.debtorStatus == DebtorStatus.Confirmed && a.debtorTermsHash == termsHash(id), E_DEBTOR_NOT_CONFIRMED);
        _req(registry.isVerified(a.debtor), E_DEBTOR_NOT_VERIFIED);
        _req(a.dueDate > block.timestamp, E_DUE_DATE_PASSED);
        uint256 len = bytes(debtorCheck).length;
        _req(len > 0 && len <= MAX_NOTE_BYTES, E_DEBTOR_CHECK_REQUIRED);
        validateRiskParams(params);

        a.risk = params;
        a.debtorCheck = debtorCheck;
        a.approvedBy = msg.sender;
        a.state = AppState.Approved;
        a.decidedAt = uint64(block.timestamp);
        emit ApplicationApproved(id, msg.sender, params, debtorCheck);
    }

    function reject(uint256 id, string calldata reason) external whenNotPaused {
        Application storage a = _claimed(id);
        _checkNote(reason);
        a.state = AppState.Rejected;
        a.decidedAt = uint64(block.timestamp);
        _releaseLocksAndExposure(a);
        emit ApplicationRejected(id, msg.sender, reason);
    }

    // ------------------------------------------------------------------ admin / issuer

    function cancel(uint256 id, string calldata reason) external onlyRole(DEFAULT_ADMIN_ROLE) {
        Application storage a = _app(id);
        AppState s = a.state;
        _req(_isOpen(s), E_CANNOT_CANCEL);
        _checkNote(reason);
        a.state = AppState.Cancelled;
        if (s != AppState.Approved) a.validator = address(0);
        a.decidedAt = uint64(block.timestamp);
        _releaseLocksAndExposure(a);
        emit ApplicationCancelled(id, msg.sender, reason);
    }

    function tokenize(uint256 id) external nonReentrant whenNotPaused returns (address token) {
        Application storage a = _app(id);
        _req(a.state == AppState.Approved, E_NOT_APPROVED);
        _req(msg.sender == a.issuer || hasRole(DEFAULT_ADMIN_ROLE, msg.sender), E_NOT_ISSUER_OR_ADMIN);
        _req(isActiveIssuer(a.issuer), E_ISSUER_NOT_ACTIVE);
        _req(registry.isVerified(a.issuer), E_ISSUER_NOT_VERIFIED);
        _req(a.dueDate > block.timestamp, E_DUE_DATE_PASSED);
        _req(factory.tokenByDocHash(a.documentHash) == address(0), E_DOCUMENT_ALREADY_TOKENIZED);

        a.state = AppState.Tokenized;
        a.tokenizedAt = uint64(block.timestamp);

        string memory symbol = string.concat("WO-", Strings.toString(id));
        uint256 supply = a.faceAmount * TOKENS_PER_USDC_UNIT;
        token = factory.createAsset(
            string.concat("Work Order ", a.workOrderRef),
            symbol,
            address(usdc),
            address(registry),
            address(this),
            supply,
            FACE_VALUE_PER_TOKEN,
            a.dueDate,
            a.documentHash
        );
        _listOnRiskEngine(token, a.risk);
        _mintAndHandOver(RWAAssetToken(token), a.issuer, supply);

        a.token = token;
        applicationIdByToken[token] = id;
        emit ApplicationTokenized(id, token, a.issuer, supply, symbol);
    }

    function writeOff(uint256 id, string calldata reason) external onlyRole(DEFAULT_ADMIN_ROLE) {
        Application storage a = _app(id);
        _req(a.state == AppState.Tokenized, E_NOT_TOKENIZED);
        _req(RWAAssetToken(a.token).status() == RWAAssetToken.Status.Defaulted, E_NOT_DEFAULTED);
        _checkNote(reason);
        a.state = AppState.WrittenOff;
        a.decidedAt = uint64(block.timestamp);
        IssuerProfile storage ip = _issuers[a.issuer];
        ip.exposure -= a.faceAmount;
        ip.writtenOff += a.faceAmount;
        emit ApplicationWrittenOff(id, msg.sender, a.faceAmount, reason);
    }

    // ------------------------------------------------------------------ anyone (housekeeping)

    function expire(uint256 id) external {
        Application storage a = _app(id);
        AppState s = a.state;
        _req(_isOpen(s), E_CANNOT_EXPIRE);
        _req(block.timestamp >= a.dueDate, E_NOT_EXPIRED);
        a.state = AppState.Expired;
        if (s != AppState.Approved) a.validator = address(0);
        a.decidedAt = uint64(block.timestamp);
        _releaseLocksAndExposure(a);
        emit ApplicationExpired(id, msg.sender);
    }

    function reconcileSettled(uint256 id) external {
        Application storage a = _app(id);
        _req(a.state == AppState.Tokenized, E_NOT_TOKENIZED);
        _req(RWAAssetToken(a.token).status() == RWAAssetToken.Status.Settled, E_NOT_SETTLED);
        a.state = AppState.Repaid;
        a.repaidAt = uint64(block.timestamp);
        _issuers[a.issuer].exposure -= a.faceAmount;
        emit OrderSettledExternally(id, a.token, msg.sender);
    }

    // ------------------------------------------------------------------ internal

    function _app(uint256 id) internal view returns (Application storage) {
        _req(id != 0 && id <= applicationCount, E_UNKNOWN_APPLICATION);
        return _apps[id];
    }

    function _isIssuer(address a) internal view returns (bool) {
        IssuerStatus s = _issuers[a].status;
        return s == IssuerStatus.Pending || s == IssuerStatus.Approved || s == IssuerStatus.Suspended;
    }

    function _isOpen(AppState s) internal pure returns (bool) {
        return s == AppState.Submitted || s == AppState.InReview || s == AppState.ChangesRequested
            || s == AppState.Approved;
    }

    function _checkNote(string calldata note) internal pure {
        uint256 len = bytes(note).length;
        _req(len > 0 && len <= MAX_NOTE_BYTES, E_BAD_NOTE);
    }

    function _moveIssuer(address issuer, IssuerStatus from, IssuerStatus to, string memory reason, bool needReason)
        internal
    {
        IssuerProfile storage p = _issuers[issuer];
        _req(p.status == from, E_BAD_ISSUER_STATUS);
        if (needReason) {
            uint256 len = bytes(reason).length;
            _req(len > 0 && len <= MAX_NOTE_BYTES, E_BAD_NOTE);
        }
        if (to == IssuerStatus.Approved) _req(registry.isVerified(issuer), E_ISSUER_NOT_VERIFIED);
        p.status = to;
        p.decidedAt = uint64(block.timestamp);
        emit IssuerStatusChanged(issuer, to, reason, msg.sender);
    }

    /// @dev C11-C21. `selfId` = 0 on submit; `oldFace` = previous face amount on resubmit.
    function _checkTerms(address issuer, SubmitParams calldata p, uint256 selfId, uint256 oldFace)
        internal
        view
        returns (bytes32 refKey)
    {
        _req(p.debtor != address(0), E_BAD_DEBTOR);
        _req(p.debtor != issuer, E_DEBTOR_IS_ISSUER);
        uint256 len = bytes(p.debtorName).length;
        _req(len > 0 && len <= MAX_NAME_BYTES, E_BAD_NAME);
        _checkRef(p.workOrderRef);
        _req(p.faceAmount > 0, E_ZERO_AMOUNT);
        _req(_issuers[issuer].exposure - oldFace + p.faceAmount <= exposureLimitOf(issuer), E_EXPOSURE_LIMIT);
        _req(uint256(p.dueDate) >= block.timestamp + minTenor, E_DUE_DATE_TOO_SOON);
        _req(uint256(p.dueDate) <= block.timestamp + maxTenor, E_DUE_DATE_TOO_FAR);
        _req(p.documentHash != bytes32(0), E_MISSING_DOCUMENT);
        uint256 docOwner = docHashOwner[p.documentHash];
        _req(docOwner == 0 || docOwner == selfId, E_DOCUMENT_IN_USE);
        _req(factory.tokenByDocHash(p.documentHash) == address(0), E_DOCUMENT_ALREADY_TOKENIZED);
        refKey = keccak256(abi.encode(p.debtor, p.workOrderRef));
        uint256 refOwner = refKeyOwner[refKey];
        _req(refOwner == 0 || refOwner == selfId, E_REFERENCE_IN_USE);
    }

    function _checkRef(string calldata ref) internal pure {
        bytes calldata b = bytes(ref);
        _req(b.length > 0 && b.length <= MAX_REF_BYTES, E_BAD_REFERENCE);
        for (uint256 i; i < b.length; ++i) {
            bytes1 c = b[i];
            bool ok = (c >= 0x41 && c <= 0x5A) // A-Z
                || (c >= 0x30 && c <= 0x39) // 0-9
                || c == 0x2D || c == 0x5F || c == 0x2F || c == 0x2E; // - _ / .
            _req(ok, E_BAD_REFERENCE);
        }
    }

    function _writeTerms(Application storage a, SubmitParams calldata p, bytes32 refKey) internal {
        a.debtor = p.debtor;
        a.debtorName = p.debtorName;
        a.workOrderRef = p.workOrderRef;
        a.faceAmount = p.faceAmount;
        a.dueDate = p.dueDate;
        a.documentHash = p.documentHash;
        a.refKey = refKey;
    }

    function _emitResubmitted(Application storage a, string calldata note) internal {
        emit ApplicationResubmitted(
            a.id, a.issuer, a.debtor, a.revision, a.faceAmount, a.dueDate, a.documentHash, a.workOrderRef,
            a.debtorName, note
        );
    }

    function _releaseLocksAndExposure(Application storage a) internal {
        if (docHashOwner[a.documentHash] == a.id) docHashOwner[a.documentHash] = 0;
        if (refKeyOwner[a.refKey] == a.id) refKeyOwner[a.refKey] = 0;
        _issuers[a.issuer].exposure -= a.faceAmount;
    }

    /// @dev C24, C25, C26 shared by confirmOrder / disputeOrder.
    function _debtorOpen(uint256 id) internal view returns (Application storage a) {
        a = _app(id);
        _req(msg.sender == a.debtor, E_NOT_DEBTOR);
        _req(a.state == AppState.Submitted || a.state == AppState.InReview, E_NOT_OPEN);
        _req(a.debtorStatus == DebtorStatus.Pending, E_ALREADY_RESPONDED);
    }

    /// @dev C31: state, then current VALIDATOR_ROLE, then claimer.
    function _claimed(uint256 id) internal view returns (Application storage a) {
        a = _app(id);
        _req(a.state == AppState.InReview, E_NOT_IN_REVIEW);
        _req(hasRole(VALIDATOR_ROLE, msg.sender), E_NOT_VALIDATOR);
        _req(msg.sender == a.validator, E_NOT_CLAIMER);
    }

    function _listOnRiskEngine(address token, RiskParams storage r) internal {
        risk.setConfig(
            token,
            RiskEngine.Config({
                kind: RiskEngine.Kind.CashFlow,
                listed: true,
                maxLtvBps: r.maxLtvBps,
                liqThresholdBps: r.liqThresholdBps,
                liqBonusBps: r.liqBonusBps,
                discountRateBps: r.discountRateBps,
                pdBps: r.pdBps,
                lgdBps: r.lgdBps,
                maxPriceAge: 0
            })
        );
    }

    function _mintAndHandOver(RWAAssetToken t, address issuer, uint256 supply) internal {
        t.mintAsset(issuer, supply);
        t.grantRole(TOKEN_OPERATOR_ROLE, servicer);
        t.grantRole(DEFAULT_ADMIN_ROLE, tokenAdmin);
        t.renounceRole(TOKEN_ISSUER_ROLE, address(this));
        t.renounceRole(DEFAULT_ADMIN_ROLE, address(this));
    }

    function _req(bool ok, uint256 code) internal pure {
        if (!ok) _fail(code);
    }

    /// @dev Reverts with Error(string) whose message is the packed slice `code` of `_ERRS`
    /// (identical revert data to `require(false, "<message>")`).
    function _fail(uint256 code) private pure {
        bytes memory all = _ERRS;
        uint256 off = code >> 8;
        uint256 len = code & 0xff;
        assembly ("memory-safe") {
            let ptr := mload(0x40)
            mstore(ptr, shl(224, 0x08c379a0))
            mstore(add(ptr, 4), 0x20)
            mstore(add(ptr, 36), len)
            mstore(add(ptr, 68), 0)
            mstore(add(ptr, 100), 0)
            mcopy(add(ptr, 68), add(add(all, 32), off), len)
            revert(ptr, add(68, mul(div(add(len, 31), 32), 32)))
        }
    }
}
