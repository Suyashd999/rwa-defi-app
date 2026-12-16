---
version: 1
slug: "web-src-app"
primary_target: "web/src/app"
related_targets: ["web/src/components"]
---

# Surface brief: RWA Vault web app (all routes)

- **Scope:** full redesign of `web/src/app/*` (portfolio, onboarding, market, vault, journey, journey/[id], issuer, debtor, review, admin) and the shared shell and primitives.
- **Mode:** Operate.
- **Audience/job:** six roles; each lands on its page and must see its next action, the numbers behind it and why blocked actions are blocked. Main story: investor/borrower (Portfolio → Market → Vault).
- **Scene:** projected live demo in a lit room; also desktop testers, sometimes phones (390 px).
- **Constraints:** no behaviour change; keep every `data-testid`, every visible label the e2e specs use, one `h1` per page, `nav[aria-label=Primary]` with links, label/value sibling DOM order used by `following-sibling::*[1]`; no edits to contracts/, deployments/, web/src/config/deployments/, web/src/abi/, scripts/, .env*.
- **Anti-goals:** too dense; generic dark shadcn (the old look); neon/glow/gradients.
- **Open decisions:** (1) Page descriptions wrap to two lines at 1440 px on Vault, Review, Admin, Journey, Debtor, Issuer; making them one line needs shorter copy, which awaits owner approval. (2) Journey has no PageHeader action by design: its sticky "Your next actions" rail is the page's primary action surface.

## Direction contract

**THESIS:** The category standard for a lending and trading app, executed at Linear's level of craft: a calm light product UI where each page ranks one task above everything else. It refuses the old look's wall of equal-weight dark cards.

**OWN-WORLD:** Cool near-white ground, white panels with one hairline border and a 10 px radius, near-black ink, one indigo accent kept for primary actions, the active tab and focus. Green, amber, red and blue appear only as states, always as a soft tint plus readable text. Geist Sans throughout with tabular figures. Geist Mono only for addresses and hashes.

**STORY:** A visitor (often watching a projector) sees which wallet and role is acting, then the page's one job and its key numbers, then the detail tables. Every disabled button explains itself inline. The investor moves Portfolio → Market (buy) → Vault (borrow), and health factor and LTV read at a glance.

**FIRST VIEWPORT:** White top bar: wordmark, tabs, KYC status, wallet. Below it, the page header (h1, one-line description, primary action at right), at most four stat tiles, then the primary work area (a table or a form panel) above the fold at 1440×900. On phones the tabs collapse into a menu and tiles become two columns.

**FORM:** the category standard ("The usual" canon card), chosen by the owner over the rolled direction (assay hallmark, candidate 7), seed:02b68ee166f01d16. Craft bar: Linear.

**FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
