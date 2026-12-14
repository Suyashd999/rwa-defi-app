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
3. **Chain time only.** Every deadline, tenor, due date, countdown and guard uses the latest block timestamp (`useChainTime()`), never `Date.now()`. The only allowed wall-clock uses are (a) interpolating seconds elapsed since the latest fetched block, anchored to that block's timestamp, so countdowns tick between polls, and (b) a nonce (e.g. the self-attest claim hash). Guards treat `now === undefined` as "Loading chain time" (disabled), never fall back to the wall clock. Ownership of the existing wall-clock components is assigned in section 6.10.
4. **No fake functionality.** Every disabled button shows its reason (tooltip and inline text). Every write goes through `useTx` / `useApproveAndSend` (pending, success with tx hash, decoded error). No silent `catch {}`.
5. **No secrets.** Anvil default keys and addresses are public test values and may appear only in local scripts, `Deploy.s.sol` under `block.chainid == 31337`, and e2e.
6. **Git:** stay on `feature/asset-onboarding`; commit only the files you own (section 9) with `git add <paths>`; every commit message ends with `Co-authored with Claude Code — AIVH AI Venture Holdings LLC`.

---

## 1. Roles and personas

### 1.1 Design decisions

- **Issuer is a status in `AssetOnboarding`, not an AccessControl role.** An issuer is a company that applied with a profile, was reviewed and can be suspended. That needs a lifecycle (`None, Pending, Approved, Rejected, Suspended`), a name, a profile document hash and an exposure counter, which a bare role cannot carry. `isActiveIssuer(a)` is the "role check". The existing `ISSUER_ROLE` on `RWAAssetToken` is unrelated (it is the mint right on one token) and on onboarded tokens it is renounced after the one-time mint.
- **Validator is `VALIDATOR_ROLE` on `AssetOnboarding`**, granted and revoked by the platform admin. Separation of duties is enforced on chain (section 1.3): an address cannot be both a validator and an issuer, nor both a validator and an onboarding admin (either direction); an issuer cannot be an onboarding admin, the servicer or the token admin; a validator can never claim or approve an application where it is the issuer or the debtor; and every validator action re-checks that the caller **still** holds `VALIDATOR_ROLE` (a revoked or renounced validator loses its open claims' powers immediately).
- **Debtor is per application**, not a role: the wallet the issuer names as the company that owes the work order. Only that wallet can confirm, dispute and pay.
- **"Admin approving" = the platform's validation desk, not the superuser key.** The product ask describes the flow as "sent for validation from the admin, admin approving". We keep that flow but split the platform team into two wallets: the **platform admin** (`DEFAULT_ADMIN_ROLE`: issuers, roles, limits, cancellations, pause, servicing) and the **Platform validation desk (admin team)** (`VALIDATOR_ROLE`: claim, request changes, approve with risk params, reject). Reason: the key that can grant roles, change limits and cancel must not also be the key that approves credit, otherwise one compromised or careless key can approve and fund its own choices; this is the standard four-eyes control in receivables finance. The decision is enforced on chain (C49 `"admin cannot be validator"`), shown in the UI (the Review page `h1` reads "Review: Platform validation desk"; the admin Roles card explains why "Grant me VALIDATOR_ROLE" is refused) and the demo shows "admin approving" through account 5, named **Platform validation desk (admin team)** everywhere (seed comments, `lib/demo-wallets.ts`, DEMO.md). Rejected alternative: letting the admin self-grant `VALIDATOR_ROLE` (one click, but it silently collapses the four-eyes control and contradicts the SoD rules below).
- The admin cannot apply as an issuer.
- **`AssetOnboarding` is a privileged system contract.** It needs `DEFAULT_ADMIN_ROLE` on `RWAFactory` (the only gate on `createAsset`) and `RISK_ADMIN` on `RiskEngine` (to list the new token). Its code never exposes a generic call path, so these powers are used only inside `tokenize`.

### 1.2 Roles table

| # | Role / persona | Where it lives | Granted by | Can do | Can never do |
|---|---|---|---|---|---|
| R1 | Platform admin | `DEFAULT_ADMIN_ROLE` on `AssetOnboarding`, `ComplianceRegistry`, `RiskEngine`, `RWAFactory`, `DefiLendingVault`; `DEFAULT_ADMIN_ROLE` on every onboarded token goes to `AssetOnboarding.tokenAdmin()` (account 0 in the seed) | constructor (account 0) | approve / reject / suspend / reinstate issuers; set exposure limits and tenor bounds; set servicer and token admin; grant / revoke `VALIDATOR_ROLE` and the existing roles (subject to 1.3); cancel any open application (Submitted, InReview, ChangesRequested, Approved); write off a defaulted one; release a review claim (including a revoked validator's); trigger `tokenize`; pause / unpause onboarding | approve, reject or request changes (`VALIDATOR_ROLE` cannot be granted to an admin: `"admin cannot be validator"`); apply as issuer (`"admin cannot be issuer"`); confirm or pay for a debtor |
| R2 | Issuer (originator company) | `issuers[addr].status == Approved` in `AssetOnboarding` | applies itself (`applyAsIssuer`); admin approves | submit work orders; resubmit after change requests; withdraw before approval; trigger `tokenize` of its own Approved application; list its tokens on `RWAMarketplace`; redeem tokens at par after settlement | review any application; confirm its own work order as debtor (`"debtor is issuer"`); hold `VALIDATOR_ROLE` or onboarding `DEFAULT_ADMIN_ROLE`; be the servicer or token admin; submit while Pending / Rejected / Suspended; exceed its exposure limit; mint more than the face amount (cap = supply; `ISSUER_ROLE` is renounced) |
| R3 | Validator ("Platform validation desk (admin team)") | `VALIDATOR_ROLE` on `AssetOnboarding` | admin `grantRole` | claim, release, request changes, approve (with risk params and a debtor-identity check note), reject applications | act on an application it did not claim; act at all once its role is revoked or renounced (`"not validator"`); claim or approve one where it is issuer or debtor; approve without debtor confirmation of the current terms; apply as issuer; hold `DEFAULT_ADMIN_ROLE` on `AssetOnboarding` |
| R4 | Debtor | `applications[id].debtor` | the issuer names it at submission | confirm the exact current terms (`termsHash`); dispute with a reason; pay the face amount on or after the due date | confirm while not KYC-verified; respond twice to the same revision; pay before the due date or after default; act on someone else's work order |
| R5 | KYC admin | `KYC_ADMIN` on `ComplianceRegistry` (existing) | constructor / admin | `setKYC` for anyone | anything onboarding-specific |
| R6 | Risk admin | `RISK_ADMIN` on `RiskEngine` (existing) | constructor / admin | `setConfig` on any asset, including onboarded ones (e.g. raise PD when a debtor is late) | bypass `RiskEngine.setConfig` validation |
| R7 | Price feeder | `PRICE_FEEDER` on `RiskEngine` (existing) | constructor / admin | `setPrice` (commodity assets only; onboarded assets are cash-flow and ignore spot) | move more than 20% per push unless also risk admin |
| R8 | Operator / servicer | `OPERATOR_ROLE` on each token; for onboarded tokens granted to `AssetOnboarding.servicer()` at tokenize | admin (`setServicer`, future tokens); token admin (`grantRole(OPERATOR_ROLE)` on an existing token, via the Roles card) | `enterGrace`, `cure`, `markDefaulted`, `fundSettlement`, `markSettled`, `distributeProfit` on the token | bypass token checks (`markDefaulted` only after `graceEndsAt`, `markSettled` only after maturity and fully funded); be an issuer (`"servicer cannot be issuer"`) |
| R9 | `AssetOnboarding` (system contract) | `DEFAULT_ADMIN_ROLE` on `RWAFactory`, `RISK_ADMIN` on `RiskEngine`, `OPERATOR_ROLE` on each token it creates | `Deploy.s.sol` | inside `tokenize`: `createAsset`, `setConfig`, `mintAsset`, role hand-over; inside `payOrder`: `fundSettlement`, `cure`, `markSettled` | anything outside those two functions; mint after tokenize (`ISSUER_ROLE` renounced) |
| R9b | Token admin | `DEFAULT_ADMIN_ROLE` on each onboarded token, granted to `AssetOnboarding.tokenAdmin()` at tokenize | admin (`setTokenAdmin`, future tokens) | grant / revoke `OPERATOR_ROLE` on existing onboarded tokens (servicer hand-over), pause the token | be an issuer (`"token admin cannot be issuer"`) |
| R10 | Investor | any KYC-verified wallet | self-attest / KYC admin | buy on the marketplace, hold, redeem at par after settlement | buy or receive tokens while unverified (token `_update`) |
| R11 | Lender | any KYC-verified wallet | same | `supply` / `withdraw` USDC in the vault | supply while unverified |
| R12 | Borrower | any KYC-verified wallet | same | post onboarded tokens as collateral and borrow USDC up to the validator-approved max LTV | borrow above max LTV; borrow while unverified |
| R13 | Liquidator | any wallet (KYC-verified to receive seized tokens) | same | `liquidate` an unhealthy position | liquidate a healthy one (`"healthy"`) |
| R14 | Anyone | any wallet | n/a | `expire` a pre-tokenization application whose due date passed; `reconcileSettled` a tokenized application whose token was settled outside `payOrder` | anything else |

### 1.3 Separation-of-duties matrix (enforced on chain in `AssetOnboarding`)

"Issuer" below means issuer status `Pending`, `Approved` or `Suspended` (an address with status `None` or `Rejected` is not an issuer). "Admin" means `DEFAULT_ADMIN_ROLE` on `AssetOnboarding`.

| Pair | Enforced by | Revert |
|---|---|---|
| issuer + validator | `applyAsIssuer` (C02) and `grantRole(VALIDATOR_ROLE)` (C34) | `"validator cannot be issuer"` / `"issuer cannot be validator"` |
| issuer + admin | `applyAsIssuer` (C03) and `grantRole(DEFAULT_ADMIN_ROLE)` (C47) | `"admin cannot be issuer"` / `"issuer cannot be admin"` |
| validator + admin | `grantRole(DEFAULT_ADMIN_ROLE)` (C48) and `grantRole(VALIDATOR_ROLE)` (C49) | `"validator cannot be admin"` / `"admin cannot be validator"` |
| issuer + servicer | `applyAsIssuer` and `setServicer` (C50) | `"servicer cannot be issuer"` |
| issuer + token admin | `applyAsIssuer` and `setTokenAdmin` (C51) | `"token admin cannot be issuer"` |
| validator + party to the work order | `claimReview` and `approve` (C30) | `"conflict of interest"` |
| validator role lost after claiming | `requestChanges`, `approve`, `reject` (C31) | `"not validator"` |

Limits of on-chain enforcement (documented, shown in the admin Roles card): roles on the existing contracts (`ComplianceRegistry`, `RiskEngine`, `RWAFactory`, the vault, every token) are governed by those unmodified contracts, so the Roles card enforces the same pairs for token `OPERATOR_ROLE` / `DEFAULT_ADMIN_ROLE` (no grant to that token's issuer) in the UI only. A renounce followed by a new grant is still subject to the checks above at grant time.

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

    uint64 public constant REAPPLY_COOLDOWN = 1 days;  // after an issuer rejection (chain time)
    uint256 public constant MAX_PAGE = 100;            // getApplications / getIssuers

    enum IssuerStatus { None, Pending, Approved, Rejected, Suspended }
    // WrittenOff and Expired are appended so existing indices stay stable.
    enum AppState { None, Submitted, InReview, ChangesRequested, Approved, Rejected, Withdrawn, Cancelled, Tokenized, Repaid, WrittenOff, Expired }
    enum DebtorStatus { Pending, Confirmed, Disputed }

    struct IssuerProfile {
        IssuerStatus status;
        uint64 appliedAt;
        uint64 decidedAt;
        bytes32 profileHash;     // sha256 of the uploaded company profile document
        uint256 exposure;        // USDC 6dp, sum of faceAmount of exposure-counting applications (2.4)
        uint256 limitOverride;   // USDC 6dp; 0 = use defaultExposureLimit
        uint256 writtenOff;      // USDC 6dp, cumulative faceAmount moved out of exposure by writeOff (loss history)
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
        uint64 decidedAt;        // approve / reject / cancel / withdraw / expire / write-off time
        uint64 tokenizedAt;
        uint64 repaidAt;         // payOrder or reconcileSettled time
        uint256 faceAmount;
        bytes32 documentHash;
        bytes32 refKey;          // keccak256(abi.encode(debtor, workOrderRef))
        bytes32 debtorTermsHash; // termsHash the debtor confirmed; 0 if not confirmed for this revision
        uint256 priorDocApp;     // previous application that used this documentHash (0 = none); history, not a lock
        uint256 priorRefApp;     // previous application that used this refKey (0 = none); history, not a lock
        RiskParams risk;         // set on approve
        address token;           // set on tokenize
        string workOrderRef;
        string debtorName;
        string debtorCheck;      // validator's off-chain debtor-identity check note, set on approve (2.2, C52)
    }

    IERC20 public immutable usdc;
    ComplianceRegistry public immutable registry;
    RiskEngine public immutable risk;
    RWAFactory public immutable factory;
    address public tokenAdmin;               // receives DEFAULT_ADMIN_ROLE on every future onboarded token; constructor `admin`; setTokenAdmin
    address public servicer;                 // receives OPERATOR_ROLE on every future onboarded token
    uint64 public minTenor = 1 days;
    uint64 public maxTenor = 365 days;
    uint256 public defaultExposureLimit = 250_000e6;

    uint256 public applicationCount;
    mapping(uint256 => Application) internal _apps;
    mapping(address => IssuerProfile) internal _issuers;
    address[] public issuerList;             // every address that ever applied, in order
    mapping(bytes32 => uint256) public docHashOwner;   // documentHash -> app id holding the LOCK (0 = free)
    mapping(bytes32 => uint256) public refKeyOwner;    // refKey -> app id holding the LOCK (0 = free)
    mapping(bytes32 => uint256) public lastAppByDoc;   // documentHash -> most recent app id that ever used it (history head)
    mapping(bytes32 => uint256) public lastAppByRefKey;// refKey -> most recent app id that ever used it (history head)
    mapping(address => uint256) public applicationIdByToken;

    constructor(address admin, address servicer_, address usdc_, address registry_, address risk_, address factory_);
    // grants DEFAULT_ADMIN_ROLE to admin (internal _grantRole, SoD checks not applied to the bootstrap admin);
    // tokenAdmin = admin; servicer = servicer_; stores immutables; require none is address(0): "zero address"
}
```

`via_ir` stays `false`. If a function hits "stack too deep", restructure internally (helper functions, emitting from a storage pointer) without changing any signature, event or revert string here. The deployed size must stay under the EIP-170 limit (24,576 bytes; check with `forge build --sizes`). If it does not, move the charset and risk-bound validation into an internal library first, then move the paged views (`getApplications`, `getIssuers`) into a read-only `AssetOnboardingLens` contract deployed right after `AssetOnboarding` (append-only, recorded in deployments as `AssetOnboardingLens`) with the same signatures; never shorten revert strings and never drop a function the UI depends on.

### 2.2 Application state machine

```mermaid
stateDiagram-v2
  [*] --> Submitted: submitApplication (issuer)
  Submitted --> InReview: claimReview (validator)
  InReview --> Submitted: releaseReview (claimer or admin)
  InReview --> ChangesRequested: requestChanges(note) (claimer, still validator)
  ChangesRequested --> Submitted: resubmit(params, note) (issuer)  revision++, debtor -> Pending
  InReview --> Approved: approve(risk, debtorCheck) (claimer, still validator; debtor Confirmed for current terms and KYC-verified)
  InReview --> Rejected: reject(reason) (claimer, still validator)
  Submitted --> Withdrawn: withdraw (issuer)
  InReview --> Withdrawn: withdraw (issuer)
  ChangesRequested --> Withdrawn: withdraw (issuer)
  Submitted --> Cancelled: cancel(reason) (admin)
  InReview --> Cancelled: cancel(reason) (admin)
  ChangesRequested --> Cancelled: cancel(reason) (admin)
  Approved --> Cancelled: cancel(reason) (admin)
  Submitted --> Expired: expire (anyone, now >= dueDate)
  InReview --> Expired: expire (anyone, now >= dueDate)
  ChangesRequested --> Expired: expire (anyone, now >= dueDate)
  Approved --> Expired: expire (anyone, now >= dueDate)
  Approved --> Tokenized: tokenize (issuer or admin)
  Tokenized --> Repaid: payOrder (debtor, on/after due date, token Active or Grace)
  Tokenized --> Repaid: reconcileSettled (anyone, token already Settled out of band)
  Tokenized --> WrittenOff: writeOff(reason) (admin, token Defaulted)
  Rejected --> [*]
  Withdrawn --> [*]
  Cancelled --> [*]
  Expired --> [*]
  Repaid --> [*]
  WrittenOff --> [*]
```

Every non-terminal state has an exit that does not depend on the issuer: Submitted / ChangesRequested (admin `cancel`, anyone `expire` after the due date), InReview (claimer acts, admin `releaseReview` or `cancel`, `expire`), Approved (`tokenize`, admin `cancel`, `expire`), Tokenized (`payOrder`, `reconcileSettled`, admin `writeOff` after default).

Debtor confirmation is a separate flag on the application, valid only for the revision it was given for:

```mermaid
stateDiagram-v2
  [*] --> Pending: submit / resubmit
  Pending --> Confirmed: confirmOrder(id, termsHash) (debtor, KYC-verified; state Submitted or InReview)
  Pending --> Disputed: disputeOrder(id, reason) (debtor; state Submitted or InReview)
  Confirmed --> Pending: resubmit (new revision)
  Disputed --> Pending: resubmit (new revision)
```

A debtor cannot switch between Confirmed and Disputed on the same revision (C26). **Recovery from a mistaken response** (e.g. the debtor disputed by accident, or confirmed then found an error): the debtor tells the issuer / validation desk off-chain; the validator (after claiming) **Request changes** with a note such as "Debtor asks to re-respond"; the issuer **Resubmits** with unchanged terms and a note; the new revision resets the debtor to Pending and the debtor responds again. The branch map (6.6) lists this path whenever the debtor status is Confirmed or Disputed, and DEMO B4 walks it.

After `Tokenized` the economic lifecycle is the **existing token lifecycle** (`RWAAssetToken.Status`): `Active -> GracePeriod -> Active (cure) | Defaulted`, `Active -> Settled`. The UI derives a display stage (section 6.1) from `AppState`, the token status and chain time (Overdue = Tokenized, token Active, `now >= dueDate`).

**Out-of-band token changes.** The servicer and the token admin hold `OPERATOR_ROLE` / `DEFAULT_ADMIN_ROLE` on the token, so they can settle it directly (`fundSettlement` + `markSettled`, e.g. the debtor paid off-chain). Then `payOrder` reverts `"already settled"`, and anyone calls `reconcileSettled(id)` to move the application to `Repaid` and release exposure. If the token is `Defaulted`, the admin closes the application with `writeOff(id, reason)`. If the token admin revoked `OPERATOR_ROLE` from `AssetOnboarding` on the token, `payOrder` reverts `"onboarding not operator"` (C58); the recovery is to re-grant it (Roles card) or settle out of band and reconcile. The Roles card refuses that revoke with the reason "AssetOnboarding needs OPERATOR_ROLE on WO-<id> to process the debtor's payment" while the application is Tokenized.

**Decision: no validator override of debtor confirmation.** Debtor confirmation proves the obligation exists and the amount is agreed. An override with a reason hash would turn a single validator into a single point of collusion or error. If the debtor does not respond or disputes, the validator requests changes or rejects; the issuer can withdraw. The confirmation is bound to `termsHash`, so the debtor confirms exactly the terms it saw and any resubmission invalidates it.

**Limitation: debtor confirmation alone does not prove the debtor is a real, independent company.** The debtor is only a wallet with KYC, and `ComplianceRegistry` is deployed with `testnetSelfAttest = true` (`Deploy.s.sol`, all chains), so an issuer could name a second wallet it controls, self-attest it and confirm its own fake work order (C12 only blocks `debtor == issuer`). On chain, a self-attested identity cannot be distinguished from one set by `KYC_ADMIN` (`Identity` stores no source, and `ComplianceRegistry` must not be modified). Controls:
1. **Mandatory validator debtor check (on chain).** `approve` takes `debtorCheck`, a 1..280-byte note describing how the validation desk verified the debtor's identity and the obligation off-chain (e.g. "Called Summit AP desk at the registry phone number; PO 7731 confirmed"). Empty reverts `"debtor check required"` (C52). It is stored on the application, emitted in `ApplicationApproved` and shown in the provenance card, so the approving validator is accountable for it.
2. **KYC source in the review panel (UI).** The review detail shows the debtor's KYC source: the latest `KYCStatusUpdated(debtor)` log's transaction `from`; if it equals the debtor, show an amber "Self-attested (testnet): identity not independently verified" badge, otherwise "Set by KYC admin <addr>". The Approve dialog has a required checkbox "Debtor identity verified off-chain" that enables the debtor-check field.
3. **Approval re-checks debtor KYC** (`"debtor not verified"`, C53), in case it expired after confirming.
4. **Production requirement (documented, not code):** deploy `ComplianceRegistry` with self-attest disabled so only `KYC_ADMIN` can verify wallets. Rejected alternative: a `requireAdminKycForDebtor` flag in `AssetOnboarding`, because the registry does not record the KYC source and cannot be changed, so the flag could not be enforced.

**Decision: confirm requires KYC, dispute does not.** Confirmation creates an obligation investors rely on, so the debtor must be identifiable. A dispute is protective (it only blocks approval), so it must not be blocked by an expired attestation.

**Decision: reservations are locks; history is separate.** `documentHash` and `refKey` are locked (`docHashOwner`, `refKeyOwner`) from submission while the application is open, and stay locked forever on `Tokenized`, `Repaid` and `WrittenOff` (plus `RWAFactory.tokenByDocHash` for tokenized documents). Locks are released on **every** non-tokenized terminal state (`Withdrawn`, `Rejected`, `Cancelled`, `Expired`) and when a resubmission changes them. Re-shopping is made visible instead of blocked: on every submit / resubmit that takes a lock, the application records `priorDocApp = lastAppByDoc[doc]` and `priorRefApp = lastAppByRefKey[refKey]` (when different from its own id), then sets `lastAppBy*[key] = id`. The review panel walks these links (up to 10 back) and shows each prior outcome prominently, e.g. "Same document as #3: Rejected by 0x9965...: Debtor signature missing" or "Same reference as #5: Withdrawn while InReview" (the pre-withdraw state is derived from that application's timeline). Reason: permanent locks on Rejected could not stop re-shopping (the issuer can withdraw just before a reject lands) and let anyone who submitted a document first (a squatter) lock the real issuer out forever with no remedy. With history, a squat is removed by a validator reject or an admin `cancel`, and the real issuer can then submit; a re-shopped work order is shown to the next validator with its full history.

### 2.3 Functions

All `string` length checks are on `bytes(s).length`. "now" is `block.timestamp`.

```solidity
// ---------- views
function getApplication(uint256 id) external view returns (Application memory);           // reverts "unknown application" if id == 0 || id > applicationCount
function getApplications(uint256 fromId, uint256 toId) external view returns (Application[] memory); // inclusive, clamps toId to applicationCount, max 100 per call: "range too large"
function getIssuer(address issuer) external view returns (IssuerProfile memory);
function issuerCount() external view returns (uint256);
function getIssuers(uint256 fromIndex, uint256 toIndex) external view returns (address[] memory addrs, IssuerProfile[] memory profiles);
//   0-based indices into issuerList, inclusive; clamps toIndex to issuerCount()-1; max MAX_PAGE per call: "range too large"; empty list -> empty arrays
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
function setServicer(address servicer_) external onlyRole(DEFAULT_ADMIN_ROLE);                      // != 0, C50; affects future tokenizations only
function setTokenAdmin(address tokenAdmin_) external onlyRole(DEFAULT_ADMIN_ROLE);                  // != 0, C51; affects future tokenizations only
function pause() external onlyRole(DEFAULT_ADMIN_ROLE);
function unpause() external onlyRole(DEFAULT_ADMIN_ROLE);
function grantRole(bytes32 role, address account) public override onlyRole(getRoleAdmin(role));
//   VALIDATOR_ROLE: C34 (not an issuer), C49 (not an admin). DEFAULT_ADMIN_ROLE: C47 (not an issuer), C48 (not a validator).
//   revokeRole / renounceRole are inherited unchanged; claims of a revoked validator stay until an admin releases them (6.7).

// ---------- issuer: applications
function submitApplication(SubmitParams calldata p) external whenNotPaused returns (uint256 id);
function resubmit(uint256 id, SubmitParams calldata p, string calldata note) external whenNotPaused;
function withdraw(uint256 id) external;                       // allowed while paused (exit path)

// ---------- debtor
function confirmOrder(uint256 id, bytes32 expectedTermsHash) external whenNotPaused;
function disputeOrder(uint256 id, string calldata reason) external;   // allowed while paused (protective)
function payOrder(uint256 id) external nonReentrant;                  // allowed while paused (repayment is the main exit path)

// ---------- validator
function claimReview(uint256 id) external whenNotPaused onlyRole(VALIDATOR_ROLE);
function releaseReview(uint256 id) external;                  // claimer or admin; allowed while paused
function requestChanges(uint256 id, string calldata note) external whenNotPaused;
function approve(uint256 id, RiskParams calldata params, string calldata debtorCheck) external whenNotPaused;
function reject(uint256 id, string calldata reason) external whenNotPaused;

// ---------- admin / issuer
function cancel(uint256 id, string calldata reason) external onlyRole(DEFAULT_ADMIN_ROLE);   // Submitted/InReview/ChangesRequested/Approved; allowed while paused
function tokenize(uint256 id) external nonReentrant whenNotPaused returns (address token);
function writeOff(uint256 id, string calldata reason) external onlyRole(DEFAULT_ADMIN_ROLE); // Tokenized + token Defaulted; allowed while paused

// ---------- anyone (housekeeping; allowed while paused)
function expire(uint256 id) external;              // pre-tokenization state and now >= dueDate
function reconcileSettled(uint256 id) external;    // Tokenized and token status Settled
```

#### `applyAsIssuer(companyName, profileHash)`
Checks C01, C02, C03, C50 (caller != servicer), C51 (caller != tokenAdmin), C04, C59 (Rejected: `now >= decidedAt + REAPPLY_COOLDOWN`), C05, C06. Effects: if status was `None`, push to `issuerList`; set `status = Pending`, `appliedAt = now`, `decidedAt = 0`, `profileHash`, `companyName` (exposure and limitOverride kept). Emit `IssuerApplied`.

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
Effects: `id = ++applicationCount`; store all fields; `state = Submitted`, `debtorStatus = Pending`, `revision = 1`, `submittedAt = now`; lock `docHashOwner[doc] = id`, `refKeyOwner[refKey] = id`; history: `priorDocApp = lastAppByDoc[doc]`, `priorRefApp = lastAppByRefKey[refKey]`, then `lastAppByDoc[doc] = id`, `lastAppByRefKey[refKey] = id`; `issuer.exposure += faceAmount`. Emit `ApplicationSubmitted`.

#### `resubmit(id, p, note)`
C22 caller is the issuer, C23 state == ChangesRequested, C08, C10, note 1..280 bytes (C28), then all submit checks on `p` with lock checks allowing the same id (`owner == 0 || owner == id`) and the exposure check computed as `exposure - old.faceAmount + p.faceAmount <= limit`.
Effects: release old locks that changed; lock new; for each key that changed, update history exactly as in submit (`priorDocApp` / `priorRefApp` overwritten with the new key's previous head unless it equals `id`); adjust exposure; overwrite terms (`debtor`, `debtorName`, `workOrderRef`, `faceAmount`, `dueDate`, `documentHash`, `refKey`); `revision += 1`; `state = Submitted`; `validator = address(0)`; `debtorStatus = Pending`; `debtorTermsHash = 0`; `submittedAt = now`. Emit `ApplicationResubmitted` (includes the new `workOrderRef` and `debtorName`, so a resubmit that changes only the debtor name is visible in the timeline; `debtorName` is not part of `termsHash`, but a resubmit always bumps the revision and so always requires a fresh debtor confirmation).

#### `withdraw(id)`
C22, state in {Submitted, InReview, ChangesRequested} else `"cannot withdraw"`. Effects: `state = Withdrawn`, `validator = 0`, `decidedAt = now`, release both locks, `exposure -= faceAmount`. Emit `ApplicationWithdrawn`.

#### `confirmOrder(id, expectedTermsHash)`
C24 caller is debtor, C25 state in {Submitted, InReview}, C26 `debtorStatus == Pending`, C27 debtor KYC-verified, C29 `expectedTermsHash == termsHash(id)`. Effects: `debtorStatus = Confirmed`, `debtorTermsHash = expectedTermsHash`. Emit `DebtorConfirmed`.

#### `disputeOrder(id, reason)`
C24, C25, C26, reason 1..280 bytes. Effects: `debtorStatus = Disputed`. Emit `DebtorDisputed`. The application state does not change; approval is blocked (C32).

#### `claimReview(id)`
`onlyRole(VALIDATOR_ROLE)`, C09, state == Submitted (`"not claimable"`), C30 validator != issuer and != debtor, C08 applied to the application's issuer (`"issuer not active"`). Effects: `validator = msg.sender`, `state = InReview`. Emit `ReviewClaimed`.

#### `releaseReview(id)`
state == InReview (`"not in review"`), caller is `validator` or has `DEFAULT_ADMIN_ROLE` (`"not claimer"`). Effects: `state = Submitted`, `validator = 0`. Emit `ReviewReleased(id, previousValidator, msg.sender)`.

#### C31 (shared by `requestChanges`, `approve`, `reject`)
In this order: C42 id known; state == InReview (`"not in review"`); `hasRole(VALIDATOR_ROLE, msg.sender)` (`"not validator"`); `msg.sender == app.validator` (`"not claimer"`). The role re-check means a validator whose role was revoked, or who renounced it (for example to apply as an issuer), can no longer act on applications it claimed earlier; the admin releases those claims with `releaseReview` (6.7 lists them).

#### `requestChanges(id, note)`
C09, C31, note 1..280. Effects: `state = ChangesRequested`, `validator = 0`. Emit `ChangesRequested`.

#### `approve(id, params, debtorCheck)`
C09, C31, C30 re-checked (`msg.sender != issuer && msg.sender != debtor`, `"conflict of interest"`), C08 (issuer still Approved), C32 `debtorStatus == Confirmed && debtorTermsHash == termsHash(id)` (`"debtor not confirmed"`), C53 `registry.isVerified(debtor)` (`"debtor not verified"`), C33 `dueDate > now` (`"due date passed"`), C52 `debtorCheck` 1..280 bytes (`"debtor check required"`), C-RISK `validateRiskParams(params)`. Effects: `risk = params`, `debtorCheck = debtorCheck`, `approvedBy = msg.sender`, `state = Approved`, `decidedAt = now`. `validator` keeps the approver. Emit `ApplicationApproved`.

#### `reject(id, reason)`
C09, C31, reason 1..280. Effects: `state = Rejected`, `decidedAt = now`, `exposure -= faceAmount`, release both locks (history in `lastAppBy*` / `prior*App` stays). Emit `ApplicationRejected`.

#### `cancel(id, reason)` (admin)
C57 state in {Submitted, InReview, ChangesRequested, Approved} (`"cannot cancel"`), reason 1..280. Allowed while paused. Effects: `state = Cancelled`, `validator = 0` unless the state was Approved (then it keeps the approver for provenance), `decidedAt = now`, release both locks, `exposure -= faceAmount`. Emit `ApplicationCancelled`. Use cases: abandoned or squatting applications, a suspended issuer's open applications, a debtor that entered administration after approval.

#### `expire(id)` (anyone)
C56 state in {Submitted, InReview, ChangesRequested, Approved} (`"cannot expire"`) and `now >= dueDate` (`"not expired"`). Allowed while paused. Effects: `state = Expired`, `validator = 0` unless Approved, `decidedAt = now`, release both locks, `exposure -= faceAmount`. Emit `ApplicationExpired(id, msg.sender)`. An application past its due date can never be approved or tokenized (C33), so this only cleans up.

#### `tokenize(id)`
C09, state == Approved (`"not approved"`), caller is issuer or has `DEFAULT_ADMIN_ROLE` (`"not issuer or admin"`), C08 issuer Approved, C10 issuer KYC-verified, C33 `dueDate > now`, C20b `factory.tokenByDocHash(documentHash) == 0`. Effects, all in this one transaction (state written first, external calls after, guarded by `nonReentrant`):

1. `state = Tokenized`, `tokenizedAt = now`.
2. `string memory symbol = string.concat("WO-", Strings.toString(id));` `string memory name = string.concat("Work Order ", a.workOrderRef);` Symbols are generated on chain so an issuer can never spoof an existing ticker such as `INV-ACME`.
3. `supply = faceAmount * TOKENS_PER_USDC_UNIT`.
4. `token = factory.createAsset(name, symbol, address(usdc), address(registry), address(this), supply, FACE_VALUE_PER_TOKEN, dueDate, documentHash)`. `AssetOnboarding` receives `DEFAULT_ADMIN_ROLE`, `ISSUER_ROLE`, `OPERATOR_ROLE` on the new token. `maxSupply == supply`.
5. `risk.setConfig(token, RiskEngine.Config({kind: CashFlow, listed: true, maxLtvBps, liqThresholdBps, liqBonusBps, discountRateBps, pdBps, lgdBps, maxPriceAge: 0}))` from the approved params. This is what makes the asset usable everywhere: `DefiLendingVault.depositCollateralAndBorrow` only requires `config.listed`, and `RWAMarketplace.buy` calls `risk.fairValue`, which reverts `"not listed"` otherwise. Neither the vault nor the marketplace has any other allow-list, so nothing else is needed.
6. `RWAAssetToken(token).mintAsset(a.issuer, supply)`. The token's `_update` re-checks that the issuer is verified.
7. Role hand-over on the token: `grantRole(OPERATOR_ROLE, servicer)`, `grantRole(DEFAULT_ADMIN_ROLE, tokenAdmin)` (the **current** values, read at tokenize time, so a later `setServicer` / `setTokenAdmin` applies to every token tokenized afterwards), `renounceRole(ISSUER_ROLE, address(this))`, `renounceRole(DEFAULT_ADMIN_ROLE, address(this))`. `AssetOnboarding` keeps `OPERATOR_ROLE` only (needed by `payOrder`). Existing tokens keep their roles; the token admin hands servicing over on them through the Roles card (token targets, 6.7).
8. `a.token = token`, `applicationIdByToken[token] = id`.
9. Emit `ApplicationTokenized(id, token, issuer, supply, symbol)`.

Listing on the marketplace is a separate, existing call by the issuer (`approve` then `RWAMarketplace.list`), because price and quantity are the issuer's commercial decision.

#### `payOrder(id)`
`nonReentrant`, **not** `whenNotPaused` (pausing onboarding must never force a default: the servicer can still `enterGrace` / `markDefaulted` on the token, which is not paused with onboarding). C24 caller is debtor, state == Tokenized (`"not payable"`), C35 `now >= dueDate` (`"not due yet"`), token status: `Defaulted` reverts `"asset defaulted"`, `Settled` reverts `"already settled"` (use `reconcileSettled`), C58 `token.hasRole(OPERATOR_ROLE, address(this))` (`"onboarding not operator"`). Effects (checks-effects-interactions):

1. `state = Repaid`, `repaidAt = now`, `exposure -= faceAmount`.
2. `usdc.safeTransferFrom(debtor, address(this), faceAmount)` (debtor must have approved `AssetOnboarding`).
3. `usdc.forceApprove(token, faceAmount)`; `token.fundSettlement(faceAmount)`.
4. If token status is `GracePeriod`: `token.cure()` (`curedFromGrace = true`).
5. `token.markSettled()` (succeeds: `now >= maturity == dueDate` and pool >= supply x face / 1e18 == faceAmount).
6. Emit `OrderPaid(id, debtor, token, faceAmount, curedFromGrace)`.

After this every holder can `redeem` at par and borrowers can `settleCollateral` through the vault (existing functions). `AssetOnboarding` never keeps a USDC balance between transactions (invariant I4).

**Known limitation (document in UI):** `Defaulted` is terminal in the existing token, so a debtor cannot pay after default and there is no recovery distribution. Early payment before the due date is not supported because `markSettled` requires maturity. A debtor can still pay after `graceEndsAt` as long as nobody has called `markDefaulted` (token still `GracePeriod`): `payOrder` cures and settles (forge test `test_payOrder_afterGraceEnd_beforeDefault`).

#### `reconcileSettled(id)` (anyone)
C42, C54: state == Tokenized (`"not tokenized"`), token status == Settled (`"not settled"`). Allowed while paused. Effects: `state = Repaid`, `repaidAt = now`, `exposure -= faceAmount`. Emit `OrderSettledExternally(id, token, msg.sender)`. No USDC moves (the token's settlement pool was funded by whoever settled it).

#### `writeOff(id, reason)` (admin)
C42, C55: state == Tokenized (`"not tokenized"`), token status == Defaulted (`"not defaulted"`), reason 1..280 (C28). Allowed while paused. Effects: `state = WrittenOff`, `decidedAt = now`, `issuer.exposure -= faceAmount`, `issuer.writtenOff += faceAmount`; locks stay. Emit `ApplicationWrittenOff(id, msg.sender, faceAmount, reason)`. Token holders and vault positions are unaffected (the token stays `Defaulted`, fair value face x (1 - LGD)).

### 2.4 Exposure accounting

`issuer.exposure` counts `faceAmount` of applications in `Submitted, InReview, ChangesRequested, Approved, Tokenized`. It is decreased on `Withdrawn, Rejected, Cancelled, Expired, Repaid` (by `payOrder` or `reconcileSettled`) and `WrittenOff`. A defaulted, unpaid work order stays in exposure until the admin writes it off. **Decision on write-off:** `writeOff` moves the amount from `exposure` into the separate, never-decreasing `writtenOff` counter. Reason: the exposure limit measures outstanding credit, so a closed loss should not block the issuer forever through an unrelated counter, but the loss must stay visible; the admin table shows `writtenOff` in red next to exposure, and the credit consequence (suspend, lower limit) is an explicit admin decision recorded on chain. The limit is checked at submit and resubmit only; lowering the limit later does not invalidate existing applications.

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
    address validator = 0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc;  // account 5: Platform validation desk (admin team)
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
- The seed sets `servicer = tokenAdmin = admin` (account 0). None of the SoD checks in 1.3 trip in the seed: account 0 holds `DEFAULT_ADMIN_ROLE` (bootstrap grant in the constructor) and is never granted `VALIDATOR_ROLE`; account 5 holds `VALIDATOR_ROLE` only.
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
| C09 | onboarding not paused | all except `withdraw`, `disputeOrder`, `payOrder`, `releaseReview`, `cancel`, `expire`, `reconcileSettled`, `writeOff`, admin setters and role management | everyone | `"EnforcedPause()"` (OZ custom error) | "Onboarding is paused by the platform admin." |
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
| C30 | `msg.sender != issuer && msg.sender != debtor` | `claimReview`, `approve` (re-check) | conflicted validator | `"conflict of interest"` | "You are the issuer or debtor on this work order." |
| C31 | state == InReview, then `hasRole(VALIDATOR_ROLE, msg.sender)`, then `msg.sender == app.validator` (in that order) | `requestChanges`, `approve`, `reject` | non-claimers, revoked / renounced validators | `"not in review"` (wrong state), `"not validator"` (role revoked or renounced), `"not claimer"` (wrong caller) | "Claim this application first" / "Claimed by <addr>." / "Your VALIDATOR_ROLE was revoked; an admin must release this claim." |
| C32 | `debtorStatus == Confirmed && debtorTermsHash == termsHash(id)` | `approve` | validator | `"debtor not confirmed"` | "Waiting for the debtor to confirm revision <n>" / "Debtor disputed: <reason>." |
| C33 | `dueDate > now` | `approve`, `tokenize` | validator, issuer, admin | `"due date passed"` | "The due date has passed; request changes or reject." |
| C34 | granting `VALIDATOR_ROLE`: target issuer status is `None` or `Rejected` | `grantRole` | admin | `"issuer cannot be validator"` | "This address is an issuer and cannot be a validator." |
| C35 | `now >= dueDate` | `payOrder` | early payer | `"not due yet"` | "Payable from <dueDate> (in <countdown>, chain time)." |
| C36 | token status not `Defaulted` | `payOrder` | late payer after default | `"asset defaulted"` | "The asset was marked defaulted; on-chain payment is closed." |
| C37 | token status not `Settled` | `payOrder` | debtor | `"already settled"` | "Already settled." |
| C38 | debtor USDC balance and allowance >= faceAmount | `payOrder` | debtor | `ERC20InsufficientBalance` / `ERC20InsufficientAllowance` (OZ custom errors) | "You need <amount> USDC (balance <bal>)." (approval is sent automatically) |
| C39 | state checks: `claimReview` needs `Submitted` -> `"not claimable"`; `releaseReview` needs `InReview` -> `"not in review"`; `withdraw` -> `"cannot withdraw"`; `tokenize` needs `Approved` -> `"not approved"`; `cancel` -> `"cannot cancel"` (C57); `expire` -> `"cannot expire"` (C56); `reconcileSettled`, `writeOff` need `Tokenized` -> `"not tokenized"`; `payOrder` needs `Tokenized` -> `"not payable"`; issuer admin fns -> `"bad issuer status"` | as listed | everyone | as listed | "Not available while the application is <state>." |
| C40 | `msg.sender == app.validator \|\| hasRole(DEFAULT_ADMIN_ROLE)` | `releaseReview` | others | `"not claimer"` | "Only the claimer or an admin can release." |
| C41 | caller is issuer or admin | `tokenize` | others | `"not issuer or admin"` | "Only the issuer or the platform admin can tokenize." |
| C42 | id in `1..applicationCount` | every id-taking fn and `getApplication` | everyone | `"unknown application"` | "Application not found." |
| C43 | `0 < min <= max <= 3650 days` | `setTenorBounds` | admin | `"bad tenor bounds"` | "Min tenor must be > 0 and <= max tenor (max 10 years)." |
| C44 | limit > 0 | `setDefaultExposureLimit` | admin | `"zero limit"` | "Default limit must be greater than 0." |
| C45 | address != 0 | `setServicer`, constructor | admin | `"zero address"` | "Enter a valid address." |
| C46 | `nonReentrant` on `tokenize` and `payOrder` (USDC and token calls); state written before external calls | `tokenize`, `payOrder` | re-entrant callers | `"ReentrancyGuardReentrantCall()"` | n/a |
| C47 | granting `DEFAULT_ADMIN_ROLE` on `AssetOnboarding`: target issuer status is `None` or `Rejected` | `grantRole` | admin | `"issuer cannot be admin"` | "This address is an issuer and cannot be an onboarding admin." |
| C48 | granting `DEFAULT_ADMIN_ROLE`: target has no `VALIDATOR_ROLE` | `grantRole` | admin | `"validator cannot be admin"` | "Revoke VALIDATOR_ROLE first: validators cannot be admins." |
| C49 | granting `VALIDATOR_ROLE`: target has no `DEFAULT_ADMIN_ROLE` | `grantRole` | admin (incl. self-grant) | `"admin cannot be validator"` | "Admins cannot approve credit (four-eyes rule). Use the Platform validation desk wallet." |
| C50 | servicer is not an issuer: `setServicer` target issuer status `None`/`Rejected`; `applyAsIssuer` caller != `servicer` | `setServicer`, `applyAsIssuer` | admin, servicer | `"servicer cannot be issuer"` | "The servicer cannot be an issuer." |
| C51 | token admin is not an issuer: `setTokenAdmin` target issuer status `None`/`Rejected` and != 0 (`"zero address"`); `applyAsIssuer` caller != `tokenAdmin` | `setTokenAdmin`, `applyAsIssuer` | admin, token admin | `"token admin cannot be issuer"` | "The token admin cannot be an issuer." |
| C52 | `debtorCheck` 1..280 bytes | `approve` | validator | `"debtor check required"` | "Describe how you verified the debtor's identity off-chain (required; public on chain)." |
| C53 | debtor KYC-verified at approval | `approve` | validator | `"debtor not verified"` | "The debtor's KYC expired since it confirmed; ask it to renew on the Onboarding tab." |
| C54 | state Tokenized and token status Settled | `reconcileSettled` | anyone | `"not tokenized"` / `"not settled"` | "Only for a tokenized order whose token is already Settled." |
| C55 | state Tokenized and token status Defaulted; reason 1..280 | `writeOff` | admin | `"not tokenized"` / `"not defaulted"` / `"bad note"` | "Write-off is only possible after the token is marked defaulted." |
| C56 | state in {Submitted, InReview, ChangesRequested, Approved} and `now >= dueDate` | `expire` | anyone | `"cannot expire"` / `"not expired"` | "Can expire from <dueDate> (chain time)." |
| C57 | state in {Submitted, InReview, ChangesRequested, Approved} | `cancel` | admin | `"cannot cancel"` | "Only open applications (before tokenization) can be cancelled." |
| C58 | `AssetOnboarding` holds `OPERATOR_ROLE` on the token | `payOrder` | debtor | `"onboarding not operator"` | "Payment processing is disabled for this token (AssetOnboarding lost OPERATOR_ROLE); contact the platform admin." |
| C59 | re-application after rejection: `now >= decidedAt + REAPPLY_COOLDOWN` | `applyAsIssuer` | rejected applicant | `"reapply cooldown"` | "You can re-apply from <date> (chain time)." |
| C60 | page size <= MAX_PAGE | `getApplications`, `getIssuers` | readers | `"range too large"` | n/a |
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
```

If emitting `ApplicationResubmitted` hits "stack too deep", emit from a storage pointer / helper (2.1); do not drop fields.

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

- **Source:** `getLogs` from `deployment.deployBlock`, chunked (reuse the `CHUNK`/`PARALLEL` approach of `use-activity.ts`), polled every `POLL_MS * 2`, merged with block timestamps (chain time).
- **Filtering algorithm** (most application events index only `id`, so personal filtering cannot use `issuer` / `debtor` topics directly):
  1. Derive the relevant application ids from state, not logs: `useApplications()` (paged `getApplications`) gives every application with its `issuer`, `debtor`, `validator`, `approvedBy`, `token`; the user's ids are those where it is issuer, debtor, current or past validator (`ReviewClaimed` with the `validator` topic = the connected wallet covers past claims), or all ids for validators / admins.
  2. Fetch `AssetOnboarding` logs with topic1 (`id`) = OR-list of those ids (viem `args: { id: [..] }`), batched in groups of 50 ids. Issuer-level events (`IssuerApplied`, `IssuerStatusChanged`) use the `issuer` topic.
  3. Token events: `getLogs` on the app's `token` address. Vault events: `asset` topic = token.
  4. Marketplace: first `Listed` with `asset` topic = token to collect listing ids, then `Filled` / `Cancelled` with `id` topic = those listing ids (neither event carries the asset).
  5. **Actor:** events without an actor field (token, vault, market events, and any event where the indexed address is not the caller) take the actor from the transaction's `from` via `getTransaction(txHash)`, batched (`Promise.all` in groups of 20) and cached by tx hash for the session.
- **Per-application timeline** (`useApplicationTimeline(id)`): ordered by `(blockNumber, logIndex)`; each entry has actor address (from the event when it carries the caller, otherwise tx `from`) + persona label, action label, optional note text, tx hash link, chain timestamp.
- **Notifications** (`useNotifications()`), for the connected wallet:

| Recipient | Triggering events |
|---|---|
| Issuer (`IssuerStatusChanged` by `issuer` topic; the rest by its application ids) | `IssuerStatusChanged`, `DebtorConfirmed`, `DebtorDisputed`, `ReviewClaimed`, `ChangesRequested`, `ApplicationApproved`, `ApplicationRejected`, `ApplicationCancelled`, `ApplicationExpired`, `ApplicationTokenized`, `Filled` on its listings (via `Listed` seller topic), `OrderPaid`, `OrderSettledExternally`, `ApplicationWrittenOff` |
| Debtor (its application ids) | `ApplicationSubmitted`, `ApplicationResubmitted` (action needed), `ApplicationApproved`, `ApplicationTokenized`, derived "due now" (chain time >= dueDate and state Tokenized), `StatusChanged` to Grace |
| Validator (`VALIDATOR_ROLE`; all ids) | `ApplicationSubmitted`, `ApplicationResubmitted` (queue), `DebtorConfirmed` / `DebtorDisputed` on apps it claimed, `ApplicationWithdrawn` / `ApplicationCancelled` on apps it claimed, `ReviewReleased` by admin, `RoleRevoked(VALIDATOR_ROLE, self)` |
| Admin (all ids) | `IssuerApplied`, `ApplicationApproved` (ready to tokenize), derived "overdue" (Tokenized, token Active, now >= dueDate), derived "expirable" (pre-tokenization, now >= dueDate), derived "settled out of band" (Tokenized, token Settled), derived "defaulted, not written off", derived "claims held by a non-validator" (InReview and `!hasRole(VALIDATOR_ROLE, validator)`) |

  Read state is a per-viewer convenience: `localStorage["rwa:notif:<chainId>:<address>"] = lastSeenBlock`, every access wrapped in try/catch; the list still renders (all unread) when storage is unavailable.

---

## 5. Off-chain documents (demo storage)

**Demo storage only.** Production: IPFS or S3 with access control (signed URLs, per-tenant authorization), malware scanning, rate limiting and retention policy. The demo API has no authentication and every document hash is public on chain, so **all uploaded documents are publicly downloadable**. Show exactly that sentence as a notice under every upload control ("Demo storage: all uploaded documents are publicly downloadable. Use fictitious documents only."). The demo server must not be exposed beyond localhost / a trusted network; the store cap below bounds disk use if it is.

### 5.1 `POST /api/documents` (`web/src/app/api/documents/route.ts`)
- `export const runtime = "nodejs"; export const dynamic = "force-dynamic";`
- Require a `content-length` header: missing (e.g. `Transfer-Encoding: chunked`) -> **411** `{ error: "content-length required" }` before reading the body. Browsers always send it for `FormData` uploads. Node's HTTP parser stops the body at the declared length, so the header bounds what `req.formData()` buffers.
- Reject `content-length` > 5 MiB + 64 KiB with **413** before parsing.
- **Store cap:** before parsing, if the store already holds >= 1,000 files or >= 500 MiB (computed with `readdir` + `stat`, cached for 10 s in module scope), respond **507** `{ error: "document store full" }`. When full, every upload gets 507, including re-uploads of an existing file (simple and safe for a demo).
- Parse `await req.formData()`; field name `file`; must be a `File`; else **400** `{ error: "file field required" }`.
- Size: `file.size` 1..5,242,880 bytes else **413** `{ error: "max 5 MB" }`.
- Type: allow only `application/pdf`, `image/png`, `image/jpeg`. Verify **magic bytes**, not only the declared type: PDF `25 50 44 46 2D` (`%PDF-`), PNG `89 50 4E 47 0D 0A 1A 0A`, JPEG `FF D8 FF`. Declared type and magic must agree, else **415** `{ error: "only PDF, PNG or JPEG" }`.
- `sha256` over the bytes (Node `crypto.createHash("sha256")`), hex lowercase. Extension from the detected type only: `pdf | png | jpg`.
- Path: `path.join(process.env.DOCUMENT_STORE_DIR ?? path.join(process.cwd(), ".data", "documents"), `${hex}.${ext}`)`. Filename derived **only** from the hash; never from user input. `mkdir -p` (recursive). If the file already exists, do not rewrite (idempotent). Write with `flag: "wx"` to a temp file `${hex}.${ext}.${crypto.randomUUID()}.tmp` in the same directory, then `rename` to the final name (atomic; concurrent uploads of the same file cannot collide; if the final name appeared meanwhile, delete the temp file and answer `existed: true`). Temp files are excluded from the cap count and from GET lookups.
- **200** `{ hash: "0x<64 hex>", size, contentType, existed: boolean }`.
- Errors: 4xx as above; 500 `{ error: "storage failed" }` with a server log line containing only the error code (no file content, no client IP).
- `web/.data/` is git-ignored (add `/.data/` to `web/.gitignore` and `web/.data/` to the root `.gitignore`). Add `DOCUMENT_STORE_DIR=` (empty placeholder) to `web/.env.example` (create it if missing) with a comment.

### 5.2 `GET /api/documents/[hash]` (`web/src/app/api/documents/[hash]/route.ts`)
- Normalize to lowercase; must match `/^0x[0-9a-f]{64}$/` else **400** `{ error: "bad hash" }`.
- Look for `<hex>.pdf`, `.png`, `.jpg` in that order; none -> **404** `{ error: "not found" }`.
- **200** body = file bytes; headers: `Content-Type` from the extension, `Content-Disposition: inline; filename="<hex>.<ext>"`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'`, `Cache-Control: private, max-age=31536000, immutable`, `Content-Length`. The sandbox CSP stops a crafted PDF or image from running script on the app origin. The verify agent checks that Chromium still renders the PDF inline with this header; if it does not, switch `Content-Disposition` to `attachment` (download) and keep the CSP, never drop the CSP.

Tests (vitest, `web/src/app/api/documents/route.test.ts`): magic-byte detection for each type and a mismatch; a request without `content-length` (chunked) -> 411; `content-length` above the limit -> 413; a file body above 5 MB with an honest header -> 413; store-full -> 507 (with a temp `DOCUMENT_STORE_DIR`); GET response carries the CSP header.

### 5.3 Client contract
- On-chain fields store the **sha256** as `bytes32` (`profileHash`, `documentHash`).
- `useDocumentUpload()` checks type and size in the browser first, computes sha256 locally with `crypto.subtle.digest`, uploads, and fails if the server hash differs ("Upload integrity check failed").
- `useDocumentVerification(hash)` downloads the file, recomputes sha256 and returns `"match" | "mismatch" | "missing" | "error"`; the review screen shows the result next to the document link.

---

## 6. Frontend

Style: keep the existing look (dark, emerald accent, `Card`, `Badge`, `Table`, `Tabs`, `Dialog`, `Tooltip` from `components/ui`, `section` + `h1` + muted subtitle, `ConnectGate`). shadcn `base-nova` on `@base-ui/react`: use the `render` prop, never `asChild`. Every page has `export const metadata = { title: "<Page> · RWA Vault" }` in its `page.tsx` and exactly one `h1`. Amounts via `lib/format.ts`. Addresses via `shortAddr` plus a copy button, and the persona label from `lib/demo-wallets.ts` when on 31337.

Every action button follows one pattern: `const g = guards.<action>(app, ctx); <Button disabled={!g.ok || isPending}>` with the reason rendered both in a `Tooltip` and as `text-xs text-muted-foreground` under the button when disabled. Toast labels are exactly the "Tx label" values below (e2e relies on them).

**Query parameters (Next 15):** any client component that calls `useSearchParams()` (`?app=` on `/issuer`, `/review`, `/debtor`; `?asset=` on `/market`, `/vault`) must be rendered inside a `<Suspense fallback={...}>` boundary **inside the owned client view** (e.g. `MarketView` wraps its `useSearchParams` child in `Suspense`), because the unowned `app/market/page.tsx` and `app/vault/page.tsx` are statically rendered and `pnpm build` fails with "useSearchParams() should be wrapped in a suspense boundary" otherwise. Owned pages (`/issuer`, `/review`, `/debtor`, `/journey`) follow the same rule.

Stable test hooks: application cards and rows carry `data-testid="app-<id>"`; the state badge inside carries `data-testid="app-state"` with the `AppState` name as text; the debtor badge `data-testid="debtor-status"`.

### 6.1 Display stage (shared, `lib/onboarding.ts`)

`displayStage(app, tokenStatus, now)` returns one of: `Submitted`, `In review`, `Changes requested`, `Approved`, `Rejected`, `Withdrawn`, `Cancelled`, `Expired`, `Tokenized`, `Overdue` (Tokenized, token Active, now >= dueDate), `Grace`, `Defaulted`, `Settled (reconcile)` (Tokenized, token Settled: settled out of band, awaiting `reconcileSettled`), `Repaid`, `Written off`. A pre-tokenization application with `now >= dueDate` shows its state badge plus an amber "Past due date: can be expired" chip. Badge colors: neutral (Submitted, In review), amber (Changes requested, Overdue, Grace, Settled (reconcile)), emerald (Approved, Tokenized, Repaid), red (Rejected, Defaulted, Written off), muted (Withdrawn, Cancelled, Expired).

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
| **Apply as issuer** (`applyAsIssuer`) | `Apply as issuer` | C01-C06, C50, C51, C59 pass (name entered, document uploaded) | C01-C06, C50, C51, C59 UI messages |

When status is Pending: "Waiting for platform admin approval." Rejected: reason + form to re-apply (disabled with the C59 date until the cooldown passes). Suspended: red alert with reason, all write actions below disabled with C08 message.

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
| **Expire** (shown only when past due and pre-tokenization) | `Expire application` | C56 | C56 message |

Cards of Cancelled / Expired / Rejected applications explain that the document and reference are free again and link "Submit again" (prefilled form; the next validator sees this application in the history).

**D. My tokens** (applications in Tokenized/Repaid): token symbol + address, supply, my balance, fair value, token status, settlement state.

| Button | Tx label | Enabled when | Disabled reason |
|---|---|---|---|
| **List on marketplace** (amount, price per token in USDC, live "discount to fair value" and "discount to face") | `Approve WO-<id> (1/2)` then `List on marketplace (2/2)` via `useCreateListing` | KYC-verified, amount > 0 and <= balance, price > 0, token Active or Grace | "Verify your wallet", "Amount exceeds your balance", "Enter a price", "Token is <status>" |
| **Cancel listing** | `Cancel listing` | own live listing | n/a |
| **Redeem at par** | `Redeem WO-<id>` | token Settled and balance > 0 | "Available after the debtor pays and the token settles." |

Live listings after settlement or default: listings do not escrow tokens and `RWAMarketplace` has no status check, so a live listing at 0.96 after settlement lets buyers take $1-redeemable tokens, and after default it still sells at 0.96 against a $0.40 fair value. Therefore: when the token is Settled or Defaulted and the issuer has a live listing, the My tokens row shows a red alert "You still have a live listing at $<p>; cancel it" with **Cancel listing**; the **Redeem at par** dialog lists live listings for that token with a **Cancel listing** button each and the warning "Redeeming leaves these listings unfillable; cancel them first", and its confirm button is disabled until the issuer either cancels them or ticks "I understand these listings will fail".

Fills table per listing from `useSellerListings(address)`: buyer, amount, USDC received, fair value at fill, tx link, time.

### 6.4 `/review` (review agent)

Page `h1`: "Review: Platform validation desk". Tabs: **Queue** (Submitted), **Mine** (InReview claimed by me), **All** (every state, read-only), with a count on each. Admin (who can never hold `VALIDATOR_ROLE`, C49) sees the page read-only plus **Release claim** and **Cancel** buttons. A wallet that holds claims but no longer has `VALIDATOR_ROLE` sees a red banner "Your VALIDATOR_ROLE was revoked or renounced; an admin must release your <n> claims" and every action disabled with the C31 message. Rows whose claimer is no longer a validator carry a "Claimer not a validator" chip.

Queue/Mine row: id, ref, issuer company + address, debtor name + address, amount, due date, debtor status, revision, age (chain time), conflict flag ("You are issuer/debtor", row action disabled).

Detail panel (`/review?app=<id>`):
- Document: link `/api/documents/<hash>` (opens new tab), sha256, verification badge from `useDocumentVerification` ("Hash matches on-chain record" / "MISMATCH" / "File missing from demo storage").
- Debtor confirmation: Pending / Confirmed (revision, tx link) / Disputed (reason). **Debtor KYC source**: from the latest `KYCStatusUpdated(debtor)` log's tx `from`: equal to the debtor -> amber "Self-attested (testnet): identity not independently verified"; otherwise "Set by KYC admin <addr>"; plus current KYC validity and expiry (chain time); if it expired since confirming, amber "Debtor KYC expired since confirming" (approve would revert C53).
- **History for this document and reference**: walk `priorDocApp` and `priorRefApp` (up to 10 back each) and list every prior application with id, issuer, final state, actor and reason, e.g. "Same document as #3: Rejected by 0x9965...: Debtor signature missing", "Same reference as #5: Withdrawn while InReview". Any prior Rejected / Withdrawn-while-InReview / Cancelled entry shows an amber "Possible re-shopping" banner at the top of the panel.
- Issuer: status, exposure `used / limit`, count of past applications by state, issuer profile document link.
- Timeline (same component as Journey, from `onboarding-shared`).
- **Risk parameter form** (percent inputs mapped to bps): PD (default 3.00%), LGD (60.00%), Discount rate (12.00%), Max LTV (70.00%), Liquidation threshold (80.00%), Liquidation bonus (5.00%). Inline bound errors (C-RISK). **Live preview** with `cashFlowFairValue` (lib/risk.ts) at chain now: fair value per token, discount to face, value of the whole order, max borrow per 1,000 tokens, liquidation threshold check `liq x (1 + bonus) < 100%`.

| Button | Tx label | Enabled when | Disabled reason |
|---|---|---|---|
| **Claim** | `Claim review` | validator, state Submitted, C30, C08, not paused | "Only validators can claim", C30/C08/C09 messages |
| **Release** | `Release review` | claimer or admin, InReview | C40 |
| **Approve** (dialog: required checkbox "Debtor identity verified off-chain" + debtor-check note 1..280 with public-data warning) | `Approve application` | claimer still validator (C31), C30, C32, C53, C33, C08, C52, C-RISK all pass | C31/C30/C32/C53/C33/C08/C52/C-RISK messages |
| **Request changes** (note dialog) | `Request changes` | claimer, InReview, note 1..280 | C31, C28 |
| **Reject** (reason dialog, destructive) | `Reject application` | claimer, InReview, reason 1..280 | C31, C28 |

### 6.5 `/debtor` (debtor-market agent)

List of applications where `debtor == connected`, newest first. Card: issuer company + address, ref, amount, due date + countdown, revision, stage, my response, document link + verification badge, issuer's resubmission note if any.

| Button | Tx label | Enabled when | Disabled reason |
|---|---|---|---|
| **Confirm work order** (dialog shows the exact terms: amount, due date, ref, document hash, revision; sends `confirmOrder(id, termsHash(id))` read at dialog open) | `Confirm work order` | C24-C27, not paused | C25/C26/C27/C09 messages |
| **Dispute** (reason dialog) | `Dispute work order` | C24-C26 | C25/C26 messages |
| **Pay <amount> USDC** (`useApproveAndSend`: approve USDC to `AssetOnboarding`, then `payOrder`) | `Approve USDC (1/2)` then `Pay work order (2/2)` | state Tokenized, C35-C38, C58 (**not** disabled by pause) | "Payable from <date> (in <countdown>)", C36, "Settled outside the app: use Reconcile", C58, "You need <amount> USDC (balance <bal>)" |
| **Reconcile settlement** (shown when token Settled and state Tokenized) | `Reconcile settlement` | C54 | C54 message |

When the token is in grace: amber "In grace until <graceEndsAt> (chain time): pay now to cure". After `graceEndsAt` but before default: "Grace ended; you can still pay until the servicer marks the asset defaulted." Status block after payment: "Paid on <date>, token settled; holders can redeem at par." After a mistaken confirm or dispute, the card shows the recovery path (2.2): "Ask the validation desk to request changes; the issuer resubmits and you can respond again."

### 6.6 `/journey` and `/journey/[id]` (journey-admin agent)

**`/journey`**
- **Acting as** panel (top, sticky on desktop): connected address, persona label (demo wallets on 31337), KYC status + expiry, USDC balance, chips for every role held: Platform admin, KYC admin, Risk admin, Price feeder, Operator, Validator, Issuer (<status>), Debtor (<n> work orders), Investor/Borrower/Lender (when it holds tokens / debt / shares). Below: **Your next actions**: the list from `nextActionsFor(applications, useGuardCtxMap(applications))` (6.9), each item = label, application id, short reason it is available, and a link to the exact screen (`/issuer?app=`, `/review?app=`, `/debtor?app=`, `/admin#onboarding`, `/market?asset=`, `/vault?asset=`, `/onboarding`). When empty: the most useful entry points ("Apply as issuer", "Verify wallet", "Browse market").
- **Demo wallet directory** (31337 only): table of accounts 0-5 with persona and address and the instruction "Switch MetaMask to this account to act as <persona>".
- **Applications**: every application as a horizontal stepper: `Submitted -> Debtor confirmed -> In review -> Approved -> Tokenized -> Listed -> Sold -> Borrowed against -> Due -> Repaid`; reached steps emerald with chain time; current step pulsing; branch outcomes (Changes requested, Disputed, Rejected, Withdrawn, Cancelled, Expired, Grace, Defaulted, Written off, Liquidated) shown as an amber/red node off the step where they happened. Click -> `/journey/<id>`.
- **Time machine** (31337 only, collapsible card): chain time now; buttons **+1 hour**, **+1 day**, **+7 days**, **Jump to due date of #<id>** (select) and custom seconds. Uses `useTimeTravel().advance(seconds)` (`evm_increaseTime` + `evm_mine`). Warning text: "Local anvil only. Advances chain time for everyone: KYC expires after 30 days, gold price is stale after 24 h, vault interest accrues." Hidden on any other chain. Toast label `Advance chain time`.

**`/journey/[id]`**
- Header: ref, issuer, debtor, amount, due date, display stage, token link (when tokenized).
- **Full timeline** from `useApplicationTimeline(id)` (onboarding events + joined token/market/vault events), each entry with actor persona, action, note, chain time, tx link.
- **Branch map**: every transition possible from the current state (from `allTransitions(app, ctx)`): action, who may perform it (persona + address), whether the connected wallet can (guard result + reason), and a deep link. This is how a human manually steers the journey: e.g. in InReview it lists "Validator 0x9965...: Approve / Request changes / Reject", "Issuer: Withdraw", "Debtor: Confirm / Dispute (if Pending)", "Admin: Release claim / Cancel", "Anyone: Expire (from <dueDate>)". When the debtor status is Confirmed or Disputed it also lists the recovery path "Debtor wants to change its response: Validator Request changes -> Issuer Resubmit (unchanged terms) -> Debtor responds again". In Tokenized it lists "Debtor: Pay", "Operator: Enter grace / Cure / Mark defaulted", "Risk admin: Re-rate PD", "Anyone: Reconcile settlement (if token Settled)", "Admin: Write off (if token Defaulted)".
- Provenance card: issuer, debtor, approving validator, approval date, risk params, debtor-check note, debtor KYC source, document link + verification, prior applications with the same document / reference.

### 6.7 Admin additions (journey-admin agent, `components/admin/**`)

New cards in the existing console (append below the current cards, anchor `#onboarding`):

1. **Roles & participants.** Form: address input + role select of (contract, role) pairs: `AssetOnboarding.VALIDATOR_ROLE`, `AssetOnboarding.DEFAULT_ADMIN_ROLE`, `ComplianceRegistry.KYC_ADMIN`, `RiskEngine.RISK_ADMIN`, `RiskEngine.PRICE_FEEDER`, and for each onboarded token `WO-<id>.OPERATOR_ROLE` and `WO-<id>.DEFAULT_ADMIN_ROLE` (servicing hand-over on existing tokens; enabled when the caller holds `DEFAULT_ADMIN_ROLE` on that token, i.e. is its token admin). Buttons **Grant** (`Grant role`) / **Revoke** (`Revoke role`). Enabled when the caller holds the role's admin role; disabled reasons: "Requires DEFAULT_ADMIN on <contract>", "Address already has this role" / "does not have this role", "You cannot revoke your own admin role here (lock-out protection)", and the SoD messages C34, C47, C48, C49 (mirrored in the guard before sending, e.g. selecting your own address with `VALIDATOR_ROLE` shows "Admins cannot approve credit (four-eyes rule). Use the Platform validation desk wallet."). Token targets: granting either role to that token's issuer is refused ("The issuer cannot service its own token"; UI-only, 1.3); revoking `OPERATOR_ROLE` from `AssetOnboarding` on a token whose application is Tokenized is refused ("AssetOnboarding needs OPERATOR_ROLE on WO-<id> to process the debtor's payment"). After revoking `VALIDATOR_ROLE` from an address (or when a holder renounced it), the card lists that address's open claims (InReview, `validator == addr`) with a **Release claim** (`Release review`) button each. Table of current holders per role from `useRoleHolders()`.
2. **Issuer applications.** Paged table from `useIssuers()` (`getIssuers`, 25 rows per page), filter chips by status, Pending first then by applied date: company, address, status, applied date, KYC, exposure / limit, written off (red when > 0), profile document link. Row actions: **Approve** (`Approve issuer`, Pending, C07), **Reject** (`Reject issuer`, Pending, reason), **Suspend** (`Suspend issuer`, Approved, reason), **Reinstate** (`Reinstate issuer`, Suspended, C07), **Set limit** (`Set exposure limit`, USDC input, 0 = default).
3. **Onboarding settings.** Default exposure limit (`Set default exposure limit`), min/max tenor in days (`Set tenor bounds`), servicer address (`Set servicer`, C45/C50), token admin address (`Set token admin`, C51; note "applies to tokens created from now on; use the Roles card for existing tokens"), **Pause** / **Unpause** onboarding (`Pause onboarding` / `Unpause onboarding`) with current state and the note "While paused: withdraw, dispute, pay, release, cancel, expire, reconcile and write-off still work."
4. **Open applications.** Rows in Submitted, InReview, ChangesRequested and Approved: **Cancel** (`Cancel application`, reason, all four states); Approved: **Tokenize** (`Tokenize`); InReview: **Release claim** (`Release review`), with the "Claimer not a validator" chip when applicable; past due date: **Expire** (`Expire application`). Filter chips by state and "issuer suspended".
5. **Onboarded asset servicing.** One row per Tokenized/Repaid/WrittenOff application: token, due date, chain-time status (Not due / Overdue by X / Grace ends in Y / Grace ended, payable until defaulted / Defaulted / Settled / Settled, needs reconcile / Written off), PD, fair value. When Overdue, a runbook hint: "Overdue but unpaid: at maturity the cash-flow fair value stops discounting time and rises to face x (1 - PD x LGD) (about $0.982 with PD 3%, LGD 60%) although the debtor has not paid. Consider Re-rate PD now."

| Button | Tx label | Enabled when | Disabled reason |
|---|---|---|---|
| **Enter grace** (`token.enterGrace`) | `Enter grace` | caller has OPERATOR on token, token Active, now >= dueDate, app not Repaid | "Not overdue yet (due <date>)", "Requires OPERATOR_ROLE on <symbol>", "Token is <status>" |
| **Cure** (`token.cure`) | `Cure` | OPERATOR, token GracePeriod | "Only during grace" |
| **Mark defaulted** (`token.markDefaulted`) | `Mark defaulted` | OPERATOR, GracePeriod, now >= graceEndsAt | "Grace runs until <time> (chain time)" |
| **Re-rate PD** (PD input with live fair value preview, keeps other params, `risk.setConfig`) | `Apply config` | RISK_ADMIN, bounds of RiskEngine | "Requires RISK_ADMIN" |
| **Reconcile settlement** (`reconcileSettled`) | `Reconcile settlement` | C54 | C54 message |
| **Write off** (reason dialog, destructive) | `Write off` | admin, C55 | "Only after Mark defaulted", "Requires DEFAULT_ADMIN on AssetOnboarding" |

The existing INV-ACME / GOLD-1G cards and the asset switcher stay exactly as they are.

### 6.8 Market, Vault, Portfolio additions (debtor-market agent)

- **Market** (`components/market/**`): asset cards and order book come from `useAllAssets()` (seed assets first in the existing order, then onboarded assets by application id); a newly tokenized asset appears on the next poll with no config change. Onboarded asset cards show a **Provenance** block: issuer company + address, debtor company + address, approving validator, application id (link `/journey/<id>`), approval date (chain time), due date, document link (`/api/documents/<hash>`) and sha256. `create-listing-form` lists all assets the wallet holds. `use-listings` resolves listing assets through `useAllAssets().byAddress` (listings on unknown assets stay hidden as today). Supports `?asset=<address>` to preselect.
- **Buy guard (`guards.buy`, onboarded assets only).** `RWAMarketplace` checks neither token status nor price, and listings do not escrow tokens, so the UI must. Inputs: listing (`seller`, `remaining`, `pricePerToken`), seller's token balance and allowance to the marketplace (read per listing in `use-listings`), token status, fair value, chain time, buyer KYC / USDC. **Blocks** (button disabled, reason shown): token Settled ("Token settled: holders redeem at par; this listing is stale"), token Defaulted ("Token defaulted: fair value $<fv>; this listing is stale"), seller balance < amount ("Seller holds only <bal>; listing cannot be filled"), seller allowance < amount ("Seller's approval is below this amount; listing cannot be filled"), plus the existing KYC / USDC checks. **Warns** (amber text above the confirm button, buying still allowed): price > fair value ("Price is <x>% above fair value"), token Overdue ("Past due date and unpaid"), token in Grace ("In grace period: default risk"). Unfillable listings are greyed in the order book with the reason and sorted last; listings on Settled / Defaulted tokens are hidden behind a "Show stale listings (<n>)" toggle. Seed assets (INV-ACME, GOLD-1G) keep their current order book, buy dialog and labels exactly (the demo e2e asserts on them after INV-ACME settles), so these guards are applied only where `source === "onboarding"`.
- **Vault** (`components/vault/**`): borrow panel asset picker, position cards, liquidation queue and settle-collateral iterate `useAllAssets()` + `useAccountAssets()`. Supports `?asset=<address>`. Max LTV / threshold come from each asset's RiskEngine config. **Borrow guard (`guards.borrow`, onboarded assets only):** blocks when the token is Settled ("Settled: use Settle collateral at par") or Defaulted ("Defaulted: no new borrowing"); warns when Overdue ("Past due date and unpaid: the fair value no longer discounts time (about face x (1 - PD x LGD)) although payment has not arrived; borrowing against it is risky") or in Grace ("In grace period: may default; fair value would drop to face x (1 - LGD)").
- **Portfolio** (`components/portfolio/**`): holdings, loans and redeem-at-par include onboarded assets.
- Hard constraint: for INV-ACME and GOLD-1G every existing label, button name, ordering and number in the demo stays identical (the demo e2e uses them: e.g. select option "INV-ACME", buttons "Deposit & borrow", "Settle collateral at par", "Redeem at par", holdings row text "INV-ACME").

### 6.9 Foundation API (exact names and signatures)

All hooks are `"use client"`, safe when disconnected or when `AssetOnboarding` is absent (return empty data, `isDeployed: false`, never throw, never `console.error`). Bigints for all on-chain numbers. Addresses checksummed.

`web/src/config/contracts.ts`: `Deployment` gains `AssetOnboarding?: \`0x${string}\``; `parseDeployment` validates it when present (invalid -> treated as absent), existing keys unchanged.

`web/src/lib/onboarding.ts`
```ts
export const ISSUER_STATUSES = ["None", "Pending", "Approved", "Rejected", "Suspended"] as const;
export type IssuerStatus = (typeof ISSUER_STATUSES)[number];
export const APP_STATES = ["None", "Submitted", "InReview", "ChangesRequested", "Approved", "Rejected", "Withdrawn", "Cancelled", "Tokenized", "Repaid", "WrittenOff", "Expired"] as const;
export type AppState = (typeof APP_STATES)[number];
export const DEBTOR_STATUSES = ["Pending", "Confirmed", "Disputed"] as const;
export type DebtorStatus = (typeof DEBTOR_STATUSES)[number];
export type DisplayStage = "Submitted" | "In review" | "Changes requested" | "Approved" | "Rejected" | "Withdrawn" | "Cancelled" | "Expired" | "Tokenized" | "Overdue" | "Grace" | "Defaulted" | "Settled (reconcile)" | "Repaid" | "Written off";

export type RiskParams = { pdBps: number; lgdBps: number; discountRateBps: number; maxLtvBps: number; liqThresholdBps: number; liqBonusBps: number };
export const RISK_BOUNDS: { pd: [number, number]; lgd: [number, number]; rate: [number, number]; ltv: [number, number]; liqMax: number; bonus: [number, number] }; // mirrors contract constants
export const DEFAULT_RISK_PARAMS: RiskParams; // 300, 6000, 1200, 7000, 8000, 500

export type Application = {
  id: bigint; issuer: Address; debtor: Address; validator: Address | null; approvedBy: Address | null;
  state: AppState; debtorStatus: DebtorStatus; revision: number;
  dueDate: bigint; submittedAt: bigint; decidedAt: bigint; tokenizedAt: bigint; repaidAt: bigint;
  faceAmount: bigint; documentHash: Hex; refKey: Hex; debtorTermsHash: Hex;
  priorDocApp: bigint; priorRefApp: bigint;   // 0n = none
  risk: RiskParams | null; token: Address | null; workOrderRef: string; debtorName: string; debtorCheck: string;
  /** keccak of current terms, computed client-side exactly like termsHash(id) */
  termsHash: Hex;
};
export type IssuerProfile = { address: Address; status: IssuerStatus; appliedAt: bigint; decidedAt: bigint; profileHash: Hex; exposure: bigint; limitOverride: bigint; writtenOff: bigint; effectiveLimit: bigint; companyName: string };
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
/** Wallet-level context, identical for every application (one per render). */
export type BaseGuardCtx = {
  account?: Address; chainId: number; now: bigint | undefined; paused: boolean;
  kycVerified: boolean; isOnboardingAdmin: boolean; isValidator: boolean; isRiskAdmin: boolean;
  me?: IssuerProfile;                // connected wallet's issuer profile
  config: OnboardingConfig;
  usdcBalance?: bigint;
};
export type TokenState = { status: AssetStatusCode; graceEndsAt: bigint; fairValue?: bigint; isOperator: boolean; isTokenAdmin: boolean; onboardingIsOperator: boolean };
export type ListingState = { id: bigint; seller: Address; remaining: bigint; pricePerToken: bigint; sellerBalance: bigint; sellerAllowance: bigint };
/** Per-application context = base + that application's issuer, debtor KYC, claimer role and token. */
export type GuardCtx = BaseGuardCtx & {
  issuer?: IssuerProfile;            // the application's issuer profile
  debtorVerified?: boolean;          // registry.isVerified(app.debtor) now (C53)
  claimerIsValidator?: boolean;      // hasRole(VALIDATOR_ROLE, app.validator) (C31 chip)
  token?: TokenState;
  listing?: ListingState;            // only for "buy"
  amount?: bigint;                   // only for "buy" / "borrow" / "redeem"
};
export type ActionId =
  | "applyAsIssuer" | "submit" | "resubmit" | "withdraw" | "tokenize" | "list"
  | "confirm" | "dispute" | "pay" | "reconcile"
  | "claim" | "release" | "requestChanges" | "approve" | "reject"
  | "cancel" | "expire" | "writeOff" | "approveIssuer" | "rejectIssuer" | "suspendIssuer" | "reinstateIssuer"
  | "enterGrace" | "cure" | "markDefaulted" | "rerate" | "buy" | "borrow" | "redeem";
/** "buy" and "borrow" may return { ok: true, warning } (6.8). */
export type GuardResult = Guard & { warning?: string };
export const guards: Record<ActionId, (app: Application | undefined, ctx: GuardCtx) => GuardResult>;
export type Transition = { action: ActionId; label: string; actor: "issuer" | "debtor" | "validator" | "admin" | "operator" | "riskAdmin" | "anyone"; actorAddress?: Address; href: string; guard: Guard };
/** Pure: assembles one application's ctx from already-fetched data (no hooks; safe in loops). */
export function buildGuardCtx(base: BaseGuardCtx, app: Application, issuerByAddr: Map<string /* lowercase */, IssuerProfile>, tokenByAddr: Map<string /* lowercase */, TokenState>, extra?: { debtorVerified?: boolean; claimerIsValidator?: boolean }): GuardCtx;
export function allTransitions(app: Application, ctx: GuardCtx): Transition[];                   // every edge from current state, whoever may act
export function nextActionsFor(apps: Application[], ctxById: Map<bigint, GuardCtx>): Transition[]; // only edges the connected wallet can take now
```

`web/src/lib/demo-wallets.ts`: `DEMO_WALLETS: { index: number; address: Address; persona: string }[]` (accounts 0-5 with the personas in section 7; only used when `chainId === 31337`) and `personaOf(address, chainId): string | undefined`.

`web/src/hooks/use-onboarding.ts`
```ts
export type OnboardingConfig = { address: Address; paused: boolean; minTenor: bigint; maxTenor: bigint; defaultExposureLimit: bigint; servicer: Address; tokenAdmin: Address; applicationCount: bigint; selfAttestEnabled: boolean /* registry.testnetSelfAttest() */ };
export function useOnboardingConfig(): { config: OnboardingConfig | undefined; isDeployed: boolean; isLoading: boolean; error: Error | null; refetch: () => void };
export function useApplications(filter?: { issuer?: Address; debtor?: Address; validator?: Address; states?: AppState[] }): { applications: Application[]; byId: Map<bigint, Application>; isLoading: boolean; error: Error | null; refetch: () => void }; // reads getApplications in pages of 100, newest first
export function useApplication(id: bigint | undefined): { application: Application | undefined; isLoading: boolean; error: Error | null; refetch: () => void };
export function useIssuer(address?: Address): { issuer: IssuerProfile | undefined; isLoading: boolean; refetch: () => void }; // defaults to connected wallet
export function useIssuers(opts?: { page?: number; pageSize?: number /* default 25, max 100 */; status?: IssuerStatus }): { issuers: IssuerProfile[]; total: number; isLoading: boolean; error: Error | null; refetch: () => void }; // getIssuers pages (one RPC per 100), Pending first
export function useOnboardingRoles(): { isDeployed: boolean; isOnboardingAdmin: boolean; isValidator: boolean; issuerStatus: IssuerStatus; isActiveIssuer: boolean; debtorApplicationCount: number; isLoading: boolean };
export function useUniquenessCheck(input: { documentHash?: Hex; debtor?: Address; workOrderRef?: string; selfId?: bigint }): { docOwner: bigint | undefined; refOwner: bigint | undefined; docTokenized: boolean; isLoading: boolean };
export function useBaseGuardCtx(): BaseGuardCtx;                       // wallet-level ctx: chain time, KYC, roles, config, USDC
export function useGuardCtx(app?: Application): GuardCtx;              // single-application screens; = buildGuardCtx(useBaseGuardCtx(), app, ...)
export function useGuardCtxMap(apps: Application[]): Map<bigint, GuardCtx>; // lists: one batched multicall for all issuers, debtor KYC, claimer roles and tokens, then buildGuardCtx per app
export function useApplicationHistory(app?: Application): { docHistory: Application[]; refHistory: Application[]; isLoading: boolean }; // walks priorDocApp / priorRefApp up to 10 back
export function useKycSource(address?: Address): { source: "self" | "admin" | "system" | "none" | undefined; setBy?: Address; expiresAt?: bigint; isLoading: boolean }; // latest KYCStatusUpdated log + tx.from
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
  approve(id: bigint, params: RiskParams, debtorCheck: string): Promise<TxResult | null>;
  reject(id: bigint, reason: string): Promise<TxResult | null>;
  tokenize(id: bigint): Promise<TxResult | null>;
  cancel(id: bigint, reason: string): Promise<TxResult | null>;
  expire(id: bigint): Promise<TxResult | null>;                       // "Expire application"
  reconcileSettled(id: bigint): Promise<TxResult | null>;             // "Reconcile settlement"
  writeOff(id: bigint, reason: string): Promise<TxResult | null>;     // "Write off"
  approveIssuer(issuer: Address): Promise<TxResult | null>;
  rejectIssuer(issuer: Address, reason: string): Promise<TxResult | null>;
  suspendIssuer(issuer: Address, reason: string): Promise<TxResult | null>;
  reinstateIssuer(issuer: Address): Promise<TxResult | null>;
  setIssuerExposureLimit(issuer: Address, limit: bigint): Promise<TxResult | null>;
  setDefaultExposureLimit(limit: bigint): Promise<TxResult | null>;
  setTenorBounds(minTenor: bigint, maxTenor: bigint): Promise<TxResult | null>;
  setServicer(servicer: Address): Promise<TxResult | null>;
  setTokenAdmin(tokenAdmin: Address): Promise<TxResult | null>;      // "Set token admin"
  setPaused(paused: boolean): Promise<TxResult | null>;
  grantRole(target: RoleTarget, account: Address): Promise<TxResult | null>;
  revokeRole(target: RoleTarget, account: Address): Promise<TxResult | null>;
  isPending: boolean;
};
export type RoleTarget =
  | { contract: "AssetOnboarding" | "ComplianceRegistry" | "RiskEngine"; role: "VALIDATOR_ROLE" | "DEFAULT_ADMIN_ROLE" | "KYC_ADMIN" | "RISK_ADMIN" | "PRICE_FEEDER" }
  | { contract: "Token"; token: Address; symbol: string; role: "OPERATOR_ROLE" | "DEFAULT_ADMIN_ROLE" };   // onboarded tokens only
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
export function useChainNowTicking(): bigint | undefined;  // latest block timestamp + whole seconds elapsed since that block was fetched (display countdowns only; ground rule 3)
export function useTimeTravel(): { canTravel: boolean; advance(seconds: number): Promise<boolean>; isPending: boolean }; // canTravel only on 31337; evm_increaseTime + evm_mine via the public client; toasts "Advance chain time"
```

`web/src/hooks/use-documents.ts`
```ts
export function useDocumentUpload(): { upload(file: File): Promise<{ hash: Hex; size: number; contentType: string } | null>; isUploading: boolean; error: string | null };
export function useDocumentVerification(hash: Hex | undefined): { result: "match" | "mismatch" | "missing" | "error" | undefined; isLoading: boolean };
export function documentUrl(hash: Hex): string; // `/api/documents/${hash}`
```

Shared components (`web/src/components/onboarding-shared/`): `AppStageBadge({ stage })`, `DebtorStatusBadge({ status, revision })`, `ApplicationTimeline({ entries, compact? })`, `JourneyStepper({ app, entries })`, `AddressLabel({ address })` (short address + persona + copy), `DocumentLink({ hash, showVerify? })`, `DocumentUploadField({ label, onUploaded })`, `GuardedButton({ guard, isPending, onClick, children, variant? })` (renders disabled reason), `ReasonDialog({ title, actionLabel, onSubmit, destructive? })` (1..280 chars with counter and public-data warning), `ChainCountdown({ target })`, `ApplicationHistory({ app })` (prior same-document / same-reference outcomes, 6.4), `KycSourceBadge({ address })`.

### 6.10 Existing wall-clock components (ownership of the chain-time switch)

Verified in the current code:

| File | Current behaviour | Owner and change |
|---|---|---|
| `components/market/use-now.ts` (`useNowSeconds`) | pure `Date.now()` ticker | **debtor-market**: re-implement `useNowSeconds` with the same signature `(intervalMs?) => bigint` on chain time (latest block timestamp + whole seconds elapsed since that block was fetched; before the first block arrives, return the last known value or `0n` and let callers show "Loading chain time"). This fixes `market-view.tsx` (maturity countdowns for all assets) and, transitively, `components/onboarding/kyc-status-card.tsx`, which imports `useNowSeconds` for the KYC expiry countdown; the unowned `kyc-status-card.tsx` itself is **not** edited (its other `Date.now()` is only a claim-hash nonce, allowed by ground rule 3). |
| `components/admin/use-admin-chain.ts` (`useChainNow`) | already chain-anchored (pending block + wall-clock interpolation); falls back to the wall clock only until the first pending block arrives | **journey-admin**: replace the pre-first-block fallback with the latest block timestamp from `useChainTime()` (no wall-clock fallback); everything else unchanged. |

Demo impact: demo numbers come from chain reads, so they do not change; countdown text for INV-ACME / GOLD-1G shifts by the warped 700 s only. The integrate agent proves this with `e2e/run.sh` (demo 10/10). E2E assertion after the onboarding warp (8.4 test 4): the KYC card's "expires in" for the issuer and the WO-n card's due status reflect chain time (WO-n shows Overdue / Repaid, not "Due in 6 days").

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
| 5 | `0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc` | **Platform validation desk (admin team)**: the platform's credit reviewer, a separate wallet from the platform admin (four-eyes rule, 1.1) | 1,000 USDC; `VALIDATOR_ROLE`; no KYC (not needed to review) |

MetaMask setup: import accounts 0-5 (keys in `.dev/anvil.log`), rename them "Admin", "A", "B", "Harbor (issuer)", "Summit (debtor)", "Validation desk". Connect each to the app once. After any chain restart: Settings > Advanced > Clear activity tab data.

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
| 7 | Validator (5) | Review > #1 detail: document "Hash matches"; debtor KYC source "Self-attested (testnet)" (amber, expected on the demo chain); no prior history; risk form PD 3%, LGD 60%, rate 12%, max LTV 70%, threshold 80%, bonus 5%; preview fair value about **$0.9797**/token > **Approve** > dialog: tick "Debtor identity verified off-chain", note `Called Summit AP desk; PO confirmed` > confirm | **Approved** ("admin approving": the platform's validation desk approves; the debtor check note appears in provenance) |
| 8 | Harbor (3) | Issuer > #1 > **Tokenize** | **Tokenized**; token **WO-1**, 50,000 tokens in Harbor's wallet; Market shows a WO-1 card with provenance; RiskEngine lists it |
| 9 | Harbor (3) | Issuer > My tokens > WO-1 > List `20000` at `0.96` > **List on marketplace** (approve + list) | Market order book shows WO-1 20,000 @ $0.96 (about 2% below fair value, 4% below face) |
| 10 | A (1) | (if fresh chain: Onboarding > self-attest + faucet) Market > WO-1 > **Buy** `5000` > **Approve & buy** | A pays **$4,800.00**, holds 5,000 WO-1; Harbor's fills table shows the fill |
| 11 | B (2) | (if fresh chain: self-attest + faucet) Vault > Lend > Supply `5000` | vault cash +5,000 |
| 12 | A (1) | Vault > Borrow > asset **WO-1** > collateral `5000`, borrow `2000` > **Deposit & borrow** | collateral value about $4,899, LTV about 40.8% (max 70%), HF about 1.96 |
| 13 | any (31337) | Journey > Time machine > **Jump to due date of #1** (or **+7 days**) | chain time past due; #1 stage **Overdue** |
| 14 | Summit (4) | Debtor > #1 > **Pay 50,000.00 USDC** (approve + pay) | #1 **Repaid**; WO-1 token **Settled**; fair value $1.0000; Harbor exposure back to 0 |
| 15 | A (1) | Vault > WO-1 position > **Settle collateral at par** | 5,000 redeemed for $5,000; debt (about $2,000 + interest) repaid; about $3,000 to A |
| 16 | Harbor (3) | Issuer > My tokens > WO-1 shows "You still have a live listing at $0.96; cancel it" > **Cancel listing** for the unsold 15,000 (**required**: otherwise anyone could still buy $1-redeemable tokens at $0.96) > **Redeem at par** `45000` | Harbor receives **$45,000.00**; total received 4,800 + 45,000 = 49,800 for a 50,000 order (200 USDC cost of early cash) |
| 17 | any | Journey > #1 | full timeline from submission to redemption with actors and chain times |

### 7.3 Alternative branches (each from a fresh application; use refs `SC-2026-0143`, `-0144`, ...)

| Branch | Steps | Expected |
|---|---|---|
| B1 Request changes -> resubmit | after step 6: Validator > **Request changes** "Amount does not match the signed PO; please attach page 2" > Harbor > Issuer > **Respond to changes**: amount `48000`, new PDF, note > **Resubmit** > Summit must **Confirm** again (rev 2) > Validator claims and approves | state goes InReview -> ChangesRequested -> Submitted (rev 2, debtor Pending) -> ... -> Approved; Approve was disabled with "Waiting for the debtor to confirm revision 2" until Summit re-confirmed |
| B2 Reject | Validator > **Reject** "Debtor signature missing" | **Rejected**; exposure released; document and ref are free again. Harbor resubmits the same document as a new application: the new application's review panel shows "Same document as #n: Rejected by 0x9965...: Debtor signature missing" and the amber "Possible re-shopping" banner |
| B3 Withdraw | Harbor > **Withdraw** while Submitted / InReview / ChangesRequested | **Withdrawn**; document and ref free to reuse; a resubmission shows "Withdrawn while InReview" in its history |
| B4 Debtor dispute (and recovery) | Summit > **Dispute** "We never ordered these items" | debtor **Disputed**; Validator's Approve disabled ("Debtor disputed: ..."); Validator rejects (B2) or requests changes (B1). Recovery from a mistaken dispute: Validator **Request changes** "Debtor asks to re-respond" > Harbor **Resubmit** with unchanged terms > Summit (rev 2, Pending) **Confirm** > Validator approves |
| B5 Issuer gate | another wallet applies, Admin **Reject**s it (it can re-apply after 1 day of chain time, C59); or Admin **Suspend**s Harbor | Rejected applicant cannot submit ("Issuer is Rejected"); suspended Harbor cannot submit / resubmit / tokenize, validators cannot claim or approve its apps (C08 text on each button); its open applications can be cancelled by the admin (B6); **Reinstate** restores |
| B6 Admin cancel | Admin > Open applications > any Submitted / InReview / ChangesRequested / Approved row > **Cancel** "Debtor entered administration" | **Cancelled**; claim cleared; Tokenize disabled; exposure and locks released |
| B7 Conflict of interest and SoD | Admin grants VALIDATOR to Summit (4) and Summit tries to claim its own work order; Admin tries to grant VALIDATOR to itself; Admin tries to grant onboarding DEFAULT_ADMIN to Harbor | Claim disabled "You are the issuer or debtor"; granting VALIDATOR to Harbor is refused ("issuer cannot be validator"); self-grant refused ("Admins cannot approve credit (four-eyes rule)..."); admin grant to Harbor refused ("issuer cannot be admin") |
| B8 Late -> grace -> pay (cure) | after step 13: Admin > Onboarded asset servicing > WO-n **Enter grace** (optionally **Re-rate PD** to 20%) > Summit **Pay** | token Grace (48 h) then payment cures and settles in one tx; timeline shows "Paid during grace (cured)" |
| B9 Late -> grace -> manual cure | Admin **Enter grace** then **Cure** (e.g. payment plan agreed off-chain) | token back to Active, still Overdue until paid |
| B10 Late -> default | Admin **Enter grace** > Time machine **+1 day** twice (48 h) > **Mark defaulted** | token **Defaulted**; fair value = face x (1 - LGD) = **$0.40**; Summit's Pay disabled ("on-chain payment is closed") |
| B11 Liquidation | with A's WO loan open (step 12), do B10 (or Re-rate PD to 50%) | A's HF < 1 (default: about 0.80), A appears in Vault > Liquidation queue; B **Liquidate** repays up to the allowed amount and receives WO tokens with the 5% bonus; if collateral runs out a **BadDebt** event shows reserve coverage |
| B12 Write off | after B10: Admin > Onboarded asset servicing > WO-n **Write off** "Debtor insolvent; recovery handled off-chain" | application **Written off**; Harbor's exposure drops by the face amount and "written off" shows it in red; token stays Defaulted; market listings on it are hidden as stale |
| B13 Out-of-band settlement | after step 13 on a fresh order: Admin (servicer) funds and settles WO-n directly (`cast send`: USDC `approve`, then token `fundSettlement` + `markSettled`; deliberately no UI, since this simulates settlement outside the app, e.g. the debtor paid by bank transfer) | stage **Settled (reconcile)**; Summit's Pay disabled ("Settled outside the app: use Reconcile"); anyone clicks **Reconcile settlement** -> **Repaid**, exposure released |
| B14 Expire | a Submitted order whose due date passes (Time machine) | "Past due date: can be expired" chip; anyone clicks **Expire** -> **Expired**; exposure and locks released |
| B15 Revoked validator | Validator claims #n; Admin > Roles > revoke `VALIDATOR_ROLE` from 0x9965... | Validator's Approve / Reject / Request changes disabled ("Your VALIDATOR_ROLE was revoked..."); the Roles card lists its open claim with **Release claim**; after release #n is back in the Queue; Admin re-grants the role |
| B16 Pause | Admin **Pause onboarding** while WO-n is overdue | Submit / Claim / Approve / Tokenize disabled ("Onboarding is paused"); Summit's **Pay** still works; Admin **Unpause** |

---

## 8. Test plan

### 8.1 Forge unit tests (`contracts/test/AssetOnboarding.t.sol`, extends `BaseTest`)

Setup deploys the full stack as `Deploy.s.sol` does (including the two role grants) with personas `admin`, `issuer`, `debtor`, `validator`, `outsider`, all KYC'd except where a test says otherwise.

Transitions (one test each, asserting state, fields, event with exact args, locks, history pointers and exposure):
`test_apply_pending`, `test_approveIssuer`, `test_rejectIssuer_thenReapply`, `test_suspend_reinstate`, `test_submit`, `test_confirm`, `test_dispute`, `test_claim`, `test_release_byClaimer`, `test_release_byAdmin`, `test_requestChanges`, `test_resubmit_resetsDebtor_bumpsRevision_movesReservations`, `test_approve` (stores `debtorCheck`, event carries it), `test_reject_releasesLocks_keepsHistory`, `test_withdraw_fromEachOpenState`, `test_cancel_fromEachOpenState_releases` (Submitted, InReview, ChangesRequested, Approved; claim cleared), `test_expire_fromEachPreTokenizedState`, `test_reconcileSettled_afterOutOfBandSettlement`, `test_writeOff_afterDefault_movesExposureToWrittenOff`, `test_history_priorDocApp_priorRefApp` (submit, reject, resubmit same doc by another issuer: `priorDocApp` = first id), `test_resubmit_onlyDebtorName_bumpsRevision_resetsDebtor_emitsName`, `test_getIssuers_paging`, `test_setTokenAdmin_appliesToFutureTokens`, `test_setServicer_appliesToFutureTokens`, `test_tokenize_byIssuer`, `test_tokenize_byAdmin`, `test_tokenize_effects` (symbol `WO-1`, supply, maxSupply, face 1e6, maturity = dueDate, RiskEngine config equals params with listed = true, issuer balance, roles: servicer OPERATOR, tokenAdmin DEFAULT_ADMIN, onboarding has OPERATOR only, nobody can mint), `test_payOrder_settles`, `test_payOrder_inGrace_cures_and_settles`, `test_payOrder_afterGraceEnd_beforeDefault` (warp past `graceEndsAt`, no `markDefaulted`, pay cures and settles), `test_payOrder_exposureReleased`, `test_onboardingHoldsNoUsdc`.

Checks (one `vm.expectRevert(bytes("..."))` test per row C01-C46 and each C-RISK string), including: `test_revert_validatorCannotApply`, `test_revert_adminCannotApply`, `test_revert_grantValidatorToIssuer`, `test_revert_debtorIsIssuer`, `test_revert_badRefCharset` (lowercase, space, 33 bytes), `test_revert_exposureLimit` (and resubmit delta), `test_revert_tenorTooSoon/TooFar` (with `vm.warp`), `test_revert_documentInUse`, `test_revert_documentAlreadyTokenized` (hash of an existing factory asset), `test_revert_referenceInUse_sameDebtor` + `test_ok_sameRef_otherDebtor`, `test_revert_confirmStaleTerms` (resubmit between read and confirm), `test_revert_confirmUnverifiedDebtor`, `test_ok_disputeUnverifiedDebtor`, `test_revert_conflictOfInterest`, `test_revert_revokedValidatorApprove` (claim, admin revokes VALIDATOR, approve / reject / requestChanges revert `"not validator"`, admin `releaseReview` succeeds), `test_revert_validatorRenouncedThenApplied` (claim, renounce, `applyAsIssuer` succeeds, approve reverts `"not validator"`), `test_revert_grantAdminToIssuer`, `test_revert_grantAdminToValidator`, `test_revert_grantValidatorToAdmin` (incl. self-grant), `test_revert_setServicerToIssuer`, `test_revert_setTokenAdminToIssuer`, `test_revert_servicerCannotApply`, `test_revert_approveWithoutDebtorCheck`, `test_revert_approveDebtorKycExpired`, `test_revert_reapplyCooldown`, `test_revert_payOrder_onboardingNotOperator`, `test_revert_payOrder_externallySettled` (then `reconcileSettled` succeeds), `test_revert_writeOff_notDefaulted`, `test_revert_expire_beforeDue`, `test_revert_cancel_tokenized`, `test_reshopping_withdrawBeforeReject` (issuer withdraws from InReview, resubmits the same doc: allowed, `priorDocApp` points to the withdrawn id), `test_squat_recovery` (outsider issuer submits victim's doc; admin cancels or validator rejects; victim submits successfully), `test_revert_approveWithoutConfirmation`, `test_revert_approveDisputed`, `test_revert_approveAfterDueDate`, `test_revert_notClaimer`, `test_revert_suspendedIssuerSubmit/Claim/Approve/Tokenize`, `test_revert_payBeforeDue`, `test_revert_payAfterDefault`, `test_revert_payTwice`, `test_paused_blocks_and_allows` (submit, confirm, claim, approve, tokenize revert; withdraw, dispute, **payOrder**, release, cancel, expire, reconcileSettled, writeOff still work), `test_reentrancy_payOrder` (deploy a test instance of `AssetOnboarding` whose `usdc` is a malicious ERC-20 mock that re-enters `payOrder` from `transferFrom`; expect `ReentrancyGuardReentrantCall`).

Integration (`contracts/test/OnboardingJourney.t.sol`): the full happy path of 7.2 with marketplace buy, vault borrow, warp, pay, `settleCollateral`, issuer redeem; exact USDC deltas asserted. Second test: default path ending in liquidation, `BadDebt` and `writeOff`. Third test: paused across the due date, debtor still pays and the token settles.

### 8.2 Fuzz and invariant

- Fuzz `submitApplication(faceAmount, dueDateOffset)`: accepted iff `0 < face <= limit - exposure` and `minTenor <= offset <= maxTenor`.
- Fuzz `validateRiskParams`: accepted params always pass `RiskEngine.setConfig` (policy is stricter than the engine).
- Invariant handler (`contracts/test/OnboardingInvariant.t.sol`) randomly calls every transition as random personas and warps time. Invariants:
  - I1 for each issuer, `exposure == sum(faceAmount of its apps in Submitted, InReview, ChangesRequested, Approved, Tokenized)` and `writtenOff == sum(faceAmount of its apps in WrittenOff)`; the handler includes out-of-band `fundSettlement` + `markSettled` by the servicer, `enterGrace` / `markDefaulted`, `reconcileSettled`, `writeOff`, `expire`, admin `cancel` from every open state, and `revokeRole` / `renounceRole` of validators;
  - I2 each non-zero `docHashOwner` / `refKeyOwner` entry points to an app in Submitted, InReview, ChangesRequested, Approved, Tokenized, Repaid or WrittenOff whose current doc/ref equals the key; every app in those states holds its locks;
  - I6 every application in InReview whose claimer lacks `VALIDATOR_ROLE` can only leave InReview via `releaseReview`, `withdraw`, `cancel` or `expire` (never approve / reject / requestChanges);
  - I7 no address simultaneously holds two roles forbidden by the SoD matrix (1.3) after any sequence of grants (renounce-then-apply is allowed only because the role is gone);
  - I3 for every tokenized app: `token.totalSupply() <= faceAmount * 1e12` and `== faceAmount * 1e12` until redemptions start; onboarding has no `ISSUER_ROLE` or `DEFAULT_ADMIN_ROLE` on it;
  - I4 `usdc.balanceOf(onboarding) == 0`;
  - I5 the handler's ghost transition log only contains edges of the state diagram in 2.2 (including `Tokenized -> Repaid` via `reconcileSettled` and `Tokenized -> WrittenOff`), and no application stays Tokenized once its token is Settled after the handler's reconcile step.

### 8.3 Existing suites
`forge test` (all existing tests unchanged and green), `pnpm -C web lint`, `pnpm -C web exec tsc --noEmit`, `pnpm -C web test` (vitest; add unit tests for `lib/onboarding.ts` (termsHash parity with the contract via a fixed vector produced by a forge test), `onboarding-guards.ts` (every guard, including buy / borrow block and warning cases, and `buildGuardCtx` / `nextActionsFor` with a multi-application `ctxById`), and the document route magic-byte detection), `pnpm -C web build`.

Address regression: after `scripts/dev-up.sh`, the eight existing keys of `deployments/31337.json` must equal the committed values (`jq` diff in the verify step).

### 8.4 E2E (`e2e/onboarding.spec.ts`, plus `e2e/fixtures/work-order-sample.pdf` and `e2e/fixtures/company-profile.pdf`)

- Runs after `demo.spec.ts` in the same `e2e/run.sh` invocation (Playwright orders files alphabetically; `demo` < `onboarding`) and also alone (`e2e/run.sh onboarding.spec.ts`). It must not assume a fresh chain: use balance deltas, find applications by ref, and have B supply its own liquidity.
- Wallets via `injectWallet` for accounts 0, 1, 2, 3, 4, 5. Time travel via `cast rpc evm_increaseTime` + `evm_mine`. Keep the cumulative warp of the file <= 14 days so every 30-day self-attestation made by `demo.spec.ts` and this file stays valid. Before any console-error smoke check that follows a warp, refresh the GOLD-1G spot (account 0, `RiskEngine.setPrice` via `cast send`) because it is stale after 24 h.
- Serial tests:
  1. issuer self-attests, uploads profile, applies; admin approves (UI); chain `getIssuer(3).status == Approved`;
  2. issuer submits `E2E-HAPPY-<runId>` 50,000 due in 7 days with the PDF; debtor self-attests and confirms; validator claims, checks "Hash matches", approves with defaults; issuer tokenizes; Market shows WO-n card with provenance (issuer, debtor, validator, application id);
  3. issuer lists 20,000 at 0.96; A buys 5,000 (pays 4,800); B faucets and supplies 5,000; A deposits 5,000 WO-n and borrows 2,000 (HF shown > 1.9);
  4. warp 7 days + 2 h; debtor pays; app Repaid, token Settled; A settles collateral; issuer redeems 45,000 (USDC delta 45,000);
  5. branch request-changes: new ref, validator requests changes with a note, issuer sees the note, resubmits with 48,000, Approve disabled with "Waiting for the debtor to confirm revision 2", debtor confirms rev 2, validator approves;
  6. branch reject: new ref, validator rejects; the issuer submits the same document again as a new application (allowed: locks are released on reject) and the validator's review panel shows "Same document as #n: Rejected by ...: <reason>" with the "Possible re-shopping" banner; while an application is still open, submitting its document from the form is blocked ("This document is already attached to application #n.");
  7. guards: A has no Issuer / Review / Debtor tabs and Journey is visible; issuer submits an order naming the validator (account 5) as debtor and the validator's **Claim** is disabled with "You are the issuer or debtor on this work order"; `/journey/<id>` shows the full timeline and the Acting-as panel lists the right next action for issuer, debtor and validator;
  8. smoke: Issuer, Review, Debtor, Journey render with zero console errors for their personas;
  9. branch dispute: new ref; debtor disputes "We never ordered these items"; validator claims; Approve disabled with "Debtor disputed: We never ordered these items"; validator rejects; resubmitting the same document as a new application shows "Same document as #n: Rejected" in the review panel;
  10. branch suspend: admin suspends the issuer (reason); on `/issuer` Submit and Tokenize (an Approved app) are disabled with "Issuer is Suspended; work orders are blocked."; validator's Claim on a Submitted app of that issuer is disabled with the same C08 text; admin reinstates; buttons re-enable;
  11. branch admin cancel: admin cancels an Approved application from Admin > Open applications; state Cancelled, Tokenize disabled, issuer exposure decreased by its face amount; plus SoD: the Roles card refuses granting VALIDATOR to account 0 with the C49 message;
  12. branch default: new order due in 2 days; confirm, approve, tokenize; issuer lists 2,000 at 0.96; A buys 1,000 and borrows 500 against it; warp 2 days + 2 h; stage Overdue; admin Enter grace; warp 48 h + 60 s; Mark defaulted; debtor's Pay disabled with "The asset was marked defaulted; on-chain payment is closed."; Market shows fair value $0.40 and the listing under "stale listings"; A is listed in Vault > Liquidation queue; admin Write off; stage Written off;
  13. pause: admin pauses; Submit disabled with "Onboarding is paused by the platform admin."; on test 12's defaulted order the debtor's Pay reason is still the C36 text, not the C09 text (pause never gates Pay; the enabled-while-paused case is covered by the forge test and the `guards.pay` vitest case); admin unpauses.
- After the warp in test 4: the issuer's KYC card shows an expiry about 23 days away (chain time) and the WO-n card shows the chain-time stage (6.10).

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

Unowned paths (`web/src/app/onboarding/**`, `web/src/components/onboarding/**`, other `web/src/components/*.tsx`, `SPEC.md`) are not changed; the KYC card's chain-time switch happens through `components/market/use-now.ts` (debtor-market, 6.10). Page files `app/market/page.tsx` and `app/vault/page.tsx` stay unowned; the `useSearchParams` Suspense boundary lives inside the owned client views (section 6 intro). A screen agent that needs a hook change asks the foundation agent (or records the gap in its hand-off); it does not edit foundation files.

Sequencing:
1. **contracts** (blocking): contract, tests, deploy append, ABI export, deployments copy. Hand-off: new address, `forge test` output, size report, confirmation the 8 existing addresses are unchanged.
2. **foundation**: hooks, libs, API routes, nav, header bell, shared components, against the generated ABI. Hand-off: `tsc`, lint, vitest, a manual `curl` upload / download check of the API.
3. **issuer, review, debtor-market, journey-admin** in parallel against section 6.9.
4. **integrate / verify**: build, `e2e/run.sh` (demo + onboarding), manual spot-check of branches B1-B11, `docs/DEMO.md` update.

Each agent's hand-off states: Changed (exact files), Verified (commands and results, and which were not run and why), Next / Blocked.

---

## 10. Review resolutions

Each review issue was checked against the code on `feature/asset-onboarding` (contracts in `contracts/src`, web in `web/src`) before changing this spec.

| # | Severity | Issue | Resolution |
|---|---|---|---|
| 1 | blocker | Revoked / renounced validator keeps powers over its claims (C31 lacked a role check); C30 only at claim | **Fixed.** C31 now checks state, then `hasRole(VALIDATOR_ROLE)` (`"not validator"`), then claimer, for `requestChanges`, `approve`, `reject`. C30 re-checked in `approve`. Admin releases a revoked validator's claims from the Roles card (6.7) and the Open applications card; Review shows a banner and chip. Tests `test_revert_revokedValidatorApprove`, `test_revert_validatorRenouncedThenApplied`, invariant I6, demo B15. |
| 2 | major | `payOrder` blocked by pause while the token can still be defaulted | **Fixed.** `payOrder` is `nonReentrant` only; added to the C09 exceptions; 6.5 Pay not disabled by pause; `test_paused_blocks_and_allows` covers `payOrder`; journey integration test 3; demo B16; e2e 13. Verified: `RWAAssetToken.enterGrace` / `markDefaulted` are gated only by `OPERATOR_ROLE` and token state. |
| 3 | major | Tokenized can get stuck (out-of-band settlement, revoked operator, default) | **Fixed.** New `reconcileSettled(id)` (anyone; Tokenized + token Settled -> Repaid, exposure released, `OrderSettledExternally`), new terminal `WrittenOff` via admin `writeOff(id, reason)` (token Defaulted; exposure moved to a new `writtenOff` counter; decision in 2.4), `payOrder` pre-check C58 `"onboarding not operator"`, Roles card refuses revoking AssetOnboarding's OPERATOR on Tokenized apps. I1 / I5 extended; demo B12, B13. |
| 4 | major | Re-shopping via withdraw-before-reject; squatting locks the real issuer out forever | **Fixed (history option).** Locks released on every non-tokenized terminal state, including Rejected; `lastAppByDoc` / `lastAppByRefKey` plus per-app `priorDocApp` / `priorRefApp` form a history chain shown in the review panel with a "Possible re-shopping" banner. Squats are cleared by reject or admin cancel. Tests `test_reshopping_withdrawBeforeReject`, `test_squat_recovery`, `test_history_priorDocApp_priorRefApp`; I2 updated; B2 / B3 and e2e 6 updated. |
| 5 | major | No admin exit for stale non-Approved applications | **Fixed.** Admin `cancel` from Submitted, InReview, ChangesRequested, Approved (C57 `"cannot cancel"`, clears claim); permissionless `expire(id)` after the due date into new terminal `Expired` (C56). 2.2 diagram, C39, 6.7 card renamed "Open applications", branch map, B6, B14 updated. |
| 6 | major | SoD gaps (issuer/validator as admin, admin self-grants VALIDATOR, issuer as servicer, Roles card) | **Fixed.** New 1.3 matrix and C47 `"issuer cannot be admin"`, C48 `"validator cannot be admin"`, C49 `"admin cannot be validator"`, C50 `"servicer cannot be issuer"` (setServicer and applyAsIssuer), C51 `"token admin cannot be issuer"`; Roles card mirrors them and refuses token-role grants to the token's issuer (UI-only, because token contracts are unmodified; stated in 1.3). Tests added for each. |
| 7 | major | Debtor confirmation can be faked with a self-attested sockpuppet | **Fixed with on-chain accountability plus UI; flag option rejected.** `approve` requires `debtorCheck` (C52) stored and emitted; approve re-checks debtor KYC (C53); review panel shows KYC source from the `KYCStatusUpdated` tx sender; Approve dialog has a required "Debtor identity verified off-chain" checkbox; limitation stated in 2.2. `requireAdminKycForDebtor` rejected: verified that `ComplianceRegistry.Identity` stores no KYC source and the registry may not be modified, so it cannot be enforced; production requirement is to deploy the registry with self-attest disabled. |
| 8 | major | Product ask "admin approving" not visible | **Fixed (naming, not self-grant).** Decision recorded in 1.1: approval is done by the "Platform validation desk (admin team)" wallet (account 5), separate from the superuser key; admin self-grant is refused on chain (C49) with an explanatory UI message. Persona renamed in 1.2, 2.5, 7.1, Review page heading; demo step 7 says "admin approving". |
| 9 | major | Market / vault UX after due, settle, default; `guards.buy` / `guards.borrow` unspecified; Overdue fair value rises | **Fixed.** Verified: `RWAMarketplace` has no status / price check and no escrow; `RiskEngine.fairValue` at `secs = 0` returns face x (1 - PD x LGD) (about $0.982 with defaults). `guards.buy` / `guards.borrow` specified in 6.8 (blocks and warnings, onboarded assets only so the INV-ACME demo is unchanged); stale listings greyed / hidden; step 16 makes Cancel listing required; Redeem dialog warns and gates on live listings; runbook hint to re-rate PD when overdue. |
| 10 | major | Existing wall-clock components contradict chain time | **Fixed with a narrower change than proposed.** Verified: `market/use-now.ts` is pure wall clock and is also what `onboarding/kyc-status-card.tsx` uses for the expiry countdown (its own `Date.now()` is only a claim-hash nonce); `admin/use-admin-chain.ts` is already pending-block anchored with a wall-clock fallback only before the first block. New 6.10: debtor-market re-implements `useNowSeconds` on chain time (fixes market and the KYC card without editing the unowned file); journey-admin removes the fallback. Ground rule 3 clarified; e2e assertion after the warp. |
| 11 | major | Test plan misses manual branches and edge cases | **Fixed.** E2E tests 9 (dispute), 10 (suspend / reinstate), 11 (admin cancel + SoD), 12 (overdue, grace, default, Pay disabled, $0.40, liquidation queue, write-off), 13 (pause). Forge tests added for every item listed (revoked validator, pay while paused, external settlement, withdraw-before-reject, SoD grants, debtorName-only resubmit, pay after grace end before default). Warp budget raised to 14 days with a GOLD price refresh note. |
| 12 | minor | Event filtering and actor derivation | **Fixed.** 4.3 states the algorithm (ids from `getApplications`, `id`-topic OR filter, `Listed(asset)` -> listing ids for `Filled` / `Cancelled`, actor from tx `from`, batched and cached). `ApplicationResubmitted` gains `workOrderRef` and `debtorName`. |
| 13 | minor | Document API exposure, no cap, chunked bypass, inline PDFs, temp collisions | **Fixed.** Notice reworded to "all uploaded documents are publicly downloadable"; 411 without content-length; 500 MiB / 1,000-file cap with 507; sandbox CSP on GET (with a verified fallback to `attachment`, never dropping the CSP); `randomUUID` temp names; vitest cases listed. Rate limiting is left to production (stated). |
| 14 | minor | Unbounded `issuerList` | **Fixed.** `getIssuers(from, to)` capped at 100; 1-day re-apply cooldown after rejection (C59); admin table paginated, filterable, Pending first. |
| 15 | minor | `nextActionsFor` / `useGuardCtx` contract inconsistent | **Fixed.** `BaseGuardCtx` + per-app `GuardCtx`, pure `buildGuardCtx`, `useGuardCtxMap(apps)`, `nextActionsFor(apps, ctxById)`; 6.6 updated. |
| 16 | minor | `useSearchParams` without Suspense on unowned static pages | **Fixed.** Rule added in the section 6 intro and section 9: the boundary lives inside the owned client views; page files stay unowned. |
| 17 | minor | Immutable `platformAdmin`; servicer change does not reach existing tokens | **Fixed.** `platformAdmin` replaced by settable `tokenAdmin` (`setTokenAdmin`, `TokenAdminSet`, C51), read at tokenize; Roles card gains `(WO-n, OPERATOR_ROLE)` and `(WO-n, DEFAULT_ADMIN_ROLE)` targets for servicing hand-over on existing tokens. |
| 18 | minor | Debtor response recovery undocumented; approve does not re-check debtor KYC | **Fixed.** Recovery path documented in 2.2, the 6.6 branch map, the 6.5 debtor card and demo B4; `approve` re-checks `registry.isVerified(debtor)` (C53) and the review panel warns when the debtor's KYC expired since confirming. |

---

## 11. Foundation API (as built)

Built by the foundation agent on `feature/asset-onboarding` (commit `d7f6d1e`). Screen agents import from these paths; signatures below are exact. Everything in 6.9 exists with the spec's signature; **additions** (optional fields, extra helpers) are marked "+". Hooks are `"use client"`, return empty data / `isDeployed: false` when `AssetOnboarding` is absent, never throw and never `console.error`. All on-chain numbers are `bigint` (risk params are `number` bps, as in 6.9).

### 11.1 Deviations from 6.9 (with reasons)

| Item | As built | Reason |
|---|---|---|
| `OnboardingConfig` | defined in `lib/onboarding.ts`, re-exported from `hooks/use-onboarding.ts` | `lib/onboarding-guards.ts` (pure) needs the type without importing a hook module |
| `BaseGuardCtx` | + `loading?: boolean`, + `isDeployed?: boolean` | `config` is non-optional in 6.9; while it loads, `useBaseGuardCtx` passes a zero config plus `loading: true`, and every guard returns "Loading…" (never passes on placeholder data) |
| `GuardCtx` | + `issuerVerified?`, `balance?`, `disputeReason?`, `note?`, `riskParams?`, `debtorCheck?` | C07 / C10 when the admin acts for an issuer; list / redeem balance checks; C32 text "Debtor disputed: <reason>"; dialogs can run the same guard over their form inputs (checked only when provided) |
| `buildGuardCtx` `extra` | + `issuerVerified?` | as above |
| `guards.list` | amount / balance checks only when `ctx.amount` / `ctx.balance` are provided | lets `allTransitions` and `nextActionsFor` offer "List on marketplace" before an amount is typed |
| `guards.buy` without `ctx.listing` | `{ ok: false, reason: "Pick a listing on the Market." }` | branch map shows Buy as an entry point; the real check runs per listing |
| `nextActionsFor` | excludes `buy`, `borrow`, `rerate`, `redeem` | they are always available to many wallets and would flood "Your next actions"; they still appear in `allTransitions` (branch map) |
| `useUniquenessCheck` | an owner equal to `selfId` is reported as `0n` | resubmit: the application's own locks are not conflicts (C20 / C21 `owner == id`) |
| `useApplications({ validator })` | matches `validator` **or** `approvedBy` | "current or past validator" (4.3 step 1) without an extra log scan |
| `useIssuer` | `effectiveLimit` = `exposureLimitOf(addr)` read from chain | exact contract value |
| `useAllAssets` | factory assets that are neither seed (`INV_ACME`, `GOLD_1G`) nor onboarded (`applicationIdByToken == 0`) are omitted | no provenance / unknown origin; the type has only `"seed" | "onboarding"` |
| `useNotifications` derived items | `blockNumber: 0n`, `unread: false`, `actionNeeded: true`, listed first | state-based items have no block; counting them as unread would keep the badge non-zero forever. The bell shows them in an "Action needed" section |
| Notifications | the connected wallet's own actions are never notified | noise |
| `useSellerListings` | returns non-cancelled listings (remaining may be `0n` when fully filled), newest first | fills history stays visible |
| `use-activity.ts` onboarded assets (6.9 last paragraph) | **not done** | changing the demo activity feed was left out of this pass to avoid demo risk; `ActivityItem` is unchanged. Open item for the foundation owner |
| Placeholder pages | `/issuer`, `/review`, `/debtor`, `/journey` + `/journey/[id]` | the notification bell links to `/journey/<id>`; the placeholder prevents a 404 until journey-admin replaces it |
| `web/.env.example` `DOCUMENT_STORE_DIR=` | **not added** | the file is blocked by this environment's permission rules; the route reads `process.env.DOCUMENT_STORE_DIR` (empty / unset = `web/.data/documents`) |

### 11.2 `web/src/lib/onboarding.ts` (pure)

```ts
export const ISSUER_STATUSES; export type IssuerStatus;            // as 6.9
export const APP_STATES; export type AppState;                      // as 6.9
export const DEBTOR_STATUSES; export type DebtorStatus;             // as 6.9
export type DisplayStage;                                           // as 6.9
export const APP_STATE_LABELS: Record<AppState, string>;            // + "InReview" -> "In review", ...
export const OPEN_STATES: readonly AppState[];                      // + Submitted, InReview, ChangesRequested, Approved
export const EXPOSURE_STATES: readonly AppState[];                  // + 2.4
export const TERMINAL_STATES: readonly AppState[];                  // +
export function appStateFromCode(code: number | bigint): AppState;  // +
export function issuerStatusFromCode(code: number | bigint): IssuerStatus; // +
export function debtorStatusFromCode(code: number | bigint): DebtorStatus; // +
export type RiskParams; export const RISK_BOUNDS; export const DEFAULT_RISK_PARAMS; // as 6.9
export function validateRiskParams(p: RiskParams): { ok: true } | { ok: false; field: keyof RiskParams; reason: string };
export type Application; export type IssuerProfile; export type SubmitInput; export type OnboardingConfig; // as 6.9
export type RawApplication; export type RawIssuerProfile;           // + viem-decoded structs
export function toApplication(raw: RawApplication, chainId: number, onboarding: Address): Application; // +
export function toIssuerProfile(address: Address, raw: RawIssuerProfile, defaultExposureLimit: bigint): IssuerProfile; // +
export function refKeyOf(debtor: Address, workOrderRef: string): Hex;
export function termsHashOf(chainId: number, onboarding: Address, app: Pick<Application, "id" | "revision" | "issuer" | "debtor" | "faceAmount" | "dueDate" | "documentHash" | "refKey">): Hex;
export const MAX_REF_LENGTH = 32; export const MAX_NAME_LENGTH = 64; export const MAX_NOTE_LENGTH = 280; // +
export function normalizeRef(input: string): string;
export function byteLength(s: string): number;                      // + UTF-8 bytes (contract checks bytes)
export function isValidNote(note: string | undefined): boolean;     // + C28
export function displayStage(app: Application, tokenStatus: AssetStatusCode | undefined, now: bigint): DisplayStage;
export function isExpirable(app: Pick<Application, "state" | "dueDate">, now: bigint | undefined): boolean; // + amber chip rule
export type StageTone = "neutral" | "amber" | "emerald" | "red" | "muted"; // +
export const STAGE_TONES: Record<DisplayStage, StageTone>;          // + 6.1 colours
export const tokenSymbolOf: (id: bigint) => string;                 // + "WO-<id>"
export function dueText(dueDate: bigint, now: bigint | undefined): string; // + "due in 6d 23h"
export const REVERT_MESSAGES: Record<string, string>;               // every AssetOnboarding revert string (unit-tested against the .sol)
export function revertMessage(reason: string): string;              // +
export function applicationSummary(app: Pick<Application, "workOrderRef" | "faceAmount" | "dueDate">): string; // +
export function issuerLabel(p: Pick<IssuerProfile, "companyName" | "address"> | undefined, fallback?: Address): string; // +
```

### 11.3 `web/src/lib/onboarding-guards.ts` (pure)

```ts
export type Guard; export type BaseGuardCtx; export type TokenState; export type ListingState; export type GuardCtx; // 6.9 + 11.1
export type ActionId; export type GuardResult; export type Transition;                                              // as 6.9
export const guards: Record<ActionId, (app: Application | undefined, ctx: GuardCtx) => GuardResult>;
//   Issuer-admin guards (approveIssuer, rejectIssuer, suspendIssuer, reinstateIssuer) take app = undefined and
//   ctx.issuer = the TARGET issuer profile, ctx.issuerVerified = its KYC.
//   pay / dispute / withdraw / release / cancel / expire / reconcile / writeOff are never blocked by pause.
export const MSG: { readonly [k: string]: string };                 // + shared UI messages (section 3 texts)
export const notAvailable: (state: AppState) => string;             // + "Not available while the application is <state>."
export const issuerBlocked: (status: string) => string;             // + C08 text
export const onlyDebtor: (debtor: Address) => string;               // + C24 text
export type SubmitCheckInput = Partial<SubmitInput> & { selfId?: bigint; oldFaceAmount?: bigint; docOwner?: bigint; refOwner?: bigint; docTokenized?: boolean }; // +
export function checkSubmitInput(input: SubmitCheckInput, ctx: BaseGuardCtx): Guard;               // + C11-C21 in contract order, chain time
export function checkIssuerApplication(companyName: string, profileHash: string | undefined): Guard; // + C05, C06
export function buildGuardCtx(base: BaseGuardCtx, app: Application, issuerByAddr: Map<string, IssuerProfile>, tokenByAddr: Map<string, TokenState>, extra?: { debtorVerified?: boolean; claimerIsValidator?: boolean; issuerVerified?: boolean }): GuardCtx;
export function allTransitions(app: Application, ctx: GuardCtx): Transition[];
export function recoveryHint(app: Application): string | undefined;  // + 2.2 debtor re-respond path text
export function nextActionsFor(apps: Application[], ctxById: Map<bigint, GuardCtx>): Transition[];
```

Transition `href`s: issuer `/issuer?app=<id>`, debtor `/debtor?app=<id>`, validator `/review?app=<id>`, admin / operator / risk admin `/admin#onboarding`, anyone `/journey/<id>`, buy `/market?asset=<token>`, borrow `/vault?asset=<token>`.

### 11.4 Other pure modules

`web/src/lib/demo-wallets.ts`: `DEMO_WALLETS: { index: number; address: Address; persona: string }[]`; `personaOf(address: string | undefined | null, chainId: number): string | undefined` (31337 only).

`web/src/lib/documents.ts` (shared by the API and the browser): `MAX_DOCUMENT_BYTES`, `MAX_REQUEST_BYTES`, `STORE_MAX_FILES`, `STORE_MAX_BYTES`, `DEMO_STORAGE_NOTICE` (exact 5 notice), `type DocumentKind`, `DOCUMENT_KINDS`, `ALLOWED_CONTENT_TYPES`, `DOCUMENT_ACCEPT`, `detectDocumentKind(bytes: Uint8Array): DocumentKind | undefined`, `kindMatchesDeclared(kind: DocumentKind | undefined, declared: string): boolean`, `normalizeDocumentHash(input: string | undefined | null): Hex | undefined`, `isValidDocumentHash(input: string | undefined | null): input is Hex`, `STORED_FILE_RE`, `CONTENT_TYPE_BY_EXT`, `precheckDocument(file: { size: number; type: string }): string | undefined`, `documentUrl(hash: Hex): string`.

`web/src/lib/logs.ts` (chunked raw `eth_getLogs` with OR topic filters, used by the event hooks): `LOG_CHUNK`, `LOG_PARALLEL`, `type TopicFilter`, `mapLimit`, `blockRanges`, `topicOf(value: bigint | Address): Hex`, `chunk<T>(items, size): T[][]`, `getLogsChunked(client, { address, topics?, fromBlock, toBlock }): Promise<Log[]>`, `byBlockAndIndex`, `txSenders(client, chainId, hashes): Promise<Map<string, Address>>` (cached), `blockTimestamps(client, blockHashes): Promise<Map<string, bigint>>` (cached by block hash, safe across anvil restarts), `resetLogCaches(): void`.

### 11.5 Hooks

`web/src/hooks/use-onboarding.ts`
```ts
export type { OnboardingConfig };
export const VALIDATOR_ROLE: Hex; export const DEFAULT_ADMIN_ROLE: Hex;                                   // +
export function useOnboardingAddresses(): { onboarding: Address | undefined; lens: Address | undefined; chainId: number; isDeployed: boolean }; // +
export function useOnboardingConfig(): { config: OnboardingConfig | undefined; isDeployed: boolean; isLoading: boolean; error: Error | null; refetch: () => void };
export type ApplicationsFilter = { issuer?: Address; debtor?: Address; validator?: Address; states?: AppState[] };
export function useApplications(filter?: ApplicationsFilter): { applications: Application[]; byId: Map<bigint, Application>; isLoading: boolean; error: Error | null; refetch: () => void };
//   AssetOnboardingLens.getApplications in pages of 100 (falls back to multicall getApplication without the lens); newest first; polled POLL_MS.
export function useApplication(id: bigint | undefined): { application: Application | undefined; isLoading: boolean; error: Error | null; refetch: () => void };
export function useIssuer(address?: Address): { issuer: IssuerProfile | undefined; isLoading: boolean; refetch: () => void };
export function useIssuers(opts?: { page?: number; pageSize?: number; status?: IssuerStatus }): { issuers: IssuerProfile[]; total: number; isLoading: boolean; error: Error | null; refetch: () => void };
//   page is 0-based; pageSize default 25, max 100; order Pending, Approved, Suspended, Rejected, then newest appliedAt.
export function useOnboardingRoles(): { isDeployed: boolean; isOnboardingAdmin: boolean; isValidator: boolean; issuerStatus: IssuerStatus; isActiveIssuer: boolean; debtorApplicationCount: number; isLoading: boolean };
export function useUniquenessCheck(input: { documentHash?: Hex; debtor?: Address; workOrderRef?: string; selfId?: bigint }): { docOwner: bigint | undefined; refOwner: bigint | undefined; docTokenized: boolean; isLoading: boolean };
export function useBaseGuardCtx(): BaseGuardCtx;
export function useGuardCtxMap(apps: Application[]): Map<bigint, GuardCtx>;
//   one multicall: per issuer getIssuer + exposureLimitOf + isVerified; per debtor isVerified; per claimer hasRole(VALIDATOR);
//   per token status, graceEndsAt, RiskEngine.fairValue, hasRole(OPERATOR / DEFAULT_ADMIN, me), hasRole(OPERATOR, AssetOnboarding), balanceOf(me) -> ctx.balance.
export function useGuardCtx(app?: Application): GuardCtx;
export function useApplicationHistory(app?: Application): { docHistory: Application[]; refHistory: Application[]; isLoading: boolean };
export function useKycSource(address?: Address): { source: "self" | "admin" | "system" | "none" | undefined; setBy?: Address; expiresAt?: bigint; isLoading: boolean };
```

`web/src/hooks/use-onboarding-actions.ts`
```ts
export type RoleTarget;                                              // as 6.9
export const ROLE_HASHES: Record<RoleTarget["role"], Hex>;          // +
export function roleTargetLabel(t: RoleTarget): string;              // + "AssetOnboarding.VALIDATOR_ROLE" / "WO-3.OPERATOR_ROLE"
export type OnboardingActions;                                       // + the return type below
export function useOnboardingActions(): OnboardingActions;
//   every 6.9 function with its 6.9 signature, plus:
//   enterGrace(token: Address) "Enter grace"; cure(token: Address) "Cure"; markDefaulted(token: Address) "Mark defaulted";
//   redeem(token: Address, symbol: string, amount: bigint) "Redeem <symbol>".
//   Labels: Apply as issuer, Submit work order, Resubmit application, Withdraw application, Confirm work order,
//   Dispute work order, Approve USDC (1/2) + Pay work order (2/2), Claim review, Release review, Request changes,
//   Approve application, Reject application, Tokenize, Cancel application, Expire application, Reconcile settlement,
//   Write off, Approve issuer, Reject issuer, Suspend issuer, Reinstate issuer, Set exposure limit,
//   Set default exposure limit, Set tenor bounds, Set servicer, Set token admin, Pause onboarding / Unpause onboarding,
//   Grant role, Revoke role. All go through useTx (gas estimate first: decoded revert without a wallet prompt;
//   2x headroom on 31337, 1.3x elsewhere). submitApplication / resubmit pass workOrderRef through normalizeRef.
```

`web/src/hooks/use-onboarding-events.ts`
```ts
export type TimelineEntry; export type Notification;                 // as 6.9
export type ParsedEvent;                                              // +
export function eventActor(e: ParsedEvent): Address | undefined;     // + caller carried by the event, else undefined (tx.from used)
export function describeEvent(e: ParsedEvent, who: (a: unknown) => string, opts?: { firstConfig?: boolean }): { label: string; note?: string; tone: TimelineEntry["tone"] } | undefined; // +
export function useApplicationTimeline(id: bigint | undefined): { entries: TimelineEntry[]; isLoading: boolean; error: Error | null; refetch: () => void };
//   chronological; onboarding events (id topic) + token StatusChanged / Redeemed + RiskEngine ConfigSet + marketplace Listed / Filled / Cancelled + vault events; polled POLL_MS * 2.
export type PriorOutcome = { id: bigint; eventName?: string; actor?: Address; reason?: string; stateBefore?: "Submitted" | "InReview" | "ChangesRequested" | "Approved" }; // +
export function usePriorOutcomes(ids: bigint[]): { outcomes: Map<bigint, PriorOutcome>; isLoading: boolean };  // + re-shopping history
export function useDisputeReason(app: Application | undefined): string | undefined;                              // + C32 text for the review screen
export function useNotifications(): { items: Notification[]; unreadCount: number; markAllRead: () => void; isLoading: boolean };
export function useRoleHolders(): { holders: { target: RoleTarget; accounts: Address[] }[]; isLoading: boolean; error: Error | null };
```

`web/src/hooks/use-chain-time.ts`: `useChainTime(): { now: bigint | undefined; blockNumber: bigint | undefined }`; `useChainNowTicking(): bigint | undefined`; `useTimeTravel(): { canTravel: boolean; advance(seconds: number): Promise<boolean>; isPending: boolean }` (integer seconds 1..10 years; toast `Advance chain time`).

`web/src/hooks/use-documents.ts`: `useDocumentUpload(): { upload(file: File): Promise<{ hash: Hex; size: number; contentType: string } | null>; isUploading: boolean; error: string | null }`; `useDocumentVerification(hash: Hex | undefined): { result: "match" | "mismatch" | "missing" | "error" | undefined; isLoading: boolean }`; `documentUrl(hash: Hex): string`.

`web/src/hooks/use-all-assets.ts`: `type Provenance`, `type AnyAssetInfo`, `useAllAssets(): { assets: AnyAssetInfo[]; byAddress: Record<string, AnyAssetInfo>; isLoading: boolean; error: Error | null; refetch: () => void }`, `type AnyAssetAccount`, `useAccountAssets(): { byAddress: Record<string, AnyAssetAccount>; isLoading: boolean; refetch: () => void }`. `Provenance.issuerName` is filled from `getIssuer` (empty string until loaded).

`web/src/hooks/use-market-actions.ts`: `useCreateListing(): { createListing(asset: Address, symbol: string, amount: bigint, pricePerToken: bigint): Promise<TxResult | null>; isPending: boolean }`; + `useCancelListing(): { cancelListing(id: bigint): Promise<TxResult | null>; isPending: boolean }` ("Cancel listing"); `type SellerListing`; `useSellerListings(seller: Address | undefined): { listings: SellerListing[]; isLoading: boolean }`.

`web/src/hooks/use-assets.ts` (behaviour unchanged): + `assetReadCalls(address: Address, deployment: { chainId: number; RiskEngine: Address }): ReadCall[]`, + `ASSET_READS_PER_ASSET`, + `parseAssetReads(slice: readonly CallResult[], address: Address): Omit<AssetInfo, "key">` (the existing 13 reads and parsing, extracted so `useAllAssets` shares them).

### 11.6 Components

`web/src/components/nav.tsx`: `NAV_ITEMS` (all nine tabs in 6.2 order), + `type NavVisibility`, + `isNavItemVisible(href, v: NavVisibility): boolean` (pure 6.2 rule), `Nav()`.
`web/src/components/site-header.tsx`: renders `<NotificationsBell />` left of `<KycBadge />`.

`web/src/components/onboarding-shared/` (barrel `index.ts` re-exports all):

| Export | File | Signature / notes |
|---|---|---|
| `AppStageBadge` | `badges.tsx` | `({ stage: DisplayStage; className? })`, 6.1 colours, `data-stage` |
| `AppStateBadge` + | `badges.tsx` | `({ state: AppState; className? })`, `data-testid="app-state"`, text = AppState name |
| `DebtorStatusBadge` | `badges.tsx` | `({ status: DebtorStatus; revision: number; className? })`, `data-testid="debtor-status"`, text e.g. `Confirmed (rev 1)` |
| `IssuerStatusBadge` + | `badges.tsx` | `({ status: IssuerStatus; className? })`, `data-testid="issuer-status"` |
| `PastDueChip` + | `badges.tsx` | `({ className? })` "Past due date: can be expired" |
| `RoleChip` + | `badges.tsx` | `({ label: string; tone?: StageTone; className? })` |
| `TONE_CLASSES` + | `badges.tsx` | `Record<StageTone, string>` |
| `AddressLabel` | `address-label.tsx` | `({ address: string \| null \| undefined; className?; showPersona? = true })` short address + persona (31337) + copy |
| `ApplicationTimeline` | `application-timeline.tsx` | `({ entries: TimelineEntry[]; compact?: boolean; className? })`, compact = last 3, `data-testid="timeline"` |
| `JourneyStepper` | `application-timeline.tsx` | `({ app: Application; entries: TimelineEntry[]; className? })`, `data-testid="journey-stepper"` |
| `ApplicationHistory` | `application-history.tsx` | `({ app: Application })`, prior same-document / same-reference outcomes + "Possible re-shopping" alert, `data-testid="application-history"` |
| `priorText`, `isReshoppingSignal` + | `application-history.tsx` | pure text / banner rule ("Same document as #3: Rejected by 0x9965…: <reason>", "Same reference as #5: Withdrawn while InReview") |
| `ChainCountdown` | `chain-countdown.tsx` | `({ target: bigint; className?; showDate? = false })` "in 6d 23h" / "2h 10m ago", chain time |
| `DocumentLink` | `documents.tsx` | `({ hash: Hex; showVerify?: boolean; label? = "Document"; className? })` |
| `DocumentVerificationBadge` + | `documents.tsx` | `({ hash: Hex })` "Hash matches on-chain record" / "MISMATCH" / "File missing from demo storage", `data-testid="document-verification"` |
| `DocumentUploadField` | `documents.tsx` | `({ label: string; onUploaded: (doc: { hash: Hex; size: number; contentType: string }) => void; disabled?; className? })`, shows the demo-storage notice; `data-testid="document-uploaded"` on success |
| `GuardedButton` | `guarded-button.tsx` | `({ guard: GuardResult; isPending?; onClick: () => void; children; variant?; size?; className?; showReason? = true; type? })`, reason in tooltip and as text; amber warning when `guard.ok && guard.warning` |
| `DisabledReason`, `GuardWarning` + | `guarded-button.tsx` | `({ reason \| warning: string \| undefined; className? })`; `data-testid="disabled-reason"` |
| `ReasonDialog` | `reason-dialog.tsx` | `({ title; actionLabel; onSubmit: (reason: string) => Promise<unknown>; destructive?; triggerLabel?; guard?; isPending?; description?; fieldLabel?; placeholder?; triggerVariant?; triggerSize? })`; 1..280 bytes, counter, public-data warning; closes when `onSubmit` resolves truthy (a `TxResult`) |
| `PUBLIC_NOTE_WARNING` + | `reason-dialog.tsx` | string |
| `KycSourceBadge` | `kyc-source-badge.tsx` | `({ address: Address \| null \| undefined })`, `data-testid="kyc-source"` |
| `EmptyState` + | `empty-state.tsx` | `({ title: string; description?: ReactNode; action?: ReactNode; className? })` |
| `NotDeployedNotice` + | `empty-state.tsx` | `({ className? })` "Asset onboarding is not deployed on this network" |
| `NotificationsBell` + | `notifications-bell.tsx` | `()`; connected + deployed only; `data-testid="notifications-bell"` / `"notifications-unread"`; "Mark all read" |

### 11.7 Document API

`web/src/app/api/documents/route.ts` (`POST`), `web/src/app/api/documents/[hash]/route.ts` (`GET`), `web/src/app/api/documents/store.ts` (`storeDir()`, `storeStats(dir)`, `bumpStoreStats`, `resetStoreStatsCache`). Behaviour exactly as section 5 (411 / 413 / 415 / 400 / 507 / 500, idempotent `existed`, temp file + rename, sandbox CSP on GET). GET additionally answers 400 for malformed percent-encoding. Server log lines carry only an error code.

### 11.8 Placeholder pages (to be replaced by the screen agents)

`web/src/app/issuer/page.tsx` (h1 "Issuer"), `web/src/app/review/page.tsx` (h1 "Review: Platform validation desk"), `web/src/app/debtor/page.tsx` (h1 "Debtor"), `web/src/app/journey/page.tsx` (h1 "Journey"), `web/src/app/journey/[id]/page.tsx` (h1 "Journey #<id>"). Each exports `metadata = { title: "<Page> · RWA Vault" }`.

### 11.9 Tests

`web/src/lib/onboarding.test.ts` (termsHash parity with the forge vector `test_termsHash_vector` and a `cast abi-encode` vector, refKey parity with the deployed contract, state labels / display stage, risk bounds, notes, revert-message coverage of every `AssetOnboarding.sol` revert string), `web/src/lib/onboarding-guards.test.ts` (every guard family incl. pay-while-paused, C31 order, buy / borrow blocks and warnings, `checkSubmitInput`, `buildGuardCtx`, `allTransitions`, `nextActionsFor` with a multi-application `ctxById`), `web/src/app/api/documents/route.test.ts` (magic bytes and mismatch, hash validation and traversal, 411, 413 header and body, 415, 400, 507 with a temp `DOCUMENT_STORE_DIR`, GET headers incl. CSP, 404). Fixture: `web/src/lib/onboarding.fixtures.ts`.
