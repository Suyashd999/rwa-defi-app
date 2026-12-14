# Asset Onboarding and User Journey: Build Spec

Status: **binding spec** for branch `feature/asset-onboarding`. Later agents implement exactly what is written here; where this file is silent, follow `SPEC.md`, `docs/ARCHITECTURE.md` and the existing code. Any deviation must be written up in the agent's hand-off with its reason.

Product goal: a company (issuer) that holds a work order owed to it by another company (debtor) can get that work order validated, tokenized, sold at a discount and used as vault collateral, and every participant can walk the journey by hand in the UI, including every alternative branch (changes requested, reject, withdraw, dispute, cancel, late payment, grace, cure, default, liquidation).

All company names in this document, the seed data and the tests are fictitious.

---

## 0. Ground rules (apply to every agent)

1. **The existing 8-step demo must keep passing.** `e2e/run.sh` (fresh anvil, warp 700 s, `e2e/demo.spec.ts`, 10 tests) must pass unchanged. In particular:
   - existing contract addresses in `deployments/31337.json` must not change: every new deployment and every new seeding transaction is appended **after** step 9 of `Deploy.s.sol` (after the two `market.list` calls);
   - accounts 1 (A) and 2 (B) must still start with **0 USDC** and no KYC;
   - INV-ACME fair value after the 700 s warp must still be `988000`;
   - no new nav link may be named `Portfolio`, `Onboarding`, `Market`, `Vault` or `Admin`; the existing five keep their labels and hrefs;
   - no console errors on any page for a disconnected guest, Operator, A or B (the demo smoke test asserts zero console errors).
2. **Never weaken an existing check.** Existing contracts (`ComplianceRegistry`, `RWAFactory`, `RWAAssetToken`, `RiskEngine`, `DefiLendingVault`, `RWAMarketplace`, `MockUSDC`) are **not modified**. New behaviour lives in the new `AssetOnboarding` contract and in role grants.
3. **Chain time only.** Every deadline, tenor, due date, countdown and guard uses the latest block timestamp (`useChainTime()`), never `Date.now()`.
4. **No fake functionality.** Every disabled button shows its reason (tooltip and inline text). Every write goes through `useTx` / `useApproveAndSend` (pending, success with tx hash, decoded error). No silent `catch {}`.
5. **No secrets.** Anvil default keys and addresses are public test values and may appear only in local scripts, `Deploy.s.sol` under `block.chainid == 31337`, and e2e.
6. **Git:** stay on `feature/asset-onboarding`; commit only the files you own (section 9) with `git add <paths>`; every commit message ends with `Co-authored with Claude Code — AIVH AI Venture Holdings LLC`.

---

## 1. Roles and personas

### 1.1 Design decisions

- **Issuer is a status in `AssetOnboarding`, not an AccessControl role.** An issuer is a company that applied with a profile, was reviewed and can be suspended. That needs a lifecycle (`None, Pending, Approved, Rejected, Suspended`), a name, a profile document hash and an exposure counter, which a bare role cannot carry. `isActiveIssuer(a)` is the "role check". The existing `ISSUER_ROLE` on `RWAAssetToken` is unrelated (it is the mint right on one token) and on onboarded tokens it is renounced after the one-time mint.
- **Validator is `VALIDATOR_ROLE` on `AssetOnboarding`**, granted and revoked by the platform admin. Separation of duties is enforced on chain: an address cannot be both a validator and an issuer (either direction), and a validator can never claim an application where it is the issuer or the debtor.
- **Debtor is per application**, not a role: the wallet the issuer names as the company that owes the work order. Only that wallet can confirm, dispute and pay.
- **Platform admin does not review.** `DEFAULT_ADMIN_ROLE` manages issuers, validators, limits and cancellations but cannot approve or reject a work order unless it is also granted `VALIDATOR_ROLE` (the seed does not do that). The admin also cannot apply as an issuer.
- **`AssetOnboarding` is a privileged system contract.** It needs `DEFAULT_ADMIN_ROLE` on `RWAFactory` (the only gate on `createAsset`) and `RISK_ADMIN` on `RiskEngine` (to list the new token). Its code never exposes a generic call path, so these powers are used only inside `tokenize`.

### 1.2 Roles table

| # | Role / persona | Where it lives | Granted by | Can do | Can never do |
|---|---|---|---|---|---|
| R1 | Platform admin | `DEFAULT_ADMIN_ROLE` on `AssetOnboarding`, `ComplianceRegistry`, `RiskEngine`, `RWAFactory`, `DefiLendingVault`, every token | constructor (account 0) | approve / reject / suspend / reinstate issuers; set exposure limits and tenor bounds; set servicer; grant / revoke `VALIDATOR_ROLE` and the existing roles; cancel an Approved application; release a stuck review claim; trigger `tokenize`; pause / unpause onboarding | approve, reject or request changes on an application without `VALIDATOR_ROLE`; apply as issuer (`"admin cannot be issuer"`); confirm or pay for a debtor |
| R2 | Issuer (originator company) | `issuers[addr].status == Approved` in `AssetOnboarding` | applies itself (`applyAsIssuer`); admin approves | submit work orders; resubmit after change requests; withdraw before approval; trigger `tokenize` of its own Approved application; list its tokens on `RWAMarketplace`; redeem tokens at par after settlement | review any application; confirm its own work order as debtor (`"debtor is issuer"`); hold `VALIDATOR_ROLE`; submit while Pending / Rejected / Suspended; exceed its exposure limit; mint more than the face amount (cap = supply; `ISSUER_ROLE` is renounced) |
| R3 | Validator | `VALIDATOR_ROLE` on `AssetOnboarding` | admin `grantRole` | claim, release, request changes, approve (with risk params), reject applications | act on an application it did not claim; claim one where it is issuer or debtor; approve without debtor confirmation of the current terms; apply as issuer |
| R4 | Debtor | `applications[id].debtor` | the issuer names it at submission | confirm the exact current terms (`termsHash`); dispute with a reason; pay the face amount on or after the due date | confirm while not KYC-verified; respond twice to the same revision; pay before the due date or after default; act on someone else's work order |
| R5 | KYC admin | `KYC_ADMIN` on `ComplianceRegistry` (existing) | constructor / admin | `setKYC` for anyone | anything onboarding-specific |
| R6 | Risk admin | `RISK_ADMIN` on `RiskEngine` (existing) | constructor / admin | `setConfig` on any asset, including onboarded ones (e.g. raise PD when a debtor is late) | bypass `RiskEngine.setConfig` validation |
| R7 | Price feeder | `PRICE_FEEDER` on `RiskEngine` (existing) | constructor / admin | `setPrice` (commodity assets only; onboarded assets are cash-flow and ignore spot) | move more than 20% per push unless also risk admin |
| R8 | Operator / servicer | `OPERATOR_ROLE` on each token; for onboarded tokens granted to `AssetOnboarding.servicer()` at tokenize | admin (`setServicer`) | `enterGrace`, `cure`, `markDefaulted`, `fundSettlement`, `markSettled`, `distributeProfit` on the token | bypass token checks (`markDefaulted` only after `graceEndsAt`, `markSettled` only after maturity and fully funded) |
| R9 | `AssetOnboarding` (system contract) | `DEFAULT_ADMIN_ROLE` on `RWAFactory`, `RISK_ADMIN` on `RiskEngine`, `OPERATOR_ROLE` on each token it creates | `Deploy.s.sol` | inside `tokenize`: `createAsset`, `setConfig`, `mintAsset`, role hand-over; inside `payOrder`: `fundSettlement`, `cure`, `markSettled` | anything outside those two functions; mint after tokenize (`ISSUER_ROLE` renounced) |
| R10 | Investor | any KYC-verified wallet | self-attest / KYC admin | buy on the marketplace, hold, redeem at par after settlement | buy or receive tokens while unverified (token `_update`) |
| R11 | Lender | any KYC-verified wallet | same | `supply` / `withdraw` USDC in the vault | supply while unverified |
| R12 | Borrower | any KYC-verified wallet | same | post onboarded tokens as collateral and borrow USDC up to the validator-approved max LTV | borrow above max LTV; borrow while unverified |
| R13 | Liquidator | any wallet (KYC-verified to receive seized tokens) | same | `liquidate` an unhealthy position | liquidate a healthy one (`"healthy"`) |

---

## 2. Contract: `contracts/src/AssetOnboarding.sol`

### 2.1 Enums, structs, constants, storage

```solidity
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

contract AssetOnboarding is AccessControl, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    bytes32 public constant VALIDATOR_ROLE = keccak256("VALIDATOR_ROLE");

    uint256 public constant BPS = 10_000;
    uint256 public constant TOKENS_PER_USDC_UNIT = 1e12;   // 6dp USDC face -> 18dp token supply (1 token = 1 USDC face)
    uint256 public constant FACE_VALUE_PER_TOKEN = 1e6;    // USDC 6dp per 1e18 tokens
    uint256 public constant MAX_NAME_BYTES = 64;           // issuer company name, debtor name
    uint256 public constant MAX_REF_BYTES = 32;            // work-order reference
    uint256 public constant MAX_NOTE_BYTES = 280;          // reasons / notes

    // Validator risk-parameter policy bounds (inclusive). Stricter than RiskEngine's own checks.
    uint16 public constant PD_MIN = 1;          uint16 public constant PD_MAX = 5_000;
    uint16 public constant LGD_MIN = 1_000;     uint16 public constant LGD_MAX = 10_000;
    uint16 public constant RATE_MIN = 100;      uint16 public constant RATE_MAX = 5_000;
    uint16 public constant LTV_MIN = 1_000;     uint16 public constant LTV_MAX = 8_000;
    uint16 public constant LIQ_MAX = 9_000;     // and liqThreshold > maxLtv
    uint16 public constant BONUS_MIN = 100;     uint16 public constant BONUS_MAX = 1_500;

    enum IssuerStatus { None, Pending, Approved, Rejected, Suspended }
    enum AppState { None, Submitted, InReview, ChangesRequested, Approved, Rejected, Withdrawn, Cancelled, Tokenized, Repaid }
    enum DebtorStatus { Pending, Confirmed, Disputed }

    struct IssuerProfile {
        IssuerStatus status;
        uint64 appliedAt;
        uint64 decidedAt;
        bytes32 profileHash;     // sha256 of the uploaded company profile document
        uint256 exposure;        // USDC 6dp, sum of faceAmount of exposure-counting applications (2.4)
        uint256 limitOverride;   // USDC 6dp; 0 = use defaultExposureLimit
        string companyName;
    }

    struct RiskParams {
        uint16 pdBps; uint16 lgdBps; uint16 discountRateBps;
        uint16 maxLtvBps; uint16 liqThresholdBps; uint16 liqBonusBps;
    }

    struct SubmitParams {
        address debtor;
        string debtorName;       // 1..64 bytes
        string workOrderRef;     // 1..32 bytes, charset [A-Z0-9-_/.]
        uint256 faceAmount;      // USDC 6dp, > 0
        uint64 dueDate;          // unix seconds (chain time)
        bytes32 documentHash;    // sha256 of the work-order document (POST /api/documents)
    }

    struct Application {
        uint256 id;              // 1-based
        address issuer;
        address debtor;
        address validator;       // current claimer; 0 when unclaimed
        address approvedBy;      // validator that approved; 0 until Approved
        AppState state;
        DebtorStatus debtorStatus;
        uint32 revision;         // 1 on submit, +1 per resubmit
        uint64 dueDate;
        uint64 submittedAt;      // last (re)submission
        uint64 decidedAt;        // approve / reject / cancel / withdraw time
        uint64 tokenizedAt;
        uint64 repaidAt;
        uint256 faceAmount;
        bytes32 documentHash;
        bytes32 refKey;          // keccak256(abi.encode(debtor, workOrderRef))
        bytes32 debtorTermsHash; // termsHash the debtor confirmed; 0 if not confirmed for this revision
        RiskParams risk;         // set on approve
        address token;           // set on tokenize
        string workOrderRef;
        string debtorName;
    }

    IERC20 public immutable usdc;
    ComplianceRegistry public immutable registry;
    RiskEngine public immutable risk;
    RWAFactory public immutable factory;
    address public immutable platformAdmin;  // constructor `admin`; receives DEFAULT_ADMIN_ROLE on every onboarded token

    address public servicer;                 // receives OPERATOR_ROLE on every onboarded token
    uint64 public minTenor = 1 days;
    uint64 public maxTenor = 365 days;
    uint256 public defaultExposureLimit = 250_000e6;

    uint256 public applicationCount;
    mapping(uint256 => Application) internal _apps;
    mapping(address => IssuerProfile) internal _issuers;
    address[] public issuerList;             // every address that ever applied, in order
    mapping(bytes32 => uint256) public docHashOwner;   // documentHash -> app id reserving it (0 = free)
    mapping(bytes32 => uint256) public refKeyOwner;    // refKey -> app id reserving it (0 = free)
    mapping(address => uint256) public applicationIdByToken;

    constructor(address admin, address servicer_, address usdc_, address registry_, address risk_, address factory_);
    // grants DEFAULT_ADMIN_ROLE to admin; platformAdmin = admin; servicer = servicer_; stores immutables; require none is address(0): "zero address"
}
```

`via_ir` stays `false`. If a function hits "stack too deep", restructure internally (helper functions, emitting from a storage pointer) without changing any signature, event or revert string here. The deployed size must stay under the EIP-170 limit (24,576 bytes; check with `forge build --sizes`). If it does not, move the charset and risk-bound validation into an internal library first, then drop `getApplications`; never shorten revert strings.

### 2.2 Application state machine

```mermaid
stateDiagram-v2
  [*] --> Submitted: submitApplication (issuer)
  Submitted --> InReview: claimReview (validator)
  InReview --> Submitted: releaseReview (claimer or admin)
  InReview --> ChangesRequested: requestChanges(note) (claimer)
  ChangesRequested --> Submitted: resubmit(params, note) (issuer)  revision++, debtor -> Pending
  InReview --> Approved: approve(risk) (claimer; debtor Confirmed for current terms)
  InReview --> Rejected: reject(reason) (claimer)
  Submitted --> Withdrawn: withdraw (issuer)
  InReview --> Withdrawn: withdraw (issuer)
  ChangesRequested --> Withdrawn: withdraw (issuer)
  Approved --> Cancelled: cancel(reason) (admin)
  Approved --> Tokenized: tokenize (issuer or admin)
  Tokenized --> Repaid: payOrder (debtor, on/after due date, token Active or Grace)
  Rejected --> [*]
  Withdrawn --> [*]
  Cancelled --> [*]
  Repaid --> [*]
```

Debtor confirmation is a separate flag on the application, valid only for the revision it was given for:

```mermaid
stateDiagram-v2
  [*] --> Pending: submit / resubmit
  Pending --> Confirmed: confirmOrder(id, termsHash) (debtor, KYC-verified; state Submitted or InReview)
  Pending --> Disputed: disputeOrder(id, reason) (debtor; state Submitted or InReview)
  Confirmed --> Pending: resubmit (new revision)
  Disputed --> Pending: resubmit (new revision)
```

After `Tokenized` the economic lifecycle is the **existing token lifecycle** (`RWAAssetToken.Status`): `Active -> GracePeriod -> Active (cure) | Defaulted`, `Active -> Settled`. The UI derives a display stage (section 6.1) from `AppState`, the token status and chain time (Overdue = Tokenized, token Active, `now >= dueDate`).

**Decision: no validator override of debtor confirmation.** Debtor confirmation is the core fraud control of receivables finance (it proves the obligation exists and the amount is agreed). An override with a reason hash would turn a single validator into a single point of collusion or error. If the debtor does not respond or disputes, the validator requests changes or rejects; the issuer can withdraw. The confirmation is bound to `termsHash`, so the debtor confirms exactly the terms it saw and any resubmission invalidates it.

**Decision: confirm requires KYC, dispute does not.** Confirmation creates an obligation investors rely on, so the debtor must be identifiable. A dispute is protective (it only blocks approval), so it must not be blocked by an expired attestation.

**Decision: reservations.** `documentHash` and `refKey` are reserved from submission. They are released on `Withdrawn` and `Cancelled` (honest exits) and when a resubmission changes them. They stay reserved forever on `Rejected` (a rejected work order cannot be re-shopped to another validator), `Tokenized` and `Repaid`.

### 2.3 Functions

All `string` length checks are on `bytes(s).length`. "now" is `block.timestamp`.

```solidity
// ---------- views
function getApplication(uint256 id) external view returns (Application memory);           // reverts "unknown application" if id == 0 || id > applicationCount
function getApplications(uint256 fromId, uint256 toId) external view returns (Application[] memory); // inclusive, clamps toId to applicationCount, max 100 per call: "range too large"
function getIssuer(address issuer) external view returns (IssuerProfile memory);
function issuerCount() external view returns (uint256);
function isActiveIssuer(address a) external view returns (bool);                          // status == Approved
function exposureLimitOf(address issuer) public view returns (uint256);                   // limitOverride != 0 ? limitOverride : defaultExposureLimit
function termsHash(uint256 id) public view returns (bytes32);
//   keccak256(abi.encode(block.chainid, address(this), id, a.revision, a.issuer, a.debtor, a.faceAmount, a.dueDate, a.documentHash, a.refKey))
function refKeyOf(address debtor, string calldata workOrderRef) public pure returns (bytes32); // keccak256(abi.encode(debtor, workOrderRef))
function validateRiskParams(RiskParams calldata p) public pure;                            // reverts with the C-RISK strings below

// ---------- issuer onboarding
function applyAsIssuer(string calldata companyName, bytes32 profileHash) external whenNotPaused;
function approveIssuer(address issuer) external onlyRole(DEFAULT_ADMIN_ROLE);
function rejectIssuer(address issuer, string calldata reason) external onlyRole(DEFAULT_ADMIN_ROLE);
function suspendIssuer(address issuer, string calldata reason) external onlyRole(DEFAULT_ADMIN_ROLE);
function reinstateIssuer(address issuer) external onlyRole(DEFAULT_ADMIN_ROLE);
function setIssuerExposureLimit(address issuer, uint256 limit) external onlyRole(DEFAULT_ADMIN_ROLE); // 0 = use default
function setDefaultExposureLimit(uint256 limit) external onlyRole(DEFAULT_ADMIN_ROLE);              // > 0
function setTenorBounds(uint64 minTenor_, uint64 maxTenor_) external onlyRole(DEFAULT_ADMIN_ROLE);   // 0 < min <= max <= 3650 days
function setServicer(address servicer_) external onlyRole(DEFAULT_ADMIN_ROLE);                      // != 0; affects future tokenizations only
function pause() external onlyRole(DEFAULT_ADMIN_ROLE);
function unpause() external onlyRole(DEFAULT_ADMIN_ROLE);
function grantRole(bytes32 role, address account) public override onlyRole(getRoleAdmin(role));     // + C34 for VALIDATOR_ROLE

// ---------- issuer: applications
function submitApplication(SubmitParams calldata p) external whenNotPaused returns (uint256 id);
function resubmit(uint256 id, SubmitParams calldata p, string calldata note) external whenNotPaused;
function withdraw(uint256 id) external;                       // allowed while paused (exit path)

// ---------- debtor
function confirmOrder(uint256 id, bytes32 expectedTermsHash) external whenNotPaused;
function disputeOrder(uint256 id, string calldata reason) external;   // allowed while paused (protective)
function payOrder(uint256 id) external nonReentrant whenNotPaused;

// ---------- validator
function claimReview(uint256 id) external whenNotPaused onlyRole(VALIDATOR_ROLE);
function releaseReview(uint256 id) external;                  // claimer or admin; allowed while paused
function requestChanges(uint256 id, string calldata note) external whenNotPaused;
function approve(uint256 id, RiskParams calldata params) external whenNotPaused;
function reject(uint256 id, string calldata reason) external whenNotPaused;

// ---------- admin / issuer
function cancel(uint256 id, string calldata reason) external onlyRole(DEFAULT_ADMIN_ROLE);   // allowed while paused
function tokenize(uint256 id) external nonReentrant whenNotPaused returns (address token);
```

#### `applyAsIssuer(companyName, profileHash)`
Checks C01, C02, C03, C04, C05, C06. Effects: if status was `None`, push to `issuerList`; set `status = Pending`, `appliedAt = now`, `decidedAt = 0`, `profileHash`, `companyName` (exposure and limitOverride kept). Emit `IssuerApplied`.

#### `approveIssuer / rejectIssuer / suspendIssuer / reinstateIssuer`
| fn | from | to | extra checks |
|---|---|---|---|
| `approveIssuer` | Pending | Approved | C07 issuer KYC-verified now |
| `rejectIssuer` | Pending | Rejected | reason 1..280 bytes (C28) |
| `suspendIssuer` | Approved | Suspended | reason 1..280 bytes |
| `reinstateIssuer` | Suspended | Approved | C07 |
Wrong `from` reverts `"bad issuer status"`. Each sets `decidedAt = now` and emits `IssuerStatusChanged(issuer, newStatus, reason (empty for approve/reinstate), msg.sender)`. Suspension does not touch existing tokens or applications; it blocks the issuer's future actions (C08) and validator approval / tokenize of its applications.

#### `submitApplication(p)`
Checks, in this order: C09 (not paused), C08 (active issuer), C10 (issuer KYC), C11 debtor non-zero, C12 debtor != issuer, C13 debtorName length, C14 ref length and charset, C15 amount > 0, C16 exposure limit, C17/C18 tenor, C19 documentHash non-zero, C20 documentHash not reserved and not already in `RWAFactory.tokenByDocHash`, C21 refKey not reserved.
Effects: `id = ++applicationCount`; store all fields; `state = Submitted`, `debtorStatus = Pending`, `revision = 1`, `submittedAt = now`; reserve `docHashOwner[doc] = id`, `refKeyOwner[refKey] = id`; `issuer.exposure += faceAmount`. Emit `ApplicationSubmitted`.

#### `resubmit(id, p, note)`
C22 caller is the issuer, C23 state == ChangesRequested, C08, C10, note 1..280 bytes (C28), then all submit checks on `p` with reservation checks allowing the same id (`owner == 0 || owner == id`) and the exposure check computed as `exposure - old.faceAmount + p.faceAmount <= limit`.
Effects: release old reservations that changed; reserve new; adjust exposure; overwrite terms; `revision += 1`; `state = Submitted`; `validator = address(0)`; `debtorStatus = Pending`; `debtorTermsHash = 0`; `submittedAt = now`. Emit `ApplicationResubmitted`.

#### `withdraw(id)`
C22, state in {Submitted, InReview, ChangesRequested} else `"cannot withdraw"`. Effects: `state = Withdrawn`, `validator = 0`, `decidedAt = now`, release both reservations, `exposure -= faceAmount`. Emit `ApplicationWithdrawn`.

#### `confirmOrder(id, expectedTermsHash)`
C24 caller is debtor, C25 state in {Submitted, InReview}, C26 `debtorStatus == Pending`, C27 debtor KYC-verified, C29 `expectedTermsHash == termsHash(id)`. Effects: `debtorStatus = Confirmed`, `debtorTermsHash = expectedTermsHash`. Emit `DebtorConfirmed`.

#### `disputeOrder(id, reason)`
C24, C25, C26, reason 1..280 bytes. Effects: `debtorStatus = Disputed`. Emit `DebtorDisputed`. The application state does not change; approval is blocked (C32).

#### `claimReview(id)`
`onlyRole(VALIDATOR_ROLE)`, C09, state == Submitted (`"not claimable"`), C30 validator != issuer and != debtor, C08 applied to the application's issuer (`"issuer not active"`). Effects: `validator = msg.sender`, `state = InReview`. Emit `ReviewClaimed`.

#### `releaseReview(id)`
state == InReview (`"not in review"`), caller is `validator` or has `DEFAULT_ADMIN_ROLE` (`"not claimer"`). Effects: `state = Submitted`, `validator = 0`. Emit `ReviewReleased(id, previousValidator, msg.sender)`.

#### `requestChanges(id, note)`
C31 caller is current claimer and state == InReview, note 1..280. Effects: `state = ChangesRequested`, `validator = 0`. Emit `ChangesRequested`.

#### `approve(id, params)`
C09, C31, C08 (issuer still Approved), C32 `debtorStatus == Confirmed && debtorTermsHash == termsHash(id)` (`"debtor not confirmed"`), C33 `dueDate > now` (`"due date passed"`), C-RISK `validateRiskParams(params)`. Effects: `risk = params`, `approvedBy = msg.sender`, `state = Approved`, `decidedAt = now`. `validator` keeps the approver. Emit `ApplicationApproved`.

#### `reject(id, reason)`
C31, reason 1..280. Effects: `state = Rejected`, `decidedAt = now`, `exposure -= faceAmount`; reservations **kept**. Emit `ApplicationRejected`.

#### `cancel(id, reason)` (admin)
state == Approved (`"not approved"`), reason 1..280. Effects: `state = Cancelled`, `decidedAt = now`, release reservations, `exposure -= faceAmount`. Emit `ApplicationCancelled`.

#### `tokenize(id)`
C09, state == Approved (`"not approved"`), caller is issuer or has `DEFAULT_ADMIN_ROLE` (`"not issuer or admin"`), C08 issuer Approved, C10 issuer KYC-verified, C33 `dueDate > now`, C20b `factory.tokenByDocHash(documentHash) == 0`. Effects, all in this one transaction (state written first, external calls after, guarded by `nonReentrant`):

1. `state = Tokenized`, `tokenizedAt = now`.
2. `string memory symbol = string.concat("WO-", Strings.toString(id));` `string memory name = string.concat("Work Order ", a.workOrderRef);` Symbols are generated on chain so an issuer can never spoof an existing ticker such as `INV-ACME`.
3. `supply = faceAmount * TOKENS_PER_USDC_UNIT`.
4. `token = factory.createAsset(name, symbol, address(usdc), address(registry), address(this), supply, FACE_VALUE_PER_TOKEN, dueDate, documentHash)`. `AssetOnboarding` receives `DEFAULT_ADMIN_ROLE`, `ISSUER_ROLE`, `OPERATOR_ROLE` on the new token. `maxSupply == supply`.
5. `risk.setConfig(token, RiskEngine.Config({kind: CashFlow, listed: true, maxLtvBps, liqThresholdBps, liqBonusBps, discountRateBps, pdBps, lgdBps, maxPriceAge: 0}))` from the approved params. This is what makes the asset usable everywhere: `DefiLendingVault.depositCollateralAndBorrow` only requires `config.listed`, and `RWAMarketplace.buy` calls `risk.fairValue`, which reverts `"not listed"` otherwise. Neither the vault nor the marketplace has any other allow-list, so nothing else is needed.
6. `RWAAssetToken(token).mintAsset(a.issuer, supply)`. The token's `_update` re-checks that the issuer is verified.
7. Role hand-over on the token: `grantRole(OPERATOR_ROLE, servicer)`, `grantRole(DEFAULT_ADMIN_ROLE, <platform admin>)` (`platformAdmin`), `renounceRole(ISSUER_ROLE, address(this))`, `renounceRole(DEFAULT_ADMIN_ROLE, address(this))`. `AssetOnboarding` keeps `OPERATOR_ROLE` only (needed by `payOrder`).
8. `a.token = token`, `applicationIdByToken[token] = id`.
9. Emit `ApplicationTokenized(id, token, issuer, supply, symbol)`.

Listing on the marketplace is a separate, existing call by the issuer (`approve` then `RWAMarketplace.list`), because price and quantity are the issuer's commercial decision.

#### `payOrder(id)`
`nonReentrant`, C09, C24 caller is debtor, state == Tokenized (`"not payable"`), C35 `now >= dueDate` (`"not due yet"`), token status: `Defaulted` reverts `"asset defaulted"`, `Settled` reverts `"already settled"`. Effects (checks-effects-interactions):

1. `state = Repaid`, `repaidAt = now`, `exposure -= faceAmount`.
2. `usdc.safeTransferFrom(debtor, address(this), faceAmount)` (debtor must have approved `AssetOnboarding`).
3. `usdc.forceApprove(token, faceAmount)`; `token.fundSettlement(faceAmount)`.
4. If token status is `GracePeriod`: `token.cure()` (`curedFromGrace = true`).
5. `token.markSettled()` (succeeds: `now >= maturity == dueDate` and pool >= supply x face / 1e18 == faceAmount).
6. Emit `OrderPaid(id, debtor, token, faceAmount, curedFromGrace)`.

After this every holder can `redeem` at par and borrowers can `settleCollateral` through the vault (existing functions). `AssetOnboarding` never keeps a USDC balance between transactions (invariant I4).

**Known limitation (document in UI):** `Defaulted` is terminal in the existing token, so a debtor cannot pay after default and there is no recovery distribution. Early payment before the due date is not supported because `markSettled` requires maturity.

### 2.4 Exposure accounting

`issuer.exposure` counts `faceAmount` of applications in `Submitted, InReview, ChangesRequested, Approved, Tokenized`. It is decreased on `Withdrawn, Rejected, Cancelled, Repaid`. A defaulted, unpaid work order stays in exposure (it is a real loss and should limit the issuer). The limit is checked at submit and resubmit only; lowering the limit later does not invalidate existing applications.

### 2.5 Deployment and role grants (`contracts/script/Deploy.s.sol`)

Append after the existing step 9 (after `d.market.list(address(d.gold), ...)`) and before `vm.stopBroadcast()`:

```solidity
// 11. Asset onboarding (appended; existing addresses unchanged)
d.onboarding = new AssetOnboarding(admin, admin, address(d.usdc), address(d.registry), address(d.risk), address(d.factory));
d.factory.grantRole(d.factory.DEFAULT_ADMIN_ROLE(), address(d.onboarding)); // createAsset gate
d.risk.grantRole(d.risk.RISK_ADMIN(), address(d.onboarding));               // list new tokens

// 12. Local demo personas (anvil default accounts 3, 4, 5; public test addresses)
if (block.chainid == 31337) {
    address issuerCo = 0x90F79bf6EB2c4f870365E785982E1f101E93b906;   // account 3: Harbor Metalworks Ltd
    address debtorCo = 0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65;   // account 4: Summit Construction Co
    address validator = 0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc;  // account 5: validator
    d.onboarding.grantRole(d.onboarding.VALIDATOR_ROLE(), validator);
    d.usdc.mint(issuerCo, 10_000e6);
    d.usdc.mint(debtorCo, 100_000e6);
    d.usdc.mint(validator, 1_000e6);
} else {
    address v = vm.envOr("VALIDATOR_ADDRESS", address(0));
    if (v != address(0)) d.onboarding.grantRole(d.onboarding.VALIDATOR_ROLE(), v);
}
```

- Add `AssetOnboarding onboarding;` as the **last** field of `Deployed`, and `vm.serializeAddress(k, "AssetOnboarding", address(d.onboarding))` to `_write` (the existing `deployBlock` is used as the log start for onboarding events too).
- Do **not** pre-KYC, pre-approve or pre-submit anything for accounts 3, 4, 5: the human walks the full journey. Accounts 1 and 2 receive nothing new.
- `scripts/export-abis.sh`: add `AssetOnboarding` to `NAMES` (exports `assetOnboardingAbi` from `web/src/abi/AssetOnboarding.ts`).
- `scripts/dev-up.sh`: no behavioural change beyond what `Deploy.s.sol` does; it should run `scripts/export-abis.sh` only if it already does (it does not today; keep it that way, `docs/DEMO.md` tells the human to run it).
- The contracts agent records the resulting deterministic `AssetOnboarding` address in its hand-off and verifies the 8 existing addresses are byte-identical to the current `deployments/31337.json`.

---

## 3. Checks and blocking points

Revert strings are exact. UI messages are what the disabled button / inline alert shows (the UI evaluates the same condition before sending; `useTx` also estimates gas first, so any check the UI missed surfaces as the decoded revert string without a wallet prompt).

| ID | Condition (must hold) | Function(s) | Who it blocks | Revert string | UI message |
|---|---|---|---|---|---|
| C01 | caller KYC-verified (`registry.isVerified`) | `applyAsIssuer` | unverified company | `"not verified"` | "Verify your wallet on the Onboarding tab before applying." |
| C02 | caller has no `VALIDATOR_ROLE` | `applyAsIssuer` | validators | `"validator cannot be issuer"` | "Validators cannot be issuers (separation of duties)." |
| C03 | caller has no `DEFAULT_ADMIN_ROLE` | `applyAsIssuer` | platform admin | `"admin cannot be issuer"` | "The platform admin cannot be an issuer." |
| C04 | issuer status is `None` or `Rejected` | `applyAsIssuer` | Pending / Approved / Suspended issuers | `"already applied"` | "Your issuer application is <status>." |
| C05 | `companyName` 1..64 bytes | `applyAsIssuer` | issuer | `"bad name"` | "Company name is required (max 64 characters)." |
| C06 | `profileHash != 0` | `applyAsIssuer` | issuer | `"missing document"` | "Upload your company profile document first." |
| C07 | issuer KYC-verified at decision time | `approveIssuer`, `reinstateIssuer` | admin | `"issuer not verified"` | "Applicant's KYC is missing or expired." |
| C08 | issuer status `Approved` | `submitApplication`, `resubmit`, `claimReview`, `approve`, `tokenize` | Pending / Rejected / Suspended issuers and validators/admin acting on their apps | `"issuer not active"` | "Issuer is <status>; work orders are blocked." |
| C09 | onboarding not paused | all except `withdraw`, `disputeOrder`, `releaseReview`, `cancel`, admin setters | everyone | `"EnforcedPause()"` (OZ custom error) | "Onboarding is paused by the platform admin." |
| C10 | issuer KYC-verified | `submitApplication`, `resubmit`, `tokenize` | issuer with expired KYC | `"not verified"` (submit/resubmit), `"issuer not verified"` (tokenize) | "Issuer KYC expired: renew on the Onboarding tab." |
| C11 | `debtor != address(0)` | submit, resubmit | issuer | `"bad debtor"` | "Enter the debtor's wallet address." |
| C12 | `debtor != issuer` | submit, resubmit | issuer | `"debtor is issuer"` | "The debtor must be a different company wallet." |
| C13 | `debtorName` 1..64 bytes | submit, resubmit | issuer | `"bad name"` | "Debtor company name is required (max 64 characters)." |
| C14 | `workOrderRef` 1..32 bytes, every byte in `A-Z 0-9 - _ / .` | submit, resubmit | issuer | `"bad reference"` | "Reference: 1-32 characters, A-Z 0-9 - _ / . (auto-uppercased)." |
| C15 | `faceAmount > 0` | submit, resubmit | issuer | `"zero amount"` | "Amount must be greater than 0." |
| C16 | `exposure (+ delta) <= exposureLimitOf(issuer)` | submit, resubmit | issuer | `"exposure limit"` | "Exceeds your exposure limit: <used> of <limit> used." |
| C17 | `dueDate >= now + minTenor` | submit, resubmit | issuer | `"due date too soon"` | "Due date must be at least <minTenor> from now (chain time)." |
| C18 | `dueDate <= now + maxTenor` | submit, resubmit | issuer | `"due date too far"` | "Due date must be within <maxTenor> (chain time)." |
| C19 | `documentHash != 0` | submit, resubmit | issuer | `"missing document"` | "Upload the work-order document first." |
| C20 | `docHashOwner[doc] == 0` (or `== id` on resubmit) | submit, resubmit | duplicate documents | `"document in use"` | "This document is already attached to application #<n>." |
| C20b | `factory.tokenByDocHash(doc) == 0` | submit, resubmit, tokenize | documents already tokenized | `"document already tokenized"` | "This document has already been tokenized." |
| C21 | `refKeyOwner[keccak256(abi.encode(debtor, ref))] == 0` (or `== id`) | submit, resubmit | duplicate work-order reference for the same debtor | `"reference in use"` | "Work order <ref> for this debtor already exists (#<n>)." |
| C22 | `msg.sender == app.issuer` | `resubmit`, `withdraw` | anyone else | `"not issuer"` | "Only the issuer can do this." |
| C23 | state `ChangesRequested` | `resubmit` | issuer | `"not awaiting changes"` | "Resubmission is only possible after a change request." |
| C24 | `msg.sender == app.debtor` | `confirmOrder`, `disputeOrder`, `payOrder` | anyone else | `"not debtor"` | "Only the debtor wallet <addr> can do this." |
| C25 | state `Submitted` or `InReview` | `confirmOrder`, `disputeOrder` | debtor | `"not open"` | "This work order is no longer open for confirmation." |
| C26 | `debtorStatus == Pending` | `confirmOrder`, `disputeOrder` | debtor | `"already responded"` | "You already <confirmed/disputed> revision <n>." |
| C27 | debtor KYC-verified | `confirmOrder` | debtor | `"debtor not verified"` | "Verify your wallet on the Onboarding tab to confirm." |
| C28 | note / reason 1..280 bytes | `rejectIssuer`, `suspendIssuer`, `resubmit`, `disputeOrder`, `requestChanges`, `reject`, `cancel` | caller | `"bad note"` | "A reason is required (max 280 characters). Do not include confidential data: notes are public on chain." |
| C29 | `expectedTermsHash == termsHash(id)` | `confirmOrder` | debtor confirming stale terms | `"terms changed"` | "The terms changed since you loaded them; reload and review again." |
| C30 | `msg.sender != issuer && msg.sender != debtor` | `claimReview` | conflicted validator | `"conflict of interest"` | "You are the issuer or debtor on this work order." |
| C31 | `msg.sender == app.validator && state == InReview` | `requestChanges`, `approve`, `reject` | non-claimers | `"not claimer"` (wrong caller), `"not in review"` (wrong state) | "Claim this application first" / "Claimed by <addr>." |
| C32 | `debtorStatus == Confirmed && debtorTermsHash == termsHash(id)` | `approve` | validator | `"debtor not confirmed"` | "Waiting for the debtor to confirm revision <n>" / "Debtor disputed: <reason>." |
| C33 | `dueDate > now` | `approve`, `tokenize` | validator, issuer, admin | `"due date passed"` | "The due date has passed; request changes or reject." |
| C34 | granting `VALIDATOR_ROLE`: target issuer status is `None` or `Rejected` | `grantRole` | admin | `"issuer cannot be validator"` | "This address is an issuer and cannot be a validator." |
| C35 | `now >= dueDate` | `payOrder` | early payer | `"not due yet"` | "Payable from <dueDate> (in <countdown>, chain time)." |
| C36 | token status not `Defaulted` | `payOrder` | late payer after default | `"asset defaulted"` | "The asset was marked defaulted; on-chain payment is closed." |
| C37 | token status not `Settled` | `payOrder` | debtor | `"already settled"` | "Already settled." |
| C38 | debtor USDC balance and allowance >= faceAmount | `payOrder` | debtor | `ERC20InsufficientBalance` / `ERC20InsufficientAllowance` (OZ custom errors) | "You need <amount> USDC (balance <bal>)." (approval is sent automatically) |
| C39 | state checks: `claimReview` needs `Submitted` -> `"not claimable"`; `releaseReview` needs `InReview` -> `"not in review"`; `withdraw` -> `"cannot withdraw"`; `cancel`, `tokenize` need `Approved` -> `"not approved"`; `payOrder` needs `Tokenized` -> `"not payable"`; issuer admin fns -> `"bad issuer status"` | as listed | everyone | as listed | "Not available while the application is <state>." |
| C40 | `msg.sender == app.validator \|\| hasRole(DEFAULT_ADMIN_ROLE)` | `releaseReview` | others | `"not claimer"` | "Only the claimer or an admin can release." |
| C41 | caller is issuer or admin | `tokenize` | others | `"not issuer or admin"` | "Only the issuer or the platform admin can tokenize." |
| C42 | id in `1..applicationCount` | every id-taking fn and `getApplication` | everyone | `"unknown application"` | "Application not found." |
| C43 | `0 < min <= max <= 3650 days` | `setTenorBounds` | admin | `"bad tenor bounds"` | "Min tenor must be > 0 and <= max tenor (max 10 years)." |
| C44 | limit > 0 | `setDefaultExposureLimit` | admin | `"zero limit"` | "Default limit must be greater than 0." |
| C45 | address != 0 | `setServicer`, constructor | admin | `"zero address"` | "Enter a valid address." |
| C46 | `nonReentrant` on `tokenize` and `payOrder` (USDC and token calls); state written before external calls | `tokenize`, `payOrder` | re-entrant callers | `"ReentrancyGuardReentrantCall()"` | n/a |
| C-RISK | `PD_MIN<=pd<=PD_MAX` `"bad PD"`; `LGD_MIN<=lgd<=LGD_MAX` `"bad LGD"`; `RATE_MIN<=rate<=RATE_MAX` `"bad rate"`; `LTV_MIN<=maxLtv<=LTV_MAX` `"bad LTV"`; `maxLtv<liqThreshold<=LIQ_MAX` `"bad threshold"`; `BONUS_MIN<=bonus<=BONUS_MAX` `"bad bonus"`; `liqThreshold*(BPS+bonus) < BPS*BPS` `"bonus unpayable"` | `approve`, `validateRiskParams` | validator | as listed | Inline under each field, e.g. "PD must be 0.01%-50%". Approve stays disabled until all pass. |

Existing checks that still apply downstream (unchanged): token `"recipient not verified"` / `"sender not verified"` on every transfer, marketplace `"not verified"` on `list`, vault `"not verified"`, `"exceeds max LTV"`, `"insufficient liquidity"`, `"healthy"`, token `"grace running"`, `"not matured"`, `"underfunded"`, `"not settled"`.

---

## 4. Events

### 4.1 New events (`AssetOnboarding`)

```solidity
event IssuerApplied(address indexed issuer, string companyName, bytes32 profileHash);
event IssuerStatusChanged(address indexed issuer, IssuerStatus status, string reason, address indexed by);
event IssuerExposureLimitSet(address indexed issuer, uint256 limit);
event DefaultExposureLimitSet(uint256 limit);
event TenorBoundsSet(uint64 minTenor, uint64 maxTenor);
event ServicerSet(address indexed servicer);

event ApplicationSubmitted(uint256 indexed id, address indexed issuer, address indexed debtor,
    uint256 faceAmount, uint64 dueDate, bytes32 documentHash, string workOrderRef, string debtorName);
event ApplicationResubmitted(uint256 indexed id, address indexed issuer, address indexed debtor,
    uint32 revision, uint256 faceAmount, uint64 dueDate, bytes32 documentHash, string note);
event DebtorConfirmed(uint256 indexed id, address indexed debtor, uint32 revision, bytes32 termsHash);
event DebtorDisputed(uint256 indexed id, address indexed debtor, uint32 revision, string reason);
event ReviewClaimed(uint256 indexed id, address indexed validator);
event ReviewReleased(uint256 indexed id, address indexed validator, address indexed by);
event ChangesRequested(uint256 indexed id, address indexed validator, string note);
event ApplicationApproved(uint256 indexed id, address indexed validator, RiskParams params);
event ApplicationRejected(uint256 indexed id, address indexed validator, string reason);
event ApplicationWithdrawn(uint256 indexed id, address indexed issuer);
event ApplicationCancelled(uint256 indexed id, address indexed admin, string reason);
event ApplicationTokenized(uint256 indexed id, address indexed token, address indexed issuer, uint256 supply, string symbol);
event OrderPaid(uint256 indexed id, address indexed debtor, address indexed token, uint256 amount, bool curedFromGrace);
```

Notes and reasons are emitted as plain text (not hashes) so the timeline is readable without an off-chain database. The UI warns that they are public.

Plus inherited: `RoleGranted`, `RoleRevoked`, `Paused`, `Unpaused`.

### 4.2 Existing events joined into the journey

| Contract | Event | Filter | Timeline label |
|---|---|---|---|
| `RWAFactory` | `AssetCreated(token, documentHash, symbol)` | token = app.token | "Token WO-<id> created" (same tx as Tokenized; shown merged) |
| `RiskEngine` | `ConfigSet(asset, cfg)` | asset = app.token | "Risk params set: PD x%, LGD y%" (first) / "Risk re-rated: PD x%" (later) |
| token | `Transfer(0x0, issuer, supply)` | token | merged into Tokenized ("Minted N to issuer") |
| token | `StatusChanged(status, graceEndsAt)` | token | "Entered grace (ends <t>)", "Cured", "Defaulted", "Settled" |
| token | `Redeemed(holder, tokens, usdcPaid)` | token | "<holder> redeemed N for $X" |
| `RWAMarketplace` | `Listed(id, seller, asset, ...)` | asset = token | "Listed N at $p by <seller>" |
| `RWAMarketplace` | `Filled(id, buyer, amount, usdcPaid, fairValueAtFill)` | listing ids of that asset | "<buyer> bought N for $X (fair $f)" |
| `RWAMarketplace` | `Cancelled(id)` | listing ids of that asset | "Listing #n cancelled" |
| `DefiLendingVault` | `Borrowed(asset, user, ...)`, `Repaid`, `AutoRepaid`, `Liquidated`, `BadDebt`, `CollateralSettled` | asset = token | "<user> borrowed $X against N", "<liquidator> liquidated <user>", ... |

### 4.3 How the UI consumes events

- **Source:** `getLogs` from `deployment.deployBlock`, chunked (reuse the `CHUNK`/`PARALLEL` approach of `use-activity.ts`), polled every `POLL_MS * 2`, merged with block timestamps (chain time). Indexed topics used for server-side filtering: `id` (per-application timeline), `issuer` / `debtor` / `validator` (personal notifications), `token` / `asset` (post-tokenization).
- **Per-application timeline** (`useApplicationTimeline(id)`): ordered by `(blockNumber, logIndex)`; each entry has actor address + persona label, action label, optional note text, tx hash link, chain timestamp.
- **Notifications** (`useNotifications()`), for the connected wallet:

| Recipient | Triggering events |
|---|---|
| Issuer (`issuer` topic) | `IssuerStatusChanged`, `DebtorConfirmed`, `DebtorDisputed`, `ReviewClaimed`, `ChangesRequested`, `ApplicationApproved`, `ApplicationRejected`, `ApplicationCancelled`, `ApplicationTokenized`, `Filled` on its listings, `OrderPaid` |
| Debtor (`debtor` topic) | `ApplicationSubmitted`, `ApplicationResubmitted` (action needed), `ApplicationApproved`, `ApplicationTokenized`, derived "due now" (chain time >= dueDate and state Tokenized), `StatusChanged` to Grace |
| Validator (`VALIDATOR_ROLE`) | `ApplicationSubmitted`, `ApplicationResubmitted` (queue), `DebtorConfirmed` / `DebtorDisputed` on apps it claimed, `ApplicationWithdrawn` on apps it claimed, `ReviewReleased` by admin |
| Admin | `IssuerApplied`, `ApplicationApproved` (ready to tokenize), derived "overdue" (Tokenized, token Active, now >= dueDate) |

  Read state is a per-viewer convenience: `localStorage["rwa:notif:<chainId>:<address>"] = lastSeenBlock`, every access wrapped in try/catch; the list still renders (all unread) when storage is unavailable.

---

## 5. Off-chain documents (demo storage)

**Demo storage only.** Production: IPFS or S3 with access control (signed URLs, per-tenant authorization), malware scanning and retention policy. The demo API has no authentication: anyone who knows a hash can download the file. Show this as a notice under every upload control.

### 5.1 `POST /api/documents` (`web/src/app/api/documents/route.ts`)
- `export const runtime = "nodejs"; export const dynamic = "force-dynamic";`
- Reject `content-length` header > 5 MiB + 64 KiB with **413** before parsing.
- Parse `await req.formData()`; field name `file`; must be a `File`; else **400** `{ error: "file field required" }`.
- Size: `file.size` 1..5,242,880 bytes else **413** `{ error: "max 5 MB" }`.
- Type: allow only `application/pdf`, `image/png`, `image/jpeg`. Verify **magic bytes**, not only the declared type: PDF `25 50 44 46 2D` (`%PDF-`), PNG `89 50 4E 47 0D 0A 1A 0A`, JPEG `FF D8 FF`. Declared type and magic must agree, else **415** `{ error: "only PDF, PNG or JPEG" }`.
- `sha256` over the bytes (Node `crypto.createHash("sha256")`), hex lowercase. Extension from the detected type only: `pdf | png | jpg`.
- Path: `path.join(process.env.DOCUMENT_STORE_DIR ?? path.join(process.cwd(), ".data", "documents"), `${hex}.${ext}`)`. Filename derived **only** from the hash; never from user input. `mkdir -p` (recursive). If the file already exists, do not rewrite (idempotent). Write with `flag: "wx"` to a temp name then rename.
- **200** `{ hash: "0x<64 hex>", size, contentType, existed: boolean }`.
- Errors: 4xx as above; 500 `{ error: "storage failed" }` with a server log line containing only the error code (no file content, no client IP).
- `web/.data/` is git-ignored (add `/.data/` to `web/.gitignore` and `web/.data/` to the root `.gitignore`). Add `DOCUMENT_STORE_DIR=` (empty placeholder) to `web/.env.example` (create it if missing) with a comment.

### 5.2 `GET /api/documents/[hash]` (`web/src/app/api/documents/[hash]/route.ts`)
- Normalize to lowercase; must match `/^0x[0-9a-f]{64}$/` else **400** `{ error: "bad hash" }`.
- Look for `<hex>.pdf`, `.png`, `.jpg` in that order; none -> **404** `{ error: "not found" }`.
- **200** body = file bytes; headers: `Content-Type` from the extension, `Content-Disposition: inline; filename="<hex>.<ext>"`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, max-age=31536000, immutable`, `Content-Length`.

### 5.3 Client contract
- On-chain fields store the **sha256** as `bytes32` (`profileHash`, `documentHash`).
- `useDocumentUpload()` checks type and size in the browser first, computes sha256 locally with `crypto.subtle.digest`, uploads, and fails if the server hash differs ("Upload integrity check failed").
- `useDocumentVerification(hash)` downloads the file, recomputes sha256 and returns `"match" | "mismatch" | "missing" | "error"`; the review screen shows the result next to the document link.

---

## 6. Frontend

Style: keep the existing look (dark, emerald accent, `Card`, `Badge`, `Table`, `Tabs`, `Dialog`, `Tooltip` from `components/ui`, `section` + `h1` + muted subtitle, `ConnectGate`). shadcn `base-nova` on `@base-ui/react`: use the `render` prop, never `asChild`. Every page has `export const metadata = { title: "<Page> · RWA Vault" }` in its `page.tsx` and exactly one `h1`. Amounts via `lib/format.ts`. Addresses via `shortAddr` plus a copy button, and the persona label from `lib/demo-wallets.ts` when on 31337.

Every action button follows one pattern: `const g = guards.<action>(app, ctx); <Button disabled={!g.ok || isPending}>` with the reason rendered both in a `Tooltip` and as `text-xs text-muted-foreground` under the button when disabled. Toast labels are exactly the "Tx label" values below (e2e relies on them).

Stable test hooks: application cards and rows carry `data-testid="app-<id>"`; the state badge inside carries `data-testid="app-state"` with the `AppState` name as text; the debtor badge `data-testid="debtor-status"`.

### 6.1 Display stage (shared, `lib/onboarding.ts`)

`displayStage(app, tokenStatus, now)` returns one of: `Submitted`, `In review`, `Changes requested`, `Approved`, `Rejected`, `Withdrawn`, `Cancelled`, `Tokenized`, `Overdue` (Tokenized, token Active, now >= dueDate), `Grace`, `Defaulted`, `Repaid`. Badge colors: neutral (Submitted, In review), amber (Changes requested, Overdue, Grace), emerald (Approved, Tokenized, Repaid), red (Rejected, Defaulted), muted (Withdrawn, Cancelled).

### 6.2 Navigation (`components/nav.tsx`)

Order: Portfolio, Onboarding, Market, Vault, **Issuer, Review, Debtor, Journey**, Admin. Visibility (all after `useMounted()`; disconnected sees only the original public four):

| Tab | Visible when |
|---|---|
| Issuer `/issuer` | connected and `issuerStatus !== "None"` (new companies reach `/issuer` from Journey's "Apply as issuer" link) |
| Review `/review` | connected and (`isValidator` or `isOnboardingAdmin`) |
| Debtor `/debtor` | connected and `debtorApplicationCount > 0` |
| Journey `/journey` | connected (always) |
| Admin `/admin` | unchanged rule, plus `isOnboardingAdmin` |

If `AssetOnboarding` is not in the active deployment (e.g. 84532 without it), Issuer / Review / Debtor are hidden and Journey shows "Asset onboarding is not deployed on this network".

A notifications bell in `site-header.tsx` (left of the KYC badge, connected only) shows `unreadCount` and a popover list; each item links to `/journey/<id>`. "Mark all read" button.

### 6.3 `/issuer` (issuer agent)

Sections:

**A. Issuer profile card.** Shows status badge, company name, profile document link, exposure `used / limit` progress bar, applied/decided dates, latest status reason.

| Button | Tx label | Enabled when | Disabled reason |
|---|---|---|---|
| Upload profile document (file input) | n/a (HTTP) | connected | "Connect a wallet." |
| **Apply as issuer** (`applyAsIssuer`) | `Apply as issuer` | C01-C06 pass (name entered, document uploaded) | C01-C06 UI messages |

When status is Pending: "Waiting for platform admin approval." Rejected: reason + form to re-apply. Suspended: red alert with reason, all write actions below disabled with C08 message.

**B. New work order form** (visible when status Approved).
Fields: Debtor company name (text, max 64); Debtor wallet (address, checksummed; inline errors for invalid / equals your address); Work-order reference (auto-uppercase, charset filter, max 32); Face amount USDC (`parseUsdc`); **Due in (days)** integer input with min `ceil(minTenor/86400)` and max `floor((maxTenor - 3600)/86400)`, showing the resulting due date computed as `chainNow + days*86400 + 3600` (the extra hour absorbs anvil's next-block timestamp drift; label "Due <date> (chain time)"); Document upload (pdf/png/jpg, 5 MB) showing sha256 and "Uploaded" state.
Live checks shown inline: exposure after this order vs limit (C16), uniqueness lookups `docHashOwner(hash)`, `refKeyOwner(refKeyOf(debtor, ref))`, `factory.tokenByDocHash(hash)` (C20, C20b, C21).

| Button | Tx label | Enabled when | Disabled reason |
|---|---|---|---|
| **Submit work order** | `Submit work order` | all C08-C21 pass | first failing check's UI message |

**C. My applications** (cards, newest first, filter chips by stage). Each card: `WO ref`, debtor name + address, amount, due date + countdown (chain time), revision, stage badge, debtor status badge, validator, compact timeline (last 3 events, "View journey" link to `/journey/<id>`), last validator note highlighted when ChangesRequested.

| Button | Tx label | Enabled when | Disabled reason |
|---|---|---|---|
| **Respond to changes** (opens prefilled form dialog with note field) -> **Resubmit** | `Resubmit application` | C23, C08, C10 + submit checks, note 1..280 | C-messages |
| **Withdraw** (confirm dialog) | `Withdraw application` | state in Submitted/InReview/ChangesRequested | "Approved applications can only be cancelled by the platform admin." / terminal: "Application is <state>." |
| **Tokenize** | `Tokenize` | state Approved, C08, C10, C33, not paused | C-messages |

**D. My tokens** (applications in Tokenized/Repaid): token symbol + address, supply, my balance, fair value, token status, settlement state.

| Button | Tx label | Enabled when | Disabled reason |
|---|---|---|---|
| **List on marketplace** (amount, price per token in USDC, live "discount to fair value" and "discount to face") | `Approve WO-<id> (1/2)` then `List on marketplace (2/2)` via `useCreateListing` | KYC-verified, amount > 0 and <= balance, price > 0, token Active or Grace | "Verify your wallet", "Amount exceeds your balance", "Enter a price", "Token is <status>" |
| **Cancel listing** | `Cancel listing` | own live listing | n/a |
| **Redeem at par** | `Redeem WO-<id>` | token Settled and balance > 0 | "Available after the debtor pays and the token settles." |

Fills table per listing from `useSellerListings(address)`: buyer, amount, USDC received, fair value at fill, tx link, time.

### 6.4 `/review` (review agent)

Tabs: **Queue** (Submitted), **Mine** (InReview claimed by me), **All** (every state, read-only), with a count on each. Admin without `VALIDATOR_ROLE` sees the page read-only plus a "Release claim" button.

Queue/Mine row: id, ref, issuer company + address, debtor name + address, amount, due date, debtor status, revision, age (chain time), conflict flag ("You are issuer/debtor", row action disabled).

Detail panel (`/review?app=<id>`):
- Document: link `/api/documents/<hash>` (opens new tab), sha256, verification badge from `useDocumentVerification` ("Hash matches on-chain record" / "MISMATCH" / "File missing from demo storage").
- Debtor confirmation: Pending / Confirmed (revision, tx link) / Disputed (reason).
- Issuer: status, exposure `used / limit`, count of past applications by state, issuer profile document link.
- Timeline (same component as Journey, from `onboarding-shared`).
- **Risk parameter form** (percent inputs mapped to bps): PD (default 3.00%), LGD (60.00%), Discount rate (12.00%), Max LTV (70.00%), Liquidation threshold (80.00%), Liquidation bonus (5.00%). Inline bound errors (C-RISK). **Live preview** with `cashFlowFairValue` (lib/risk.ts) at chain now: fair value per token, discount to face, value of the whole order, max borrow per 1,000 tokens, liquidation threshold check `liq x (1 + bonus) < 100%`.

| Button | Tx label | Enabled when | Disabled reason |
|---|---|---|---|
| **Claim** | `Claim review` | validator, state Submitted, C30, C08, not paused | "Only validators can claim", C30/C08/C09 messages |
| **Release** | `Release review` | claimer or admin, InReview | C40 |
| **Approve** | `Approve application` | claimer, InReview, C32, C33, C08, C-RISK all pass | C31/C32/C33/C08/C-RISK messages |
| **Request changes** (note dialog) | `Request changes` | claimer, InReview, note 1..280 | C31, C28 |
| **Reject** (reason dialog, destructive) | `Reject application` | claimer, InReview, reason 1..280 | C31, C28 |

### 6.5 `/debtor` (debtor-market agent)

List of applications where `debtor == connected`, newest first. Card: issuer company + address, ref, amount, due date + countdown, revision, stage, my response, document link + verification badge, issuer's resubmission note if any.

| Button | Tx label | Enabled when | Disabled reason |
|---|---|---|---|
| **Confirm work order** (dialog shows the exact terms: amount, due date, ref, document hash, revision; sends `confirmOrder(id, termsHash(id))` read at dialog open) | `Confirm work order` | C24-C27, not paused | C25/C26/C27/C09 messages |
| **Dispute** (reason dialog) | `Dispute work order` | C24-C26 | C25/C26 messages |
| **Pay <amount> USDC** (`useApproveAndSend`: approve USDC to `AssetOnboarding`, then `payOrder`) | `Approve USDC (1/2)` then `Pay work order (2/2)` | state Tokenized, C35-C38, not paused | "Payable from <date> (in <countdown>)", C36/C37, "You need <amount> USDC (balance <bal>)" |

Status block after payment: "Paid on <date>, token settled; holders can redeem at par."

### 6.6 `/journey` and `/journey/[id]` (journey-admin agent)

**`/journey`**
- **Acting as** panel (top, sticky on desktop): connected address, persona label (demo wallets on 31337), KYC status + expiry, USDC balance, chips for every role held: Platform admin, KYC admin, Risk admin, Price feeder, Operator, Validator, Issuer (<status>), Debtor (<n> work orders), Investor/Borrower/Lender (when it holds tokens / debt / shares). Below: **Your next actions**: the list from `nextActionsFor(account, applications, ctx)`, each item = label, application id, short reason it is available, and a link to the exact screen (`/issuer?app=`, `/review?app=`, `/debtor?app=`, `/admin#onboarding`, `/market?asset=`, `/vault?asset=`, `/onboarding`). When empty: the most useful entry points ("Apply as issuer", "Verify wallet", "Browse market").
- **Demo wallet directory** (31337 only): table of accounts 0-5 with persona and address and the instruction "Switch MetaMask to this account to act as <persona>".
- **Applications**: every application as a horizontal stepper: `Submitted -> Debtor confirmed -> In review -> Approved -> Tokenized -> Listed -> Sold -> Borrowed against -> Due -> Repaid`; reached steps emerald with chain time; current step pulsing; branch outcomes (Changes requested, Disputed, Rejected, Withdrawn, Cancelled, Grace, Defaulted, Liquidated) shown as an amber/red node off the step where they happened. Click -> `/journey/<id>`.
- **Time machine** (31337 only, collapsible card): chain time now; buttons **+1 hour**, **+1 day**, **+7 days**, **Jump to due date of #<id>** (select) and custom seconds. Uses `useTimeTravel().advance(seconds)` (`evm_increaseTime` + `evm_mine`). Warning text: "Local anvil only. Advances chain time for everyone: KYC expires after 30 days, gold price is stale after 24 h, vault interest accrues." Hidden on any other chain. Toast label `Advance chain time`.

**`/journey/[id]`**
- Header: ref, issuer, debtor, amount, due date, display stage, token link (when tokenized).
- **Full timeline** from `useApplicationTimeline(id)` (onboarding events + joined token/market/vault events), each entry with actor persona, action, note, chain time, tx link.
- **Branch map**: every transition possible from the current state (from `allTransitions(app, ctx)`): action, who may perform it (persona + address), whether the connected wallet can (guard result + reason), and a deep link. This is how a human manually steers the journey: e.g. in InReview it lists "Validator 0x9965...: Approve / Request changes / Reject", "Issuer: Withdraw", "Debtor: Confirm / Dispute (if Pending)", "Admin: Release claim".
- Provenance card: issuer, debtor, approving validator, approval date, risk params, document link + verification.

### 6.7 Admin additions (journey-admin agent, `components/admin/**`)

New cards in the existing console (append below the current cards, anchor `#onboarding`):

1. **Roles & participants.** Form: address input + role select of (contract, role) pairs: `AssetOnboarding.VALIDATOR_ROLE`, `AssetOnboarding.DEFAULT_ADMIN_ROLE`, `ComplianceRegistry.KYC_ADMIN`, `RiskEngine.RISK_ADMIN`, `RiskEngine.PRICE_FEEDER`. Buttons **Grant** (`Grant role`) / **Revoke** (`Revoke role`). Enabled when the caller holds the role's admin role; disabled reasons: "Requires DEFAULT_ADMIN on <contract>", "Address already has this role" / "does not have this role", "You cannot revoke your own admin role here (lock-out protection)", C34 message. Table of current holders per role from `useRoleHolders()`.
2. **Issuer applications.** Table of `useIssuers()`: company, address, status, applied date, KYC, exposure / limit, profile document link. Row actions: **Approve** (`Approve issuer`, Pending, C07), **Reject** (`Reject issuer`, Pending, reason), **Suspend** (`Suspend issuer`, Approved, reason), **Reinstate** (`Reinstate issuer`, Suspended, C07), **Set limit** (`Set exposure limit`, USDC input, 0 = default).
3. **Onboarding settings.** Default exposure limit (`Set default exposure limit`), min/max tenor in days (`Set tenor bounds`), servicer address (`Set servicer`), **Pause** / **Unpause** onboarding (`Pause onboarding` / `Unpause onboarding`) with current state.
4. **Approved applications.** Rows in Approved: **Tokenize** (`Tokenize`) and **Cancel** (`Cancel application`, reason) ; rows in InReview: **Release claim** (`Release review`).
5. **Onboarded asset servicing.** One row per Tokenized/Repaid application: token, due date, chain-time status (Not due / Overdue by X / Grace ends in Y / Defaulted / Settled), PD, fair value.

| Button | Tx label | Enabled when | Disabled reason |
|---|---|---|---|
| **Enter grace** (`token.enterGrace`) | `Enter grace` | caller has OPERATOR on token, token Active, now >= dueDate, app not Repaid | "Not overdue yet (due <date>)", "Requires OPERATOR_ROLE on <symbol>", "Token is <status>" |
| **Cure** (`token.cure`) | `Cure` | OPERATOR, token GracePeriod | "Only during grace" |
| **Mark defaulted** (`token.markDefaulted`) | `Mark defaulted` | OPERATOR, GracePeriod, now >= graceEndsAt | "Grace runs until <time> (chain time)" |
| **Re-rate PD** (PD input with live fair value preview, keeps other params, `risk.setConfig`) | `Apply config` | RISK_ADMIN, bounds of RiskEngine | "Requires RISK_ADMIN" |

The existing INV-ACME / GOLD-1G cards and the asset switcher stay exactly as they are.

### 6.8 Market, Vault, Portfolio additions (debtor-market agent)

- **Market** (`components/market/**`): asset cards and order book come from `useAllAssets()` (seed assets first in the existing order, then onboarded assets by application id); a newly tokenized asset appears on the next poll with no config change. Onboarded asset cards show a **Provenance** block: issuer company + address, debtor company + address, approving validator, application id (link `/journey/<id>`), approval date (chain time), due date, document link (`/api/documents/<hash>`) and sha256. `create-listing-form` lists all assets the wallet holds. `use-listings` resolves listing assets through `useAllAssets().byAddress` (listings on unknown assets stay hidden as today). Supports `?asset=<address>` to preselect.
- **Vault** (`components/vault/**`): borrow panel asset picker, position cards, liquidation queue and settle-collateral iterate `useAllAssets()` + `useAccountAssets()`. Supports `?asset=<address>`. Max LTV / threshold come from each asset's RiskEngine config.
- **Portfolio** (`components/portfolio/**`): holdings, loans and redeem-at-par include onboarded assets.
- Hard constraint: for INV-ACME and GOLD-1G every existing label, button name, ordering and number in the demo stays identical (the demo e2e uses them: e.g. select option "INV-ACME", buttons "Deposit & borrow", "Settle collateral at par", "Redeem at par", holdings row text "INV-ACME").

### 6.9 Foundation API (exact names and signatures)

All hooks are `"use client"`, safe when disconnected or when `AssetOnboarding` is absent (return empty data, `isDeployed: false`, never throw, never `console.error`). Bigints for all on-chain numbers. Addresses checksummed.

`web/src/config/contracts.ts`: `Deployment` gains `AssetOnboarding?: \`0x${string}\``; `parseDeployment` validates it when present (invalid -> treated as absent), existing keys unchanged.

`web/src/lib/onboarding.ts`
```ts
export const ISSUER_STATUSES = ["None", "Pending", "Approved", "Rejected", "Suspended"] as const;
export type IssuerStatus = (typeof ISSUER_STATUSES)[number];
export const APP_STATES = ["None", "Submitted", "InReview", "ChangesRequested", "Approved", "Rejected", "Withdrawn", "Cancelled", "Tokenized", "Repaid"] as const;
export type AppState = (typeof APP_STATES)[number];
export const DEBTOR_STATUSES = ["Pending", "Confirmed", "Disputed"] as const;
export type DebtorStatus = (typeof DEBTOR_STATUSES)[number];
export type DisplayStage = "Submitted" | "In review" | "Changes requested" | "Approved" | "Rejected" | "Withdrawn" | "Cancelled" | "Tokenized" | "Overdue" | "Grace" | "Defaulted" | "Repaid";

export type RiskParams = { pdBps: number; lgdBps: number; discountRateBps: number; maxLtvBps: number; liqThresholdBps: number; liqBonusBps: number };
export const RISK_BOUNDS: { pd: [number, number]; lgd: [number, number]; rate: [number, number]; ltv: [number, number]; liqMax: number; bonus: [number, number] }; // mirrors contract constants
export const DEFAULT_RISK_PARAMS: RiskParams; // 300, 6000, 1200, 7000, 8000, 500

export type Application = {
  id: bigint; issuer: Address; debtor: Address; validator: Address | null; approvedBy: Address | null;
  state: AppState; debtorStatus: DebtorStatus; revision: number;
  dueDate: bigint; submittedAt: bigint; decidedAt: bigint; tokenizedAt: bigint; repaidAt: bigint;
  faceAmount: bigint; documentHash: Hex; refKey: Hex; debtorTermsHash: Hex;
  risk: RiskParams | null; token: Address | null; workOrderRef: string; debtorName: string;
  /** keccak of current terms, computed client-side exactly like termsHash(id) */
  termsHash: Hex;
};
export type IssuerProfile = { address: Address; status: IssuerStatus; appliedAt: bigint; decidedAt: bigint; profileHash: Hex; exposure: bigint; limitOverride: bigint; effectiveLimit: bigint; companyName: string };
export type SubmitInput = { debtor: Address; debtorName: string; workOrderRef: string; faceAmount: bigint; dueDate: bigint; documentHash: Hex };

export function refKeyOf(debtor: Address, workOrderRef: string): Hex;
export function termsHashOf(chainId: number, onboarding: Address, app: Pick<Application, "id" | "revision" | "issuer" | "debtor" | "faceAmount" | "dueDate" | "documentHash" | "refKey">): Hex;
export function normalizeRef(input: string): string;               // uppercase + strip disallowed chars, max 32
export function validateRiskParams(p: RiskParams): { ok: true } | { ok: false; field: keyof RiskParams; reason: string };
export function displayStage(app: Application, tokenStatus: AssetStatusCode | undefined, now: bigint): DisplayStage;
export const REVERT_MESSAGES: Record<string, string>;               // revert string -> UI message (section 3)
```

`web/src/lib/onboarding-guards.ts`
```ts
export type Guard = { ok: true } | { ok: false; reason: string };
export type GuardCtx = {
  account?: Address; chainId: number; now: bigint | undefined; paused: boolean;
  kycVerified: boolean; isOnboardingAdmin: boolean; isValidator: boolean; isRiskAdmin: boolean;
  issuer?: IssuerProfile;            // the application's issuer profile
  me?: IssuerProfile;                // connected wallet's issuer profile
  config: OnboardingConfig;
  token?: { status: AssetStatusCode; graceEndsAt: bigint; isOperator: boolean };
  usdcBalance?: bigint;
};
export type ActionId =
  | "applyAsIssuer" | "submit" | "resubmit" | "withdraw" | "tokenize" | "list"
  | "confirm" | "dispute" | "pay"
  | "claim" | "release" | "requestChanges" | "approve" | "reject"
  | "cancel" | "approveIssuer" | "rejectIssuer" | "suspendIssuer" | "reinstateIssuer"
  | "enterGrace" | "cure" | "markDefaulted" | "rerate" | "buy" | "borrow" | "redeem";
export const guards: Record<ActionId, (app: Application | undefined, ctx: GuardCtx) => Guard>;
export type Transition = { action: ActionId; label: string; actor: "issuer" | "debtor" | "validator" | "admin" | "operator" | "riskAdmin" | "anyone"; actorAddress?: Address; href: string; guard: Guard };
export function allTransitions(app: Application, ctx: GuardCtx): Transition[];          // every edge from current state, whoever may act
export function nextActionsFor(apps: Application[], ctx: GuardCtx): Transition[];        // only edges the connected wallet can take now
```

`web/src/lib/demo-wallets.ts`: `DEMO_WALLETS: { index: number; address: Address; persona: string }[]` (accounts 0-5 with the personas in section 7; only used when `chainId === 31337`) and `personaOf(address, chainId): string | undefined`.

`web/src/hooks/use-onboarding.ts`
```ts
export type OnboardingConfig = { address: Address; paused: boolean; minTenor: bigint; maxTenor: bigint; defaultExposureLimit: bigint; servicer: Address; platformAdmin: Address; applicationCount: bigint };
export function useOnboardingConfig(): { config: OnboardingConfig | undefined; isDeployed: boolean; isLoading: boolean; error: Error | null; refetch: () => void };
export function useApplications(filter?: { issuer?: Address; debtor?: Address; validator?: Address; states?: AppState[] }): { applications: Application[]; byId: Map<bigint, Application>; isLoading: boolean; error: Error | null; refetch: () => void }; // reads getApplications in pages of 100, newest first
export function useApplication(id: bigint | undefined): { application: Application | undefined; isLoading: boolean; error: Error | null; refetch: () => void };
export function useIssuer(address?: Address): { issuer: IssuerProfile | undefined; isLoading: boolean; refetch: () => void }; // defaults to connected wallet
export function useIssuers(): { issuers: IssuerProfile[]; isLoading: boolean; error: Error | null; refetch: () => void };
export function useOnboardingRoles(): { isDeployed: boolean; isOnboardingAdmin: boolean; isValidator: boolean; issuerStatus: IssuerStatus; isActiveIssuer: boolean; debtorApplicationCount: number; isLoading: boolean };
export function useUniquenessCheck(input: { documentHash?: Hex; debtor?: Address; workOrderRef?: string; selfId?: bigint }): { docOwner: bigint | undefined; refOwner: bigint | undefined; docTokenized: boolean; isLoading: boolean };
export function useGuardCtx(app?: Application): GuardCtx;   // assembles ctx from the hooks above, chain time, KYC, roles, token state
```

`web/src/hooks/use-onboarding-actions.ts` (every function returns `Promise<TxResult | null>`; labels exactly as in section 6)
```ts
export function useOnboardingActions(): {
  applyAsIssuer(companyName: string, profileHash: Hex): Promise<TxResult | null>;
  submitApplication(input: SubmitInput): Promise<TxResult | null>;
  resubmit(id: bigint, input: SubmitInput, note: string): Promise<TxResult | null>;
  withdraw(id: bigint): Promise<TxResult | null>;
  confirmOrder(id: bigint, termsHash: Hex): Promise<TxResult | null>;
  disputeOrder(id: bigint, reason: string): Promise<TxResult | null>;
  payOrder(id: bigint, amount: bigint): Promise<TxResult | null>;     // approve USDC to AssetOnboarding if needed, then pay
  claimReview(id: bigint): Promise<TxResult | null>;
  releaseReview(id: bigint): Promise<TxResult | null>;
  requestChanges(id: bigint, note: string): Promise<TxResult | null>;
  approve(id: bigint, params: RiskParams): Promise<TxResult | null>;
  reject(id: bigint, reason: string): Promise<TxResult | null>;
  tokenize(id: bigint): Promise<TxResult | null>;
  cancel(id: bigint, reason: string): Promise<TxResult | null>;
  approveIssuer(issuer: Address): Promise<TxResult | null>;
  rejectIssuer(issuer: Address, reason: string): Promise<TxResult | null>;
  suspendIssuer(issuer: Address, reason: string): Promise<TxResult | null>;
  reinstateIssuer(issuer: Address): Promise<TxResult | null>;
  setIssuerExposureLimit(issuer: Address, limit: bigint): Promise<TxResult | null>;
  setDefaultExposureLimit(limit: bigint): Promise<TxResult | null>;
  setTenorBounds(minTenor: bigint, maxTenor: bigint): Promise<TxResult | null>;
  setServicer(servicer: Address): Promise<TxResult | null>;
  setPaused(paused: boolean): Promise<TxResult | null>;
  grantRole(target: RoleTarget, account: Address): Promise<TxResult | null>;
  revokeRole(target: RoleTarget, account: Address): Promise<TxResult | null>;
  isPending: boolean;
};
export type RoleTarget = { contract: "AssetOnboarding" | "ComplianceRegistry" | "RiskEngine"; role: "VALIDATOR_ROLE" | "DEFAULT_ADMIN_ROLE" | "KYC_ADMIN" | "RISK_ADMIN" | "PRICE_FEEDER" };
```

`web/src/hooks/use-onboarding-events.ts`
```ts
export type TimelineEntry = { key: string; applicationId?: bigint; kind: string; label: string; actor: Address; actorPersona?: string; note?: string; blockNumber: bigint; logIndex: number; txHash: Hex; timestamp?: bigint; tone: "neutral" | "good" | "warn" | "bad" };
export function useApplicationTimeline(id: bigint | undefined): { entries: TimelineEntry[]; isLoading: boolean; error: Error | null; refetch: () => void };
export type Notification = { key: string; applicationId?: bigint; label: string; href: string; blockNumber: bigint; timestamp?: bigint; unread: boolean; actionNeeded: boolean };
export function useNotifications(): { items: Notification[]; unreadCount: number; markAllRead: () => void; isLoading: boolean };
export function useRoleHolders(): { holders: { target: RoleTarget; accounts: Address[] }[]; isLoading: boolean; error: Error | null };
```

`web/src/hooks/use-all-assets.ts`
```ts
export type Provenance = { applicationId: bigint; issuer: Address; issuerName: string; debtor: Address; debtorName: string; validator: Address; approvedAt: bigint; dueDate: bigint; documentHash: Hex; workOrderRef: string };
export type AnyAssetInfo = Omit<AssetInfo, "key"> & { key: AssetKey | null; source: "seed" | "onboarding"; provenance?: Provenance; isOperator: boolean };
export function useAllAssets(): { assets: AnyAssetInfo[]; byAddress: Record<string /* lowercase */, AnyAssetInfo>; isLoading: boolean; error: Error | null; refetch: () => void };
// RWAFactory.assetCount + allAssets(i), the same 13 reads per asset as useAssets, applicationIdByToken + getApplication for provenance, hasRole(OPERATOR) for the connected wallet.
export type AnyAssetAccount = Omit<AssetAccount, "key"> & { key: AssetKey | null };
export function useAccountAssets(): { byAddress: Record<string /* lowercase */, AnyAssetAccount>; isLoading: boolean; refetch: () => void };
```
`useAssets`, `useAccountData`, `useRoles` and `ASSET_KEYS` keep their current signatures and behaviour (the demo depends on them). `useRoles` gains no new fields; onboarding roles come from `useOnboardingRoles`. `use-activity.ts` adds onboarded assets to the activity feed (`ActivityItem` gains optional `assetAddress?: Address; assetSymbol?: string`; `asset?: AssetKey` stays).

`web/src/hooks/use-market-actions.ts`
```ts
export function useCreateListing(): { createListing(asset: Address, symbol: string, amount: bigint, pricePerToken: bigint): Promise<TxResult | null>; isPending: boolean }; // approve token to marketplace if needed, then list
export function useSellerListings(seller: Address | undefined): { listings: { id: bigint; asset: Address; remaining: bigint; pricePerToken: bigint; fills: { buyer: Address; amount: bigint; usdcPaid: bigint; fairValueAtFill: bigint; txHash: Hex; timestamp?: bigint }[] }[]; isLoading: boolean };
```

`web/src/hooks/use-chain-time.ts`
```ts
export function useChainTime(): { now: bigint | undefined; blockNumber: bigint | undefined };   // latest block, watched
export function useTimeTravel(): { canTravel: boolean; advance(seconds: number): Promise<boolean>; isPending: boolean }; // canTravel only on 31337; evm_increaseTime + evm_mine via the public client; toasts "Advance chain time"
```

`web/src/hooks/use-documents.ts`
```ts
export function useDocumentUpload(): { upload(file: File): Promise<{ hash: Hex; size: number; contentType: string } | null>; isUploading: boolean; error: string | null };
export function useDocumentVerification(hash: Hex | undefined): { result: "match" | "mismatch" | "missing" | "error" | undefined; isLoading: boolean };
export function documentUrl(hash: Hex): string; // `/api/documents/${hash}`
```

Shared components (`web/src/components/onboarding-shared/`): `AppStageBadge({ stage })`, `DebtorStatusBadge({ status, revision })`, `ApplicationTimeline({ entries, compact? })`, `JourneyStepper({ app, entries })`, `AddressLabel({ address })` (short address + persona + copy), `DocumentLink({ hash, showVerify? })`, `DocumentUploadField({ label, onUploaded })`, `GuardedButton({ guard, isPending, onClick, children, variant? })` (renders disabled reason), `ReasonDialog({ title, actionLabel, onSubmit, destructive? })` (1..280 chars with counter and public-data warning), `ChainCountdown({ target })`.

---

## 7. Demo wallets and the manual journey

### 7.1 Wallets (anvil default mnemonic; public test accounts)

| Acct | Address | Persona | Seeded with |
|---|---|---|---|
| 0 | `0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266` | Platform admin / SPV operator / risk admin / KYC admin / servicer (existing) | existing seed (KYC, 1,000,000 USDC, INV-ACME/GOLD listings) |
| 1 | `0x70997970C51812dc3A010C7d01b50e0d17dc79C8` | Wallet A: investor / borrower (existing) | nothing |
| 2 | `0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC` | Wallet B: lender / liquidator (existing) | nothing |
| 3 | `0x90F79bf6EB2c4f870365E785982E1f101E93b906` | Issuer: **Harbor Metalworks Ltd** | 10,000 USDC; no KYC, not an issuer yet |
| 4 | `0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65` | Debtor: **Summit Construction Co** | 100,000 USDC; no KYC |
| 5 | `0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc` | Validator: **Northgate Assurance** reviewer | 1,000 USDC; `VALIDATOR_ROLE`; no KYC (not needed to review) |

MetaMask setup: import accounts 0-5 (keys in `.dev/anvil.log`), rename them "Admin", "A", "B", "Harbor (issuer)", "Summit (debtor)", "Validator". Connect each to the app once. After any chain restart: Settings > Advanced > Clear activity tab data.

Prep: `scripts/dev-down.sh && scripts/dev-up.sh && scripts/export-abis.sh`, `cd web && pnpm dev`. For a combined run, do the existing 8-step demo first; the journey below uses deltas and works either way. Sample document: any PDF under 5 MB (e2e uses `e2e/fixtures/work-order-sample.pdf`, a fictitious one-page work order).

### 7.2 Happy path

| # | Account | Tab > control | Expected result |
|---|---|---|---|
| 1 | Harbor (3) | Onboarding > **Testnet self-attest** | header "KYC verified" |
| 2 | Harbor (3) | Journey > Acting as > **Apply as issuer** link -> Issuer > company name `Harbor Metalworks Ltd`, upload profile PDF > **Apply as issuer** | profile status **Pending**; Admin gets a notification |
| 3 | Admin (0) | Admin > Issuer applications > Harbor row > **Approve** | status **Approved**; Harbor now sees the **Issuer** tab |
| 4 | Harbor (3) | Issuer > New work order: debtor `Summit Construction Co`, wallet `0x15d3...6A65`, ref `SC-2026-0142`, amount `50000`, due in `7` days, upload work-order PDF > **Submit work order** | application **#1 Submitted**, revision 1, exposure 50,000 / 250,000 |
| 5 | Summit (4) | Onboarding > **Testnet self-attest**; **Debtor** tab appears > #1 > **Confirm work order** (dialog shows amount, due date, ref, document hash, revision 1) | debtor status **Confirmed (rev 1)** |
| 6 | Validator (5) | Review > Queue > #1 > **Claim** | **In review**, claimed by Validator |
| 7 | Validator (5) | Review > #1 detail: document "Hash matches"; risk form PD 3%, LGD 60%, rate 12%, max LTV 70%, threshold 80%, bonus 5%; preview fair value about **$0.9797**/token > **Approve** | **Approved** |
| 8 | Harbor (3) | Issuer > #1 > **Tokenize** | **Tokenized**; token **WO-1**, 50,000 tokens in Harbor's wallet; Market shows a WO-1 card with provenance; RiskEngine lists it |
| 9 | Harbor (3) | Issuer > My tokens > WO-1 > List `20000` at `0.96` > **List on marketplace** (approve + list) | Market order book shows WO-1 20,000 @ $0.96 (about 2% below fair value, 4% below face) |
| 10 | A (1) | (if fresh chain: Onboarding > self-attest + faucet) Market > WO-1 > **Buy** `5000` > **Approve & buy** | A pays **$4,800.00**, holds 5,000 WO-1; Harbor's fills table shows the fill |
| 11 | B (2) | (if fresh chain: self-attest + faucet) Vault > Lend > Supply `5000` | vault cash +5,000 |
| 12 | A (1) | Vault > Borrow > asset **WO-1** > collateral `5000`, borrow `2000` > **Deposit & borrow** | collateral value about $4,899, LTV about 40.8% (max 70%), HF about 1.96 |
| 13 | any (31337) | Journey > Time machine > **Jump to due date of #1** (or **+7 days**) | chain time past due; #1 stage **Overdue** |
| 14 | Summit (4) | Debtor > #1 > **Pay 50,000.00 USDC** (approve + pay) | #1 **Repaid**; WO-1 token **Settled**; fair value $1.0000; Harbor exposure back to 0 |
| 15 | A (1) | Vault > WO-1 position > **Settle collateral at par** | 5,000 redeemed for $5,000; debt (about $2,000 + interest) repaid; about $3,000 to A |
| 16 | Harbor (3) | Issuer > My tokens > (optionally **Cancel listing** for the unsold 15,000) > **Redeem at par** `45000` | Harbor receives **$45,000.00**; total received 4,800 + 45,000 = 49,800 for a 50,000 order (200 USDC cost of early cash) |
| 17 | any | Journey > #1 | full timeline from submission to redemption with actors and chain times |

### 7.3 Alternative branches (each from a fresh application; use refs `SC-2026-0143`, `-0144`, ...)

| Branch | Steps | Expected |
|---|---|---|
| B1 Request changes -> resubmit | after step 6: Validator > **Request changes** "Amount does not match the signed PO; please attach page 2" > Harbor > Issuer > **Respond to changes**: amount `48000`, new PDF, note > **Resubmit** > Summit must **Confirm** again (rev 2) > Validator claims and approves | state goes InReview -> ChangesRequested -> Submitted (rev 2, debtor Pending) -> ... -> Approved; Approve was disabled with "Waiting for the debtor to confirm revision 2" until Summit re-confirmed |
| B2 Reject | Validator > **Reject** "Debtor signature missing" | **Rejected**; exposure released; same document and ref cannot be submitted again ("already attached to application #n" / "reference in use") |
| B3 Withdraw | Harbor > **Withdraw** while Submitted / InReview / ChangesRequested | **Withdrawn**; document and ref free to reuse |
| B4 Debtor dispute | Summit > **Dispute** "We never ordered these items" | debtor **Disputed**; Validator's Approve disabled ("Debtor disputed: ..."); Validator rejects (B2) or requests changes (B1) |
| B5 Issuer gate | another wallet applies, Admin **Reject**s it; or Admin **Suspend**s Harbor | Rejected applicant cannot submit ("Issuer is Rejected"); suspended Harbor cannot submit / resubmit / tokenize, validators cannot claim or approve its apps; **Reinstate** restores |
| B6 Cancel approved | after Approve, Admin > Approved applications > **Cancel** "Debtor entered administration" | **Cancelled**; Tokenize disabled; exposure released |
| B7 Conflict of interest | Admin grants VALIDATOR to Summit (4) and Summit tries to claim its own work order | Claim disabled "You are the issuer or debtor"; granting VALIDATOR to Harbor is refused ("issuer cannot be validator") |
| B8 Late -> grace -> pay (cure) | after step 13: Admin > Onboarded asset servicing > WO-n **Enter grace** (optionally **Re-rate PD** to 20%) > Summit **Pay** | token Grace (48 h) then payment cures and settles in one tx; timeline shows "Paid during grace (cured)" |
| B9 Late -> grace -> manual cure | Admin **Enter grace** then **Cure** (e.g. payment plan agreed off-chain) | token back to Active, still Overdue until paid |
| B10 Late -> default | Admin **Enter grace** > Time machine **+1 day** twice (48 h) > **Mark defaulted** | token **Defaulted**; fair value = face x (1 - LGD) = **$0.40**; Summit's Pay disabled ("on-chain payment is closed") |
| B11 Liquidation | with A's WO loan open (step 12), do B10 (or Re-rate PD to 50%) | A's HF < 1 (default: about 0.80), A appears in Vault > Liquidation queue; B **Liquidate** repays up to the allowed amount and receives WO tokens with the 5% bonus; if collateral runs out a **BadDebt** event shows reserve coverage |

---

## 8. Test plan

### 8.1 Forge unit tests (`contracts/test/AssetOnboarding.t.sol`, extends `BaseTest`)

Setup deploys the full stack as `Deploy.s.sol` does (including the two role grants) with personas `admin`, `issuer`, `debtor`, `validator`, `outsider`, all KYC'd except where a test says otherwise.

Transitions (one test each, asserting state, fields, event with exact args, reservations and exposure):
`test_apply_pending`, `test_approveIssuer`, `test_rejectIssuer_thenReapply`, `test_suspend_reinstate`, `test_submit`, `test_confirm`, `test_dispute`, `test_claim`, `test_release_byClaimer`, `test_release_byAdmin`, `test_requestChanges`, `test_resubmit_resetsDebtor_bumpsRevision_movesReservations`, `test_approve`, `test_reject_keepsReservations`, `test_withdraw_fromEachOpenState`, `test_cancel_releases`, `test_tokenize_byIssuer`, `test_tokenize_byAdmin`, `test_tokenize_effects` (symbol `WO-1`, supply, maxSupply, face 1e6, maturity = dueDate, RiskEngine config equals params with listed = true, issuer balance, roles: servicer OPERATOR, platformAdmin DEFAULT_ADMIN, onboarding has OPERATOR only, nobody can mint), `test_payOrder_settles`, `test_payOrder_inGrace_cures_and_settles`, `test_payOrder_exposureReleased`, `test_onboardingHoldsNoUsdc`.

Checks (one `vm.expectRevert(bytes("..."))` test per row C01-C46 and each C-RISK string), including: `test_revert_validatorCannotApply`, `test_revert_adminCannotApply`, `test_revert_grantValidatorToIssuer`, `test_revert_debtorIsIssuer`, `test_revert_badRefCharset` (lowercase, space, 33 bytes), `test_revert_exposureLimit` (and resubmit delta), `test_revert_tenorTooSoon/TooFar` (with `vm.warp`), `test_revert_documentInUse`, `test_revert_documentAlreadyTokenized` (hash of an existing factory asset), `test_revert_referenceInUse_sameDebtor` + `test_ok_sameRef_otherDebtor`, `test_revert_confirmStaleTerms` (resubmit between read and confirm), `test_revert_confirmUnverifiedDebtor`, `test_ok_disputeUnverifiedDebtor`, `test_revert_conflictOfInterest`, `test_revert_approveWithoutConfirmation`, `test_revert_approveDisputed`, `test_revert_approveAfterDueDate`, `test_revert_notClaimer`, `test_revert_suspendedIssuerSubmit/Claim/Approve/Tokenize`, `test_revert_payBeforeDue`, `test_revert_payAfterDefault`, `test_revert_payTwice`, `test_paused_blocks_and_allows` (withdraw, dispute, release, cancel still work), `test_reentrancy_payOrder` (deploy a test instance of `AssetOnboarding` whose `usdc` is a malicious ERC-20 mock that re-enters `payOrder` from `transferFrom`; expect `ReentrancyGuardReentrantCall`).

Integration (`contracts/test/OnboardingJourney.t.sol`): the full happy path of 7.2 with marketplace buy, vault borrow, warp, pay, `settleCollateral`, issuer redeem; exact USDC deltas asserted. Second test: default path ending in liquidation and `BadDebt`.

### 8.2 Fuzz and invariant

- Fuzz `submitApplication(faceAmount, dueDateOffset)`: accepted iff `0 < face <= limit - exposure` and `minTenor <= offset <= maxTenor`.
- Fuzz `validateRiskParams`: accepted params always pass `RiskEngine.setConfig` (policy is stricter than the engine).
- Invariant handler (`contracts/test/OnboardingInvariant.t.sol`) randomly calls every transition as random personas and warps time. Invariants:
  - I1 for each issuer, `exposure == sum(faceAmount of its apps in Submitted, InReview, ChangesRequested, Approved, Tokenized)`;
  - I2 each `docHashOwner` / `refKeyOwner` entry points to an app that is not Withdrawn / Cancelled and whose current doc/ref equals the key;
  - I3 for every tokenized app: `token.totalSupply() <= faceAmount * 1e12` and `== faceAmount * 1e12` until redemptions start; onboarding has no `ISSUER_ROLE` or `DEFAULT_ADMIN_ROLE` on it;
  - I4 `usdc.balanceOf(onboarding) == 0`;
  - I5 the handler's ghost transition log only contains edges of the state diagram in 2.2.

### 8.3 Existing suites
`forge test` (all existing tests unchanged and green), `pnpm -C web lint`, `pnpm -C web exec tsc --noEmit`, `pnpm -C web test` (vitest; add unit tests for `lib/onboarding.ts` (termsHash parity with the contract via a fixed vector produced by a forge test), `onboarding-guards.ts` (every guard), and the document route magic-byte detection), `pnpm -C web build`.

Address regression: after `scripts/dev-up.sh`, the eight existing keys of `deployments/31337.json` must equal the committed values (`jq` diff in the verify step).

### 8.4 E2E (`e2e/onboarding.spec.ts`, plus `e2e/fixtures/work-order-sample.pdf` and `e2e/fixtures/company-profile.pdf`)

- Runs after `demo.spec.ts` in the same `e2e/run.sh` invocation (Playwright orders files alphabetically; `demo` < `onboarding`) and also alone (`e2e/run.sh onboarding.spec.ts`). It must not assume a fresh chain: use balance deltas, find applications by ref, and have B supply its own liquidity.
- Wallets via `injectWallet` for accounts 0, 1, 2, 3, 4, 5. Time travel via `cast rpc evm_increaseTime` + `evm_mine` (keep warps <= 8 days so the 30-day KYC stays valid).
- Serial tests:
  1. issuer self-attests, uploads profile, applies; admin approves (UI); chain `getIssuer(3).status == Approved`;
  2. issuer submits `E2E-HAPPY-<runId>` 50,000 due in 7 days with the PDF; debtor self-attests and confirms; validator claims, checks "Hash matches", approves with defaults; issuer tokenizes; Market shows WO-n card with provenance (issuer, debtor, validator, application id);
  3. issuer lists 20,000 at 0.96; A buys 5,000 (pays 4,800); B faucets and supplies 5,000; A deposits 5,000 WO-n and borrows 2,000 (HF shown > 1.9);
  4. warp 7 days + 2 h; debtor pays; app Repaid, token Settled; A settles collateral; issuer redeems 45,000 (USDC delta 45,000);
  5. branch request-changes: new ref, validator requests changes with a note, issuer sees the note, resubmits with 48,000, Approve disabled with "Waiting for the debtor to confirm revision 2", debtor confirms rev 2, validator approves;
  6. branch reject: new ref, validator rejects; resubmitting the same document is blocked in the form ("already attached to application #n");
  7. guards: A has no Issuer / Review / Debtor tabs and Journey is visible; issuer submits an order naming the validator (account 5) as debtor and the validator's **Claim** is disabled with "You are the issuer or debtor on this work order"; `/journey/<id>` shows the full timeline and the Acting-as panel lists the right next action for issuer, debtor and validator;
  8. smoke: Issuer, Review, Debtor, Journey render with zero console errors for their personas.

---

## 9. File ownership and sequencing

| Agent | Owns (may create / edit) | Must not touch |
|---|---|---|
| **contracts** | `contracts/**` (new `src/AssetOnboarding.sol`, tests, `script/Deploy.s.sol` append-only), `scripts/**`, `deployments/**`, `web/src/abi/**`, `web/src/config/deployments/**` | existing `contracts/src/*.sol` (no edits), anything under `web/` other than the two generated folders |
| **foundation** | `web/src/hooks/**`, `web/src/lib/**`, `web/src/app/api/**`, `web/src/config/contracts.ts`, `web/src/components/nav.tsx`, `web/src/components/site-header.tsx`, `web/src/components/onboarding-shared/**`, `.gitignore`, `web/.gitignore`, `web/.env.example` | page routes and other components |
| **issuer** | `web/src/app/issuer/**`, `web/src/components/issuer/**` | everything else |
| **review** | `web/src/app/review/**`, `web/src/components/review/**` | everything else |
| **debtor-market** | `web/src/app/debtor/**`, `web/src/components/debtor/**`, `web/src/components/market/**`, `web/src/components/vault/**`, `web/src/components/portfolio/**` | demo-visible labels and numbers for INV-ACME / GOLD-1G |
| **journey-admin** | `web/src/app/journey/**` (incl. `[id]/page.tsx`), `web/src/components/journey/**`, `web/src/components/admin/**` | existing admin cards' behaviour |
| **integrate / verify** | `e2e/onboarding.spec.ts`, `e2e/fixtures/**`, `docs/DEMO.md` (append an "Asset onboarding journey" section mirroring section 7), `README.md` (one paragraph + link), may stop/restart the :3200 server | `e2e/demo.spec.ts`, `e2e/run.sh` behaviour for the demo |

Unowned paths (`web/src/app/onboarding/**`, `web/src/components/onboarding/**`, other `web/src/components/*.tsx`, `SPEC.md`) are not changed. A screen agent that needs a hook change asks the foundation agent (or records the gap in its hand-off); it does not edit foundation files.

Sequencing:
1. **contracts** (blocking): contract, tests, deploy append, ABI export, deployments copy. Hand-off: new address, `forge test` output, size report, confirmation the 8 existing addresses are unchanged.
2. **foundation**: hooks, libs, API routes, nav, header bell, shared components, against the generated ABI. Hand-off: `tsc`, lint, vitest, a manual `curl` upload / download check of the API.
3. **issuer, review, debtor-market, journey-admin** in parallel against section 6.9.
4. **integrate / verify**: build, `e2e/run.sh` (demo + onboarding), manual spot-check of branches B1-B11, `docs/DEMO.md` update.

Each agent's hand-off states: Changed (exact files), Verified (commands and results, and which were not run and why), Next / Blocked.
