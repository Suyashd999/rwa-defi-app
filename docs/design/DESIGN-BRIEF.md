# Design brief: RWA Vault redesign with tasteskill 2.5

Source of truth for the visual, UX and copy redesign. Visual/UX/copy only: no contract, hook logic, data flow, math or transaction behaviour changes. Every existing feature, button and number stays.

Plan line 1 (kind): **software** (page type software, site-kind software, fintech, sharp radius).
Plan line 2 (deal): hero `centred`, palette `teal-on-paper`, pairing `geist`, radius `sharp`, buttons `tonal`, nav `nav-mega`, footer `footer-dark`, close `close-type`, rhythm `dark-band`, mark `wordmark`, lit ground `sky`, effect `painterly-landscape` (hero frame), moment `word-highlight`.

Why the palette fits: a lending and pricing product for money needs a ground that reads as paper (an off-white `#f7f9f8`) and one deep teal ink that behaves like a ledger pen; the teal is the only colour, so health-factor green, amber and red stay the only loud colours on a screen and carry meaning.

Skill: `/home/suyash/effiti/Hackathon/Web3/taste-skill` (3rd-party guidance, run with `node <path>`, never copy into the repo except the asset files listed in section B.5, never commit it). Referred to as `$SKILL` below.

---

## A. The deal (verbatim)

All commands ran from `/home/suyash/effiti/Hackathon/Web3/rwa-defi-app/web`; history lives in `web/.taste-skill/` (git-ignored). The first palette and the first pairing were taken (no violet; no hero-lines retry needed: the h1 below is 34 characters against the hero's 36 `maxChars`).

### A.1 Hero deal

```
$ node $SKILL/assets/layout/deal.mjs --type software --has ui --history .taste-skill/layout-history.json
hero: centred (Centred headline over one window (x.ai's hero))  demo: <skill>/assets/layout/hero-centred.html
  Software whose product is one window or one assistant: a news pill, a centred headline with the mark inline, a grey line, two pill buttons, then the window rising out of a lit frame that takes the rest of the first screen and fades into the ground at the hero's foot.
  h1: --ly-h1 72 / 40px, leading 1.02, at most 2 / 3 lines, 36 characters
  grid:
    text: centred on the page axis, max 880; h1 max 16ch (a centred block is symmetric, so both edges stay equal)
    frame: span-12 (1280), 32 under the buttons, down to the hero's foot, its last 18% fading out (mask from 82%)
  at 1440:
    hero: 1440x900: one screen; the frame shows its top 335px, solid to 82%
    order: pill 32 at y 120, 16, h1 72 (74.9) on 2 lines, 16, lead 20/30 grey on 2 lines max 52ch, 28, buttons 44 (centred)
    window: 880 wide, 32 under the frame's top; the exchange (the question on one line, the tool line, a two-line answer, Send and Edit) ends 278px into the frame, above the fade; the inbox column beside it is context and may run into the fade
    measured: hero 900/900, h1 75px (weight 500) on 2 lines, its box from y 168, the visual 1280x335 at x 80, y 501
  at 390:
    hero: 844: exactly one screen
    frame: 342 x what the words leave (313 here, at least 240, so a three-line headline still ends on the first screen), fading over its last 28px
    window: the frame's width less 32, 16 in, its list column, the bar's right label and the tool line hidden; the question and the answer end about 230px in, above the fade (its last 28px)
    measured: hero 844/844, h1 42px on 2 lines from y 144, the visual 342x313 at y 507
  moment: a loop inside the window: the question stays, the tool line, the answer and the actions arrive about 0.9 s apart, hold 2.4 s, play again; the ground (painterly-landscape or the lit ground) is drawn once and held
  moments: cursor-spotlight
  grounds: deep, topglow
  effects: painterly-landscape, gradient-mesh, grain-gradient, aurora-curtains
  mistakes: a lone fragment floating in the middle of the frame; a third button; a frame wider than the container; dark UI on a dark ground; the hero taller than one screen, so the window's foot meets the next section; the window cut through its first rows; the exchange (question, answer, actions) in the fade
```

### A.2 Palette and type deal

```
$ node $SKILL/scripts/start.mjs deal --page software --trade "fintech / tokenized real-world assets" --history .taste-skill/history.json
PALETTES for a fintech product (made for the trade; take the first, ...):
  teal-on-paper              Teal on paper  bg #f7f9f8 surface #ebf0ee ink #06525c accent #06525c  [two-tone]
      off-white ground, teal accent; made for fintech
  white-link-blue            Sheet and biro  bg #ffffff surface #f4f4f4 ink #111111 accent #1a4be0  [light-neutral, mono-accent]
      white ground, blue accent; made for fintech
  white-mint-tiles           Greys and mint  bg #ffffff surface #f3f3f3 ink #232323 accent #a1ffcb  [mono-accent]
      white ground, green accent; made for fintech
TYPE for software (take the first; all Google Fonts; ...):
  geist              Geist + Geist Mono  (neo-grotesk; display 500, tracking -4.5% at hero size, axis wght; precise, technical, calm)
      suits: developer tools, AI, infrastructure, fintech: exact, plain and fast
  outfit             Outfit + DM Mono  ...
  instrument         Instrument Sans + DM Mono  ...
```

Taken: palette `teal-on-paper`, pairing `geist`.

### A.3 The printed `:root` block (keep as printed)

```
$ node $SKILL/scripts/start.mjs css --page software --palette teal-on-paper --type geist --radius sharp --history .taste-skill/history.json
<!-- <html lang="en" data-radius="sharp">; keep this <style> after the links: layout.css resets --ly-scale -->
<style>
:root {
  --p-bg: #f7f9f8; --p-surface: #ebf0ee; --p-ink: #06525c; --p-muted: #2f737d;
  --p-accent: #06525c; --p-accent-ink: #f7f9f8; --p-action: #06525c; --p-action-ink: #f7f9f8;
  --p-inv-bg: #06525c; --p-inv-surface: #205d66; --p-inv-ink: #f7f9f8; --p-inv-muted: #c1d0d2;
  --p-inv-accent: #f7f9f8; --p-inv-accent-ink: #06525c; --p-inv-action: #f7f9f8; --p-inv-action-ink: #06525c;
  --font-display: "Geist", system-ui, sans-serif;
  --font-text: "Geist", system-ui, sans-serif;
  --font-mono: "Geist Mono", ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;
  --display-weight: 500;
  --display-tracking: -0.035em;
  --display-tracking-xl: -0.045em;
}
</style>
```
(The same command also printed a Google Fonts `<link>` and kit stylesheet links. We do NOT use the Google link: see A.5.)

### A.4 Moments, effect, the one-liners

```
$ node $SKILL/scripts/moments.mjs pick --page software --count 1 --fits section,statement --history .taste-skill/history.json
seed 8ab1dae0 · page software · live WebGL contexts 0 of 4
1. word-highlight       scroll · statement · scroll
   One large statement rests at half ink (readable, about 4 to 1) and turns to ink word by word as it crosses the middle of the screen, a strong word to the accent; it runs back on the way up.

$ node $SKILL/scripts/effects.mjs pick --page software --palette light --slots hero --quiet --history .taste-skill/effects-history.json
 1. hero   painterly-landscape

$ node -e "<random-list one-liner>" "nav-mega|nav-cards|nav-centre" "footer-dark|footer-statement|footer-columns" "close-type|close-word" "dark-band|surface-pairs|space" "solid|pill|tonal|arrow" "wordmark|initial|arc|ring|stack|dots"
nav-mega
footer-dark
close-type
dark-band
tonal
wordmark

$ node -e "<one-liner>" "sand|sky|sage"      # the lit ground (tech only)
sky
```

### A.5 Summary of the dealt look

| Item | Value | Notes |
|---|---|---|
| Kind | software, site-kind software | tech: one effect and one or two moments allowed |
| Ground | light. `--p-bg #f7f9f8`, surface `#ebf0ee`, one dark band `--p-inv-bg #06525c` | light grade only; the current dark theme is retired (A.6) |
| Radius | `sharp`: `--r-sm 4px`, `--r-md 6px`, `--r-lg 8px`, `--r-btn 4px` | one scale everywhere, app included |
| Buttons | `tonal`: filled teal primary, secondary = ink 8% tint on the ground with no outline (hover 14%) | one pair; the radius scale |
| Type | Geist (display 500, text 400/500) + Geist Mono for numbers in code, hashes, addresses | |
| Mark | `wordmark`: the name "RWA Vault" in the display face at 20px, no glyph | |
| Lit ground | `<html data-ground="sky">` (`#c6d3df` / `#d6e0e9`, accent `#3f6a92`) | the landing's frame and panel grounds only |
| Rhythm | `dark-band`: one `.ground-inverse` body section (teal) at the page middle or later, holding the strongest visual | the Lending section; never right above the footer |

**Loading Geist in Next (no Google fetch, ever).** `web/package.json` already depends on the `geist` npm package and `layout.tsx` already uses `GeistSans` / `GeistMono` from `geist/font/sans` and `geist/font/mono`: these are `next/font/local` files shipped inside the package and self-hosted by the build. Keep that. Both root layouts (A.7, B.1) put `GeistSans.variable GeistMono.variable` on `<html>`, so `--font-geist-sans` / `--font-geist-mono` exist. Map the kit tokens onto them (the one allowed edit to the printed block):

```
--font-display: var(--font-geist-sans), "Geist", system-ui, sans-serif;
--font-text:    var(--font-geist-sans), "Geist", system-ui, sans-serif;
--font-mono:    var(--font-geist-mono), "Geist Mono", ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;
```
Never Inter, Roboto, Arial or the system look as a first face; at most 4 font files (Geist variable, Geist Mono variable).

**A.6 No dark theme.** The deal is a light page. Remove `className="dark"` from `<html>`, the `.dark` token block and `darkTheme()`/`theme="dark"` usage (RainbowKit and sonner follow the light tokens, section C.1). No theme switch is added.

**A.7 Two root layouts (route groups).** The kit's `system.css`/`layout.css` define `.grid`, `.card`, `.btn`, `.nav`, `.wrap`, `.section` and reset `html, body`: they collide with Tailwind and shadcn. So the landing and the app are separate documents:

```
web/src/app/
  (landing)/layout.tsx   root layout #1: <html data-type="software" ...>, kit CSS, no providers, no wallet
  (landing)/page.tsx     "/"
  (app)/layout.tsx       root layout #2: the current layout (Providers, SiteHeader, app shell)
  (app)/portfolio|onboarding|market|vault|admin/page.tsx
  globals.css            app tokens (imported by (app)/layout.tsx only)
  providers.tsx          unchanged location
```
`app/layout.tsx` and `app/page.tsx` (the redirect) are deleted. Moving the five route folders under `(app)` does not change any URL. This move is **Phase 0** (D.1) and happens before any parallel work. Links from the landing to the app (and the app logo to "/") are plain `<a href>` (a hard navigation between root layouts).

---

## B. Landing page at `/`

Page type software. Voice card (plan, never on the page):

```
Voice: technical-dry (copy-registers.md 2) with the product as the subject (11)
Pairs: exact, not cold; sure, not loud
Person: "you" for what the buyer does; the product or the contract is the subject of feature lines
Sentences: mostly 8 to 18 words; one long one a section
Humour: none. The admission is the close: "Testnet only. Not audited."
House words: the repo's own nouns, used the same way every time: fair value, health factor, collateral, coupon, liquidate, verified wallet
Never: virtue words, a pun on the name, invented customers, figures or quotes, "ERC-3643" (not in the repo; do not claim it)
```

Fact sheet (every fact is from README.md / SPEC.md / docs/ARCHITECTURE.md, verified): INV-ACME pays 1 USDC per token at maturity; GOLD-1G is 1 token per gram of vaulted gold; fair value `Face x (1 - PD x LGD) / (1 + r x t/365)`; INV-ACME max LTV 80%, liquidation threshold 85%, bonus 5%, PD 2%, LGD 60%, r 12%; GOLD-1G max LTV 75%, spot price valid 1 day, +/-20% per push; HF = collateral value x liq threshold / debt, liquidatable below 1; every transfer checks `ComplianceRegistry.isVerified`; self-attest lasts 30 days on testnet (production: KYC_ADMIN); 101 Foundry tests; `DemoScript.t.sol` asserts the 8 demo steps; Base Sepolia (84532) and local anvil (31337); not audited.

### B.1 Landing structure and screens

The landing is server-rendered React with **no wallet, no providers, no Tailwind**: plain markup in the kit's classes, Server Components wherever possible, one client component (`KitRuntime`) that starts the kit after hydration. Metas on `<html>`/`<head>`: `data-type="software" data-radius="sharp" data-buttons="tonal" data-ground="sky" data-motion`, `meta page-type=software`, `meta site-kind=software`, `title` "RWA Vault: RWA lending for verified investors", one-sentence description, og/twitter tags, `share.jpg` from `shoot.mjs` (the hero tile), `theme-color #f7f9f8`, `favicon.svg` (a `wordmark` mark has no glyph: use the letters "R" on a `--p-ink` rounded-square tile, as `system.md` Head says for `initial`), canonical left as a comment.

Plan (one section per screen; `--h` in brackets; at 390 a section holds what it needs, `--hm` as the layout rules say):

| id | idea | picture and kind | screens |
|---|---|---|---|
| nav | `nav-mega`, fixed opaque bar | wordmark; words Pricing, Compliance, Lending, Demo; one panel under Lending (link columns Lend, Borrow, Liquidate, Settle, all `#lending`; if the recipe demands a picture card, use a mini HF-gauge fragment, never a photograph); main button "Open the app" | bar |
| hero | `centred` hero | **the real product UI** as live HTML in one `app-frame` (B.3); effect: `painterly-landscape` ground behind it | 1 |
| pricing | the formula and what it gives | UI fragment: the pricing card (B.4), a use | 1 |
| statement | one RiskEngine sets every limit | type only (the dealt `word-highlight` moment; the one picture-less section, never next to another) | 1 |
| compliance | only verified wallets hold | two cards, 6+6: a `hub` diagram card (ComplianceRegistry to its four checks) and a UI fragment card (the KYC card) | 1 |
| lending | lend, borrow, liquidate, settle | `dark-band` (`.ground-inverse`): one section-size lifecycle diagram (1200x560), pulsing | 1 (2 at 768 if stacked content exceeds 832) |
| demo | the 8-step demo in numbers | text left (h2, line, end state), right a rows card with the eight steps (real README numbers) | 1 (2 at 390, `.g2m`) |
| close | `close-type` in `footer.closing` | the big button | 1 |
| footer | `footer-dark` | wordmark at 48px, two link columns | row 2 |

Sections: 7 (hero, pricing, statement, compliance, lending, demo, close). That is short of eight, so **one moment** (the statement). Picture kinds: object lines (the app window) at most three: hero, pricing's use fragment, demo none. Two diagram cards in the page, on different screens (compliance hub, lending timeline), each its own pulse loop; the hero's window loop is the page's one timed loop.

### B.2 All landing copy (final; lint-clean with copy-lint 0 FAIL 0 WARN)

Rules applied: h1 names category and buyer; one hard fact on the first screen (101 tests, and the numbers in the window); every h2 has a noun; buttons are verb + object; no slop words; nothing invented. Draft was linted as a `.md` with `copy-lint.mjs --kind software`. Do not rewrite copy without re-linting.

**Nav.** Logo: "RWA Vault". Words: Pricing (`#pricing`), Compliance (`#compliance`), Lending (`#lending`), Demo (`#demo`). Button: **Open the app** (`/portfolio`). Lending panel columns (links `#lending`): Lend USDC / Borrow against RWA / Liquidate / Settle at par.

**Hero.**
- Notice line (14px, one line, above the h1): `101 contract tests pass. Runs on Base Sepolia and local anvil.`
- h1 (`id="hero-h"`): **RWA lending for verified investors**
- Lead (27 words): `Buy tokenized invoices and gold, lock them as collateral and borrow USDC. Each price comes from a formula you can read on-chain, and every holder is KYC-checked.`
- Buttons (two, no third): primary **Open the app** (`/portfolio`); secondary **See how pricing works** (`#pricing`).
- Window `aria-label`: `RWA Vault's Vault tab: a 4,000 INV-ACME position with 2,500 USDC debt and health factor 1.34; a 2,500 USDC coupon then repays 100 USDC of the debt.`

**Pricing (`#pricing`).**
- h2: **Fair value is one formula you can read**
- Line: `INV-ACME pays 1 USDC at maturity. The RiskEngine contract discounts that face value for default risk and time, and the vault and the market both read the result.`
- Link (`.link`, `/market`): **See live prices in Market**
- Card (the UI, B.4): see there.

**Statement (`#risk`, moment `word-highlight`).**
- h2: **One RiskEngine sets every limit**
- Statement paragraph, 38 words, the word `public` in `<strong>` (it turns accent): `Every loan is only as good as its price, so the price is <strong>public</strong>. Fair value, loan limits, health factor and liquidation all read one RiskEngine contract. When health factor falls below 1, any verified wallet can liquidate.`

**Compliance (`#compliance`).**
- h2: **Only verified wallets can hold these tokens**
- Line: `Every transfer of INV-ACME and GOLD-1G checks the compliance registry, and so do the marketplace and the vault. Self-attestation lasts 30 days on testnet and expires on chain time.`
- Card 1 title: **Checks every transfer** (hub diagram, B.5)
- Card 2 title: **Verifies wallets on testnet**; body (one sentence pair, 24 words): `On testnet you attest yourself for 30 days. In production a KYC admin backed by a real provider sets the status.` Fragment: the KYC card (B.4).

**Lending (`#lending`, dark band).**
- h2: **Lend, borrow and liquidate in one vault**
- Line (30 words): `Lenders supply USDC. Borrowers lock INV-ACME or GOLD-1G and draw up to 80% or 75% of its value. Coupons repay debt automatically; below health factor 1, a liquidator steps in.`
- Diagram labels (one to three words, numbers in `meta`): `Supply` (5,000 USDC), `Deposit` (4,000 INV-ACME), `Borrow` (2,500 USDC), `Coupon repays` (100 USDC, HF 1.40), `PD to 50%` (HF 0.99), `Liquidate` (1,200 USDC), `Settle at par`. `alt`: `Lifecycle of the demo loan from supply to settlement at par`.

**Demo (`#demo`).**
- h2: **The eight-step demo, in numbers**
- Line: `A Foundry test replays the same eight steps and asserts every figure. Run it yourself against anvil or Base Sepolia.`
- End state (plain text under the line): `End state: the borrower holds about 9,580 USDC. The lender holds 5,600 USDC and 5,000 shares. Lenders lose nothing.`
- Rows card, columns Step / Who / Does / Result (the README table, shortened; numbers exact):

| # | Who | Does | Result |
|---|---|---|---|
| 1 | Borrower, lender | Take 10,000 USDC each, self-attest | Both KYC verified |
| 2 | Lender | Supplies 5,000 USDC | 5,000 shares, pool cash 5,000 |
| 3 | Borrower | Buys 4,000 INV-ACME at $0.98 | Pays 3,920 USDC |
| 4 | Borrower | Deposits 4,000 INV-ACME, borrows 2,500 USDC | LTV 63.3%, health factor 1.34 |
| 5 | Operator | Distributes 2,500 USDC profit | Borrower earns 100; debt about 2,400; HF 1.40 |
| 6 | Risk admin | Sets INV-ACME PD to 50% | Fair value 0.70; HF 0.99 |
| 7 | Lender | Liquidates 1,200 USDC | Gets 1,800 INV-ACME; borrower keeps 2,200; HF 1.09 |
| 8 | Operator, both | Fund settlement, mark settled, redeem | Borrower receives about 1,000; lender 1,800 |

**Close (`footer.closing` row 1, `close-type`).**
- h2: **Try the vault on testnet**
- `.t-small.muted` line: `Free test USDC from the faucet. Testnet only. Not audited.`
- Button (`.btn--primary.btn--xl`): **Open the app** (`/portfolio`)

**Footer (`footer-dark`, row 2).** Wordmark "RWA Vault" at 48px. Columns: *Product*: Pricing, Compliance, Lending, Demo (the nav's words, `#ids`). *App*: Portfolio, Onboarding, Market, Vault (routes). Legal row: `© 2026 RWA Vault`, `Testnet software. Not audited.` No Privacy/Terms (there are no such pages: leave them out, as the skill allows), no sign-off, no socials, no photograph credits (no photographs are used), no trademark line (no third-party logo is used).

Main action wording: "Open the app" in the nav, the hero and the close, nowhere else as a filled button.

### B.3 Hero visual: the real product, live HTML (`app-frame`)

One window, 880px wide at 1440 (the `centred` hero's `.hero__window > .ly-piece`), a **white (`--card`) product window with a 1px hairline**, radius `--r-lg` (8px), on the painterly ground. Content = the real Vault tab, shrunk to what shows in the top 278px of the frame (the fade is the last 18%, keep the point above it):

- Bar (36px): three window dots are NOT used; instead the real nav words `Portfolio  Onboarding  Market  **Vault**` (Vault with the 2px current bar) and at the right `KYC verified`.
- Left column (250px, context, may run into the fade): pool stats list, real values from the demo screenshot: `TVL $5,000.00`, `Cash available $2,500.00`, `Utilisation 50.00%`, `Borrow APR 7.00%`, `Supply APR 3.15%`.
- Right column: the **INV-ACME position** card: title `INV-ACME position` + `Active` badge; the fair-value line `Fair value $0.9880 per token` with the formula chip `= $1.0000 x 0.9880 / 1.0000`; four numbers `Collateral 4,000.00 INV-ACME`, `Debt`, `LTV 63.25%`, `Liquidation price $0.7353`; the **HF gauge** (amber, "At risk" below 1.5).
- Required real numbers: fair value $0.988, collateral value $3,952.00, LTV 63.3% (63.25% in the UI), HF 1.34, then the coupon: `Coupon paid: 2,500 USDC` -> `Vault claims 100 USDC and repays debt` -> debt `$2,500.00` becomes `$2,400.00` and HF `1.34` becomes `1.40`.

The loop (the page's one timed loop, `data-m-loop`/hero loop rules of `motion.md`): cycle 3.2s; steps arrive about 0.9s apart: (1) the position as written at the start state (debt 2,500.00, HF 1.34, bar at 67%), (2) a one-line event row appears `Coupon paid: 2,500 USDC`, (3) `Vault claims 100 USDC and repays debt`, (4) debt and HF text swap in place (stacked spans, opacity only) to `$2,400.00` and `1.40`, gauge bar steps to 70%. **The markup as written is the finished picture (the repaid state: 2,400 / 1.40)**: it is what reduced motion, phones, no-script and the checker's screenshots show. Reset dims and rewrites, never blanks. One 32px pause disc (hero loop >5 s rule), bottom right, 12px in. Static numbers only, no count-up.

Phone (390): the window is the frame's width less 32, the left column and the bar's right label hidden, position card only; it ends above the fade.

Hero effect: `data-fx="painterly-landscape"` on the `.hero__window` frame with the mist-over-sand palette from `cards.md` (`data-fx-palette='{"bg":"#a3b0b6","accent":"#c49a6c"}'`, params `"blur":1,"brush":0.35,"slope":0,"hillY":0.3,"horizon":0.62`), `data-fx-seed` any integer, held still (`speed` 0). Not the blue-sky-over-green-hill look (reads as a wallpaper): check the shot. WebGL contexts live: 1 of 4. The CSS fallback under it (when WebGL fails) is the flat `--p-surface` field, no gradient art.

### B.4 Other live-HTML visuals (no screenshots, no stock)

- **Pricing card** (right half of the split, a card with an inset `--p-surface` panel, mono numbers): title row `How we price this`; three lines exactly as the Market page prints them:
  `FairValue = Face x (1 - PD x LGD) / (1 + r x t/365)` ; `= $1.0000 x (1 - 2.00% x 60.00%) / (1 + 12.00% x 0.00/365)` ; `= $1.0000 x 0.9880 / 1.0000 = $0.9880`. Under it a three-row result list (rows with a 1px rule): `At maturity, PD 2.00%` `$0.9880` ; `60 days out, PD 2.00%` `$0.9689` ; `At maturity, PD 50.00%` `$0.7000`. One footer row: `GOLD-1G: last pushed spot price, valid 1 day` . Inputs shown as three chips `PD 2.00%`, `LGD 60.00%`, `r 12.00% / yr`. Still (no loop).
- **KYC card** (compliance card 2, UI fragment of the Onboarding card): `Identity verification` + `Verified` badge, `Status Verified`, `Expires in 30d 0h`, the buttons `Renew self-attestation (testnet)` (secondary) and `Get test USDC` (primary, the card's one). The accent appears once.
- **Hub diagram** (`diagrams/presets.json` `hub-branches` or `hub-stack` adapted): core `ComplianceRegistry` (meta `isVerified`), four spokes `INV-ACME`, `GOLD-1G`, `Marketplace`, `Lending vault`. Glyph icons `ui:` only (shield-check, file-text, store, landmark): there is no third-party brand to show. `"ground"` per default, pulse 3.2s.
- **Lifecycle diagram** (section size, dark band, built in `assets/diagrams/lab.html` with `--palette dark`): a `timeline` or `free` layout with the seven labels in B.2. Pulse 3.2s.
- No photograph anywhere (fintech with a UI subject; stock people at screens is a skill "never").

### B.5 Effect, moment, kit assets and how they mount in React

- **The one effect:** `painterly-landscape`, hero frame only (B.3). One effect a page; no CSS grounds from `backgrounds/` are used (so `backgrounds.css/js` are not copied). The lit ground `sky` is set on `<html data-ground="sky">` and used plain on the frame's panels and nowhere else.
- **The one moment:** `word-highlight` in `#risk`, `data-moment="word-highlight"`, no WebGL, runs on phones, reduced motion shows the whole statement in ink. Hero moment `cursor-spotlight` is NOT used (two moments in all is the cap; this page deals one, and one pointer effect is not needed).
- **Beats:** effect (hero), moment (#risk), diagrams and card pulses do not count; a calm section (compliance) sits between; the demo and close are calm before the end.
- **Copy the kit unmodified** (the gate's `kit-edited` check compares against the skill): into `web/public/assets/`, preserving paths, only what the page loads. Minimum set, verify with the browser's network panel that nothing 404s:
  `system.css system.js` · `motion/motion.css motion/motion.js` · `layout/layout.css layout/layout.js` (not `layout/img`) · `ui/cards.css ui/base.css ui/ui.js` (+ any `ui/<fragment>/fragment.css|js` actually pasted) · `effects/fx.js effects/painterly-landscape/*` · `moments/moments.js moments/lib.js moments/word-highlight/*` · `diagrams/diagram.css diagrams/diagram.js diagrams/mount.js diagrams/presets.json` · `icons/icon.css` and the `ui:` glyph files written by `node $SKILL/scripts/icons.mjs scan <page html or the built page> --out web/public/assets/icons` (never the 5.9 MB `icons/demo`). Never copy `scripts/`, `references/`, `library/` or any SKILL file.
- **Mounting.** The landing layout renders `<link rel="stylesheet">` tags in the order the starter has them (`system.css`, `ui/cards.css`, `motion/motion.css`, `layout/layout.css`, `icons/icon.css`, `ui/base.css`, the used fragment css, `diagrams/diagram.css`), then the printed `:root` style block (after the links), plus the head line `document.documentElement.classList.add('m-enter');setTimeout(()=>document.documentElement.classList.add('m-enter-done'),700)` and `...add('mo-js');setTimeout(()=>document.documentElement.classList.add('mo-safe'),2500)` as inline `<script>`s, with `suppressHydrationWarning` on `<html>`. The kit's scripts mutate the DOM (class changes, split words, mounted canvases), so they must **not** run before React hydrates: a single client component `landing/kit-runtime.tsx` (`"use client"`) does, in `useEffect` on mount, in this order, `await import(/* webpackIgnore: true */ "/assets/system.js")`, then `"/assets/motion/motion.js"`, `"/assets/layout/layout.js"`, `"/assets/diagrams/mount.js"`; each is a plain unbundled file (so the checker's `gaming-suspect` finding for a bundled `motion.js` does not appear). system.js itself imports `effects/fx.js`, `ui/ui.js` and `moments/moments.js`. It returns `null`. Everything above stays a Server Component. The hero's loop, the pause disc, the diagram pulses and the moment need no React state. Mark kit-mutated nodes with `suppressHydrationWarning` only if the dev console reports a mismatch.
- **Reduced motion / phone / no script:** the kit already rests everything; in addition the written markup is the finished state. Verify with `prefers-reduced-motion: reduce` that nothing is hidden.
- **Nav, footer, close** are the kit's recipes (`sections-library.md`: `nav-mega`, `close-type`, `footer-dark`), read those recipes before building. Nav and CTA links to the app are plain `<a>`.

---

## C. App mode: the shell and the five tabs

### C.1 Which skill rules apply to app screens (and which do not)

Apply fully (the shell and every tab): tokens only (no raw hex/oklch in components: use the CSS variables below); **one** button pair/look (`tonal`) and one link look; **one** card recipe; **one** radius scale (`sharp`); hairlines 1px at ink 12-14%; the spacing scale **4, 8, 12, 16, 24, 32, 48, 64, 96, 128** for every margin, gap and padding (`--s-1..--s-10`; no `p-5`/`gap-2.5` off-scale Tailwind values: use `p-1 p-2 p-3 p-4 p-6 p-8 p-12 p-16` which are 4..64); a defined type scale (C.2); the hover/press/focus numbers of `motion.md` (C.3); contrast (text 4.5:1 minimum, ink text 7:1; UI boundaries 3:1; focus ring 3:1); sentence case everywhere, labels 13px/500 (never uppercase tracked labels: remove every `uppercase tracking-wide`); curly quotes, numbers never break from their unit; two boxes deep at most (card > panel); real icons only (`lucide-react` glyph set, one line set, 16 or 20px, ink or muted; no emoji, no hand-drawn SVG); honest empty/loading/error copy; every control named, labels visible above fields, headings one level at a time, exactly one `<h1>` per page, visible focus.

Do **not** apply on app screens: one section per screen / section heights (`100svh`), `--padt/--padb` section padding, the hero entrance, the dealt moments, effects and shader grounds, diagrams, the nav-mega panels, the motion layer (`motion.css/js`) and every kit class (`.wrap`, `.section`, `.grid`, `.card`, ...: the app is Tailwind + shadcn; the equivalents are specified below), photographs, 60-80 words-a-screen budget, "no tabs" (the Admin asset selector and Vault supply/withdraw tabs stay; click-only, no timers), the 16px-minimum body rule (app helper text is 14px, labels 13px, table cells 14px).

### C.2 Tokens to Tailwind v4 `@theme` / shadcn variables (SYSTEM writes `globals.css`)

Light only. Replace the `:root`/`.dark` blocks with the following; keep `@import "tailwindcss"; @import "tw-animate-css"; @import "shadcn/tailwind.css";`, keep the `@theme inline` colour/radius/font mappings, remove `@custom-variant dark` use and the `.dark` block. Contrast measured (WCAG ratios): ink on bg 8.38, on card 8.86, on surface 7.70; muted `#2f737d` on card 5.43, on surface 4.71; success `#15693c` on white 6.74, on soft 5.72; warning `#8a5300` on soft 5.42; danger `#b42318` on soft 5.37; info `#3f6a92` on soft 4.68; input border `#7d9a9e` on white 3.01. No token has a hue between 270 and 330.

```css
:root {
  /* the dealt palette (names kept from the deal) */
  --p-bg: #f7f9f8; --p-surface: #ebf0ee; --p-ink: #06525c; --p-muted: #2f737d;
  --p-inv-bg: #06525c; --p-inv-ink: #f7f9f8;

  /* shadcn variables */
  --background: #f7f9f8;
  --foreground: #06525c;
  --card: #ffffff;                    /* one clear step off the page */
  --card-foreground: #06525c;
  --popover: #ffffff;
  --popover-foreground: #06525c;
  --primary: #06525c;
  --primary-foreground: #f7f9f8;
  --secondary: #ebf0ee;               /* the tonal secondary / inset panels */
  --secondary-foreground: #06525c;
  --muted: #ebf0ee;
  --muted-foreground: #2f737d;        /* labels, meta, a heading's grey run-on only */
  --accent: #ebf0ee;                  /* hover wash */
  --accent-foreground: #06525c;
  --destructive: #b42318;
  --border: rgb(6 82 92 / 0.14);      /* the one hairline */
  --input: #7d9a9e;                   /* field border, 3:1 on white */
  --ring: #06525c;                    /* 2px focus ring, 2px offset */
  --radius: 0.5rem;                   /* --r-lg 8px; sm 4, md 6, btn 4 (below) */

  /* charts (teal, sky, sand, sage, slate: no violet) */
  --chart-1: #06525c; --chart-2: #3f6a92; --chart-3: #c49a6c; --chart-4: #5f8f7a; --chart-5: #9aa9ad;

  /* sidebar tokens (unused by the app; keep defined so shadcn imports resolve) */
  --sidebar: #ffffff; --sidebar-foreground: #06525c; --sidebar-primary: #06525c;
  --sidebar-primary-foreground: #f7f9f8; --sidebar-accent: #ebf0ee; --sidebar-accent-foreground: #06525c;
  --sidebar-border: rgb(6 82 92 / 0.14); --sidebar-ring: #06525c;

  /* state: health factor and every badge. The only loud colours in the UI. */
  --success: #15693c;  --success-soft: #e1f0e7;   /* Active, HF > 1.5, Verified */
  --warning: #8a5300;  --warning-soft: #f9ecd3;   /* Grace, HF 1.1 to 1.5, price stale */
  --danger:  #b42318;  --danger-soft:  #fbe3df;   /* Defaulted, HF < 1.1, errors */
  --info:    #3f6a92;  --info-soft:    #e1eaf2;   /* Settled, System */

  /* app-mode helpers */
  --foreground-soft: color-mix(in oklab, var(--foreground) 84%, white);   /* running text in cards */
  --line-strong: color-mix(in oklab, var(--foreground) 22%, transparent);
  --wash: color-mix(in oklab, var(--foreground) 4%, transparent);          /* row hover */
  --scrim: rgb(6 82 92 / 0.4);                                             /* dialog dim, flat */
  --app-nav: 64px;                                                          /* 56px under 640 */
  --gut: 80px;                                                              /* 48px >= 640, 24px under */
  --container: 1280px;
  --m-in: 150ms; --m-out: 120ms; --m-press: 90ms; --m-panel: 200ms; --m-slide: 240ms;
  --ease: cubic-bezier(.2, .8, .2, 1);
}
@theme inline {
  /* keep existing mappings and add: */
  --color-success: var(--success);   --color-success-soft: var(--success-soft);
  --color-warning: var(--warning);   --color-warning-soft: var(--warning-soft);
  --color-danger: var(--danger);     --color-danger-soft: var(--danger-soft);
  --color-info: var(--info);         --color-info-soft: var(--info-soft);
  --radius-sm: 4px; --radius-md: 6px; --radius-lg: 8px; --radius-xl: 8px; --radius-2xl: 8px; --radius-3xl: 8px; --radius-4xl: 8px;
}
```
Fonts: keep the existing `@theme inline` font lines (`--font-sans/--font-heading` = Geist, `--font-mono` = Geist Mono). Apply `font-variant-numeric: tabular-nums` to every number cell/value (utility `tabular-nums`) and `font-feature-settings: "tnum"` is not needed beyond that.

**Type scale (app mode):** page title (h1) 32/40 at >= 1024, 28/36 under, weight 500, tracking -0.02em; section title (h2) 20/28, 500; card title (h3) 18/24, 500; body and form text 16/24 (inputs 16 so mobile never zooms); helper text and table cells 14/20 in `--foreground-soft`; labels and meta 13/16 at 500 in `--muted-foreground`, sentence case; stat figure 28/32 at 500 tabular (24/28 under 640), the Portfolio net worth 38/44 (`--t-stat`, 28 under 640); mono 13/20 for addresses and hashes. Nothing under 13px. Headings use `--display-weight 500`, never 600 or 700 (`font-semibold` -> `font-medium` everywhere).

### C.3 Micro-interactions (numbers from `motion.md`, written in CSS/Tailwind, no motion layer)

- Button: hover steps the fill 14% toward black, `translateY(-1px)` (primary uses `color-mix(in oklab, var(--primary) 86%, black)`); press `translateY(1px) scale(.985)`; 150ms in, 120ms out, 90ms press, `var(--ease)`; fine pointer only (`@media (hover: hover) and (pointer: fine)`); disabled 50% opacity, no motion. Only transform, opacity and colours animate (never width/height/margin/padding).
- Link: rests on a faint hairline underline, an ink line draws left to right on hover (150ms); nav words rest bare, darken, draw a 1px line 4px under.
- Card: not linked, so no lift. A card that is a link (none today; if one appears) lifts 2px with a border step.
- Table row: hover `--wash` background, 120ms. Field: focus -> `--ring` border + 3px ring at 20%, 140ms.
- Focus: `:focus-visible` 2px `--ring`, 2px offset, never animated, never hidden under the fixed header (`scroll-padding-top: var(--app-nav)`).
- Tabs: one ink pill indicator slides by transform (240ms), label in `--primary-foreground`; panel swap at most 200ms.
- Dialog: fades in 160ms with a 6px drop, closes in 120ms; no scale bounce; scrim = flat `--scrim` (no blur).
- Reduced motion: transitions limited to colour/opacity; the 1px step and the slide become instant.
- No loops, no pulsing dots, no shimmer. Skeletons are static `--secondary` blocks.

### C.4 Primitives (SYSTEM builds; names are the contract)

Existing exports keep their names and props so tab code compiles unchanged; restyle inside. New primitives live in `web/src/components/app/`.

| Primitive | Spec |
|---|---|
| `Button` (`ui/button.tsx`) | One look: `tonal`. `default` = filled `--primary`; `secondary`, `outline` and `ghost` all render the tonal secondary (ink 8% tint, no border, hover 14%); `destructive` = the tonal secondary with `--danger` label and danger focus ring (never a red fill); `link` = `.link` look. Heights: default 44, `sm` 32 (44 under 768 for tap), `icon` 44. Radius `--radius-sm` (4px). Label 16/500 (14 for `sm`). Keep `@base-ui/react` `render` prop use. |
| `Card` (`ui/card.tsx`) | `data-slot="card"` stays (e2e). Fill `--card`, 1px `--border`, radius 8, padding 24 (16 under 640), no shadow, no inner top highlight; header = title 18/24 + description 14/20 `--foreground-soft`; gap between header and content 16. |
| `PageHeader` (`app/page-header.tsx`) | `{ title, description?, actions?, status? }`; renders the page's single `<h1>` (28/32 type), one-line description (16, <= 62ch, `--foreground-soft`), optional right-side actions (wraps under at < 768). Space: 32 above (under the fixed header), 32 below. |
| `Section` (`app/section.tsx`) | `{ title, description?, actions? }` + children; h2 20/28 (never skipping levels; cards inside use h3), 16 under the head, 48 between sections. |
| `Panel` (`app/panel.tsx`) | The one inset: `--secondary` fill, radius 6, padding 16, no border; used for previews ("Position after this transaction"), formulas, runbook steps. Never a card inside a panel inside a card. |
| `StatGrid` + `StatCard` | `StatCard` keeps props `label, value, sub, icon, tone, loading`; **the label element must be immediately followed (next sibling) by the value element** (the e2e reads `label -> following-sibling`). Label 13/500 muted sentence case, value 28/32 tabular (tone = text colour from state tokens only), sub 14/20. Icon top-right 16px muted. `StatGrid` = 12-col grid, 24 gap (12 under 640). |
| `DataTable` wrapper (`app/data-table.tsx`) over `ui/table.tsx` | Sits in a `Card` with zero padding on the table; header row 13/500 muted sentence case with a 1px rule under; body rows 48px, 14/20, 1px hairline per row (none after the last), numeric columns right-aligned tabular, addresses/hashes in mono 13; row hover `--wash`; footer row 500 with a heavier rule. **Keep column order and cell count per table** (Holdings is read by cell index). Under 768 the wrapper scrolls horizontally inside its own `overflow-x-auto` box (never the page), first column sticky with the card fill, a 24px fade on the cut edge. |
| `Field` / `TokenAmountInput` / `Input` / `Select` | Label above (14/500, `htmlFor` wired), control 44px high, text 16, border `--input` 1px, radius 4; the unit ("USDC") and MAX sit inside the field at the right: MAX = the tonal secondary `sm` (32), unit 13 muted; helper under at 14 muted, error under at 14 `--danger` with `aria-describedby`; fields stack one column under 640. |
| `FormPanel` (`app/form-panel.tsx`) | A `Card` with a title, one-line description, fields, a `Panel` preview if any, then the action row: **one primary per panel**, secondaries beside it, a one-line disabled-reason (`text-muted`, 14) under the buttons (keep the existing reason strings). |
| `Dialog` (`ui/dialog.tsx`) | Popover surface (`--popover`), 1px hairline, radius 8, padding 24, max 480 (full width minus 32 under 640), title 20/500, description 16, footer buttons right-aligned (stacked full width under 640), flat scrim. Close button 44 tap. |
| `Badge` / `StatusBadge` / `AssetStatusBadge` / `KycBadge` | 24px high, padding 0 8, radius 4, 13/500 sentence case, soft fill + strong text from one state pair: Active, Verified = success; Grace, Price stale = warning; Defaulted, Not verified, KYC expired = danger; Settled, System = info; Cash flow, Commodity, Near risk (the queue badge) = neutral (`--secondary` + foreground). No dots, no icons, no all-caps. Visible text keeps its strings. |
| `HfGauge` (`hf-gauge.tsx`) | Keep `data-level` (`none|safe|caution|danger`), `aria-label="Health factor"` and the `formatHf` text. Readout 28/32 500 tabular (20 in `compact`), label text beside it (`No debt`, `Healthy`, `At risk`, `Liquidatable soon`) so state is never colour alone; track 6px high, radius 4, `--secondary`-darker track `color-mix(foreground 10%)`, fill = state token (`safe/none` success, `caution` warning, `danger` danger), scale 0 to 2, fixed 1px tick marks at HF 1.0 and 1.5 in `--line-strong`. Fill width animates by transform (scaleX) 240ms only. Thresholds unchanged (green > 1.5, amber 1.1 to 1.5, red < 1.1). |
| `EmptyState` (`app/empty-state.tsx`) | `{ icon, title, description?, action? }`: left-aligned inside a `Panel` or card body, lucide 20px muted, title 16/500 (a noun phrase), helper 14, at most one secondary button. Dashed borders are retired. |
| `Notice` (`app/notice.tsx`, replaces ad-hoc `Alert` looks) | `tone: info|warning|danger`; a card-recipe strip: 16px lucide icon in the state colour, text in ink, no coloured fill beyond the `*-soft` background; wraps `ui/alert.tsx`. |
| Toast (`ui/sonner.tsx`) | Light, card recipe (white, hairline, radius 8), 16 padding, title 14/500 ink, tx hash a mono 13 link with the `.link` underline, state icon colour only; bottom-right >= 768, bottom full-width under; duration unchanged; drop `richColors` fills. Keep `data-sonner-toast` and every toast string ("<label>: confirmed", "failed"). |
| `Skeleton` | static `--secondary` block, radius 4, no pulse. |
| `Tabs` (`ui/tabs.tsx`) | The ink-pill segmented control from C.3, 36 high (44 under 768). |
| `Tooltip` | popover surface, 13px, 150ms delay, never the only carrier of information. |
| `Separator` | 1px `--border`, used only inside a card to close a block; never between sections. |

### C.5 Shell (SYSTEM)

- **Header** (`site-header.tsx`, `nav.tsx`, `kyc-badge.tsx`): `<header>` fixed, full width, `--app-nav` tall (64, 56 under 640), opaque `--background`, 1px bottom hairline from first paint, `z-index: 40`, identical at every scroll depth: no `backdrop-blur`, no transparency, no sticky pill. Its inner box is the page container (`max-width: 1280`, side gutter 80 / 48 / 24). Left: the `wordmark` "RWA Vault" (20px display 500, tracking -0.02em, links to `/` with a plain `<a>`; the emerald dot is removed). Then `<nav aria-label="Primary">` (keep the accessible name) with Portfolio, Onboarding, Market, Vault, Admin (Admin only for role holders, as now): 15px/500, bare words that darken and draw a 1px underline 4px under on hover; current page `aria-current="page"` with a 2px bar under the word in `--foreground` (the green pill is removed). Right cluster: `KycBadge`, then RainbowKit `ConnectButton` (`chainStatus="icon"`, `showBalance={false}`, `accountStatus="address"`). Keep `<header>` as the element (e2e scopes to `header`: it must contain the connect button, the address text and the "KYC verified" / "Not verified" text).
- **`nav-mega` adapted to an app bar:** the dealt `nav-mega` (link columns + a panel on hover) maps to the Market-style mega panel **only on the landing**; the app bar keeps the plain words (five routes need no panel). This is a recorded adaptation.
- **RainbowKit:** `lightTheme({ accentColor: "#06525c", accentColorForeground: "#f7f9f8", borderRadius: "small", fontStack: "system", overlayBlur: "none" })` in `providers.tsx`; remove `darkTheme`. Sonner `theme="light"`.
- **Responsive header:** >= 1024 everything inline. 768 to 1023: words stay inline, `KycBadge` shortens to "KYC verified" (no date) and the chain icon hides if space runs out. Under 768: wordmark, the Connect button (compact) and a 44x44 menu button (`aria-expanded`, tonal secondary) that opens a **full-screen sheet** (56px rows with the five routes at 20px, the KYC badge at the top, closes on any tap, Esc, focus trapped); the inline `<nav aria-label="Primary">` is hidden on those widths and the sheet holds an equally named nav.
- **Main:** `<main id="top">`, container 1280 with the same gutters as the header (equal left and right edges: the header, the page header, the cards and the footer all end on the same two lines, x 80 and 1360 at 1440, x 24 and 366 at 390), top padding `--app-nav + 32`, bottom 96. `scroll-padding-top: var(--app-nav)`.
- **App footer** (`app-footer.tsx`, new, last child of `(app)/layout.tsx`): one quiet row on the page ground, hairline on top: left `RWA Vault`, centre the connected network name (or "Not connected"), right links "Overview" (`/`) and "Docs" only if a real URL exists; legal line `Testnet software. Not audited.` 13px muted. No columns, no dark band (the dark band is a landing rhythm).
- **Page header pattern** (every tab): `PageHeader` then content. Titles, descriptions below.
- **Page rhythm:** sections 48 apart; cards 24 apart (12 under 640); a card's inner groups 16; heading to content 16 inside a card, 24 under a `Section` head (32 under a `PageHeader`).
- **Error/empty/loading:** loading = `Skeleton` blocks of the final size (no layout shift); stale price and RPC failures = `Notice`; disconnected = `ConnectGate` card (below).
- **`ConnectGate`:** a card, left-aligned, lucide `Wallet` 20, the tab's `message` as the 16/500 title, then the ConnectButton (primary). No extra helper text. Keep the "Connect your wallet ..." messages (e2e matches `/connect your wallet/i` and `/connect/i`).
- **`UnsupportedNetwork`:** `Notice` (warning) with the existing text and switch buttons (secondary).

### C.6 Tab direction (information hierarchy and responsive behaviour)

Container is 1280 at 1440 with a 12-col grid (24 gap). Breakpoints checked: 1440, 1024, 768, 390. Page-level grid classes: `lg:grid-cols-12` from 1024; 768 uses 2 columns where stated; 390 is one column and 2-up stats.

**Portfolio** (what you own, owe, earn). Leads with net worth.
- Order: [notices: stale price, RPC error] -> stats -> Holdings -> Loans -> (Dividends 7 cols + Lending 5 cols) -> Activity.
- Stats: 1440 and 1280: five equal cards in one row; 1024 and 768: Net worth full row (38px figure) then 2x2; 390: Net worth full row then 2x2 (165-wide tiles, labels may wrap to two lines).
- Holdings is the page's table: full width, `DataTable`, status and maturity as badges, actions column holds `Redeem at par`; footer row "Total holdings". Under 768: contained horizontal scroll, Asset column sticky.
- Loans: one card per loan, left the numbers (Collateral, Debt, Liquidation price) and right the `HfGauge`; `INV-ACME loan` title string stays; at 768 the gauge goes under the numbers; at 390 one column.
- Activity: a table of events with the explorer link as the last cell (link look), newest first; empty state per C.7.
- Disconnected: header + `ConnectGate` card only (no skeleton wall).

**Onboarding** (verify, fund, go). Leads with the 3-step checklist.
- 1440: two columns 5/7: left "Get started" checklist (three steps, done steps in ink with a lucide check in success, not struck through; current step bold; the card ends with the one primary "You are ready: go to Market" link-button), right a stack: Identity verification (status, expires, claim hash mono, the testnet shortcut as a `Notice` warning with the `Testnet self-attest` / `Renew self-attestation (testnet)` button inside) then the faucet card (balance at the top right, amount field with MAX, `Get test USDC` primary).
- 1024: same 5/7. 768 and 390: single column in the order checklist, identity, faucet (the checklist first so the next step is on the first screen). The amber dashed "testnet shortcut" box becomes a `Notice` with the warning icon.

**Market** (assets, pricing, order book). Leads with the two asset cards.
- 1440: two asset cards side by side (6+6), each: title row (symbol, name, Cash flow / Commodity badge, status badge), a 3x3 definition grid (Face value, Fair value, Discount to face, PD, LGD, Discount rate, Maturity, Max LTV / Liq. threshold, Liquidation bonus) with 13/500 muted labels over 16 values (each label immediately followed by its value), a supply progress bar (4px), the document hash (mono chip + copy glyph, the `Copy` button named), and the pricing explainer as an inset `Panel` showing the formula in mono 13. Under 1024: one card per row; 390: definition grid 2 columns.
- Below: Order book (table, `Buy` button per row, premium/discount badge "vs fair value" with sign and success/danger text), then Create listing and Your listings side by side (6+6; stacked under 1024), both behind `ConnectGate`. The Buy dialog follows `Dialog` and keeps `Cost (rounded up)` and "Approve & buy". The order book table is read on the first screen at 1440 (so the asset cards stay compact: no card taller than 360px at 1440).

**Vault** (lend, borrow, positions, liquidations). Leads with the pool stats.
- Pool stats: 1440 one row of four (TVL, Cash available, Total debt, Utilisation) and a second row of three (Borrow APR, Supply APR, First-loss reserve) spanning 3+3+3 with the last cell empty-free (use span-4 x 3 for the second row); 1024 same; 768 2-up; 390 2-up.
- Then Lend USDC (5 cols) and Borrow against RWA (7 cols) side by side from 1024; stacked below, Lend first. Borrow: asset chooser as two selectable tiles (selected = 2px ring in `--primary`, not green), then Deposit collateral and Borrow USDC fields, the "Position after this transaction" `Panel` with the health factor gauge last, then **Deposit & borrow** (the one primary).
- Your positions: one card per asset with the five numbers (Collateral, Debt, LTV, Liquidation price, Health factor + `HfGauge`), then two forms (Repay and Withdraw collateral) side by side (stacked under 1024), then the dividends block (a `Panel` with Sync dividends -> auto-repay and Claim vault dividends). Settled assets show the `Settle collateral at par` notice and button.
- Liquidation queue last: a table (borrower, collateral, debt, HF gauge compact, `Liquidate` button), `Near risk` rows neutral-badged; empty state per C.7. Liquidate dialog keeps `You receive`, `Approve & liquidate`.

**Admin** (operator console; role-gated). Leads with the asset selector and status.
- Header: PageHeader + the asset selector as `Tabs` (INV-ACME / GOLD-1G, each with a status badge) and the one-line "Asset-scoped cards below follow this selector" help at the right (under on < 1024).
- Status strip: eight stat cards (2 rows of four at 1440; 2-up at 768 and 390).
- Demo runbook: a `Panel`-based list of the eight steps in two columns (one column under 1024), each step a numbered row (number in a 24px outlined square, check in success when done, the location link in `.link` look); the card is collapsible-free (no accordion).
- Then two columns of action cards (Cash flows, Risk config, Gold price feed | Lifecycle, Issuance, Compliance, Treasury) each a `FormPanel` with the role chip (`neutral` badge such as `OPERATOR`: sentence case "Operator", "Risk admin" in text; the underlying role constants are untouched), single column under 1024. Dangerous actions (Mark defaulted) are the tonal secondary with danger text, never a red fill. Presets ("Fill 2,500 USDC", "PD 50%", "Fill shortfall") are tonal `sm` buttons above their field. Keep card ids/anchors (`#risk`) used by the runbook links.
- Access denied: a card with `Lock` icon, the role names, and a link-button back to Portfolio.

### C.7 Copy rewrites (titles, headings, helper text, empty states)

Rules: sentence case; headings name a thing; helper one line (<= 22 words); buttons verb + object; no slop words; no exclamation marks; plain `x`/`-` ASCII stays as the existing code writes numbers. **Do not change any string in the "must keep" list (C.8).**

| Where | Current | New |
|---|---|---|
| Portfolio h1 / description | "Portfolio" / "Your holdings, loans, dividends and lending position in one place." | "Portfolio" / "Holdings, loans, dividends and your lending position, valued at on-chain fair value." |
| ConnectGate (portfolio) | "Connect your wallet to see your holdings, loans and dividends." | keep |
| Holdings description | "Total owned = wallet balance + collateral locked in the vault, valued at the on-chain fair value." | "Total owned is your wallet balance plus collateral locked in the vault, at on-chain fair value." |
| Loans description | "Open borrows against your collateral. Liquidation price = debt ÷ (collateral × threshold)." | "Open borrows against your collateral. Liquidation price is debt ÷ (collateral × threshold)." |
| Loans empty | "No open loans. Deposit an RWA token as collateral in the vault to borrow USDC." | "No open loans. Lock an RWA token in the Vault to borrow USDC." (+ `EmptyState` action "Open the Vault" link-button) |
| Dividends / Lending descriptions | existing | keep, shorten the first sentence if it exceeds 22 words |
| Activity description | "Your on-chain history, newest first (reconstructed from contract logs)." | "Your on-chain history, newest first, rebuilt from contract logs." (**must contain "Your on-chain history"**) |
| Activity empty | "No activity yet. Claim USDC from the faucet and verify your identity on the Onboarding tab to get started." | "No activity yet. Verify your wallet and take test USDC on the Onboarding tab to begin." (action: "Open Onboarding") |
| Stat subs | "Wallet + collateral + lending + dividends − debt" | keep |
| Onboarding h1 / description | "Onboarding" / "Verify your wallet and get test USDC to trade tokenized real-world assets." | "Onboarding" / "Verify your wallet and take test USDC, then trade tokenized real-world assets." |
| Checklist | "Get started" / "Three steps before you can trade." | keep title; "Three steps before you can trade." keep |
| Faucet description | "Mock USDC has no value. Request up to $10,000 per call, as often as you like." | keep (it is accurate) |
| Identity card shortcut | "TESTNET SHORTCUT" label + "Attest to your own identity for 30 days with one transaction. This is a demo convenience only: production uses off-chain KYC and approval by a KYC_ADMIN." | label "Testnet shortcut" (sentence case); text keep |
| Market h1 / description | "Market" / "Tokenized real-world assets with transparent pricing. Trading is limited to KYC-verified wallets." | "Market" / "Tokenized real-world assets with a pricing formula you can read. Only KYC-verified wallets can trade." |
| Pricing panel head | "HOW WE PRICE THIS" | "How we price this" |
| Order book (title **keep**) description | "Peer-to-peer listings, settled atomically in USDC. Both sides must be KYC-verified. Listings whose seller no longer holds or has approved enough tokens are hidden." | "Peer-to-peer listings, settled in USDC in one transaction. Both sides must be KYC-verified. Listings the seller can no longer fill are hidden." |
| Order book empty | "No open listings. Create one below." | "No open listings. Create one below." keep |
| Create listing / Your listings | existing | keep titles; "Cancelling deletes the listing; your tokens never left your wallet." keep |
| Vault h1 / description | "Vault" / "Lend USDC, borrow against tokenised real-world assets, and let asset dividends repay your loan automatically." | "Vault" / "Lend USDC, borrow against tokenized real-world assets, and let asset dividends repay your loan." (prose uses "tokenized"; the label "Utilisation" stays as is, the e2e reads it) |
| Lend USDC / Borrow against RWA titles | **keep** | descriptions keep |
| Your positions empty | "No collateral or debt yet. Deposit an asset above to open a position." | "No positions yet. Lock an asset in Borrow against RWA to open one." |
| Liquidation queue description | "Positions with health factor below 1.0 can be liquidated by any verified wallet for a bonus. Positions under 1.1 are shown greyed as near risk." | "Any verified wallet can liquidate a position below health factor 1.0 and earn the bonus. Positions under 1.1 are marked near risk." |
| Liquidation queue empty | "No positions at risk. N active loans tracked, all healthy (HF ≥ 1.10)." | keep the sentence (it carries the count); render in `EmptyState` with a `ShieldCheck` icon |
| Admin h1 / description | "Admin" / "Operator, risk and issuer console used to drive the live demo. Every control shows the role it needs." | "Admin" / "Operator, risk and issuer controls for the live demo. Each card names the role it needs." |
| Admin selector help | "Asset-scoped cards below follow this selector; the gold feed always targets GOLD-1G." | keep |
| Access denied | existing | keep text (e2e matches `/access|role|not authori/i`) |
| Toasts, disabled reasons, errors | existing | keep every string and every transaction label |

### C.8 Must keep (e2e contract; grep `e2e/demo.spec.ts` before renaming anything)

- **Control names (visible text / accessible name):** `Connect Wallet`, `Get test USDC`, `Testnet self-attest`, `Renew self-attestation (testnet)`, `Approve & supply`, `Deposit & borrow`, `Approve & buy`, `Buy`, `Approve & distribute`, `Fill 2,500 USDC`, `Sync dividends`, `PD 50%`, `Apply config`, `Fill shortfall`, `Approve & fund`, `Mark settled`, `Approve & liquidate`, `Liquidate`, `Settle collateral at par`, `Redeem at par`, `Redeem` (exact, in the dialog), `Sync`, `Fund settlement`.
- **Field labels:** `Amount to supply`, `Deposit collateral`, `Borrow USDC`, `USDC to repay`, `Amount (INV-ACME)` (regex).
- **Landmarks and attributes:** `<header>` containing the connect button, address, `KYC verified` / `Not verified`; `<nav aria-label="Primary">` with links `Portfolio`, `Onboarding`, `Market`, `Vault`, `Admin` (exact names); exactly one `<h1>` per tab; `[data-slot="card"]` on every card; `[data-level]` on the HF gauge (`danger` etc.); `[data-sonner-toast]` with the "...: confirmed" / "failed" text; `role="dialog"` dialogs.
- **Card text anchors (the test finds a card by text it contains):** `Total owned`, `Loans`, `INV-ACME loan`, `INV-ACME position`, `Your on-chain history`, `Lifecycle`, `Risk config`, `Test USDC faucet`, `Borrow against RWA`, `Lend USDC`, `Liquidation queue`, `Order book`.
- **Label then value as sibling elements** (value is `following-sibling::*[1]` of the label's text element): `Net worth`, `Total collateral`, `Total debt`, `Lending position`, `Cash available`, `Utilisation`, `Borrow APR`, `Collateral`, `Collateral value`, `Debt`, `LTV`, `Health factor`, `Fair value now (on-chain)`, `Fair value after change`, `Your deposit`, `Shortfall`, `You receive`, `Cost (rounded up)`.
- **Other strings:** `Near risk`, `Refreshing…`, `has settled: redeem collateral at par`, `$10,000.00` (faucet balance), `connect your wallet` messages.
- **Holdings table:** keep column order and cell count (cells[1] wallet, [2] locked, [3] total owned, [5] position value).
- If a name must change, grep `e2e/demo.spec.ts` and update the selector in the same commit.
- **Never run `e2e/run.sh`**: it stops and recreates the user's anvil chain. Visual verification against the live chain is read-only (C verification, section E).

---

## D. File ownership and phases

### D.1 Phases

0. **Phase 0, SYSTEM only (blocks everyone):** the route-group move (A.7): `git mv` the five route folders into `web/src/app/(app)/`, create `(app)/layout.tsx` (the current layout, light, with `<AppFooter/>`), `(landing)/layout.tsx` (minimal root layout: fonts, kit links, head lines, `<KitRuntime/>` slot) and a placeholder `(landing)/page.tsx` ("/" renders something so the route resolves), delete `app/layout.tsx` and `app/page.tsx`; `globals.css` tokens (C.2), fonts, `ui/*` restyle, `components/app/*` primitives, header/nav/footer. Run `pnpm exec tsc --noEmit`, `pnpm build`. Commit. Tell the others the primitive API.
1. **Phase 1, parallel:** LANDING agent and the five TAB agents.
2. **Phase 2:** verification (E), screenshots, fixes.

### D.2 Ownership

| Agent | Owns (writes only here) |
|---|---|
| SYSTEM | `web/src/app/globals.css`, `web/src/app/providers.tsx`, `web/src/app/(app)/layout.tsx`, fonts, `web/src/components/ui/*`, top-level `web/src/components/*.tsx` (`site-header`, `nav`, `kyc-badge`, `hf-gauge`, `stat-card`, `connect-gate`, `asset-status-badge`, `token-amount-input`, `unsupported-network`), new `web/src/components/app/*` (PageHeader, Section, Panel, StatGrid, DataTable, FormPanel, EmptyState, Notice, AppFooter, MobileNavSheet), `web/public/assets/**` EXCEPT what LANDING needs (SYSTEM does not touch it), `.gitignore`, `web/next.config.ts` only if needed. |
| LANDING | `web/src/app/(landing)/layout.tsx`, `web/src/app/(landing)/page.tsx`, `web/src/components/landing/**`, `web/public/assets/**` (the kit subset in B.5), `web/public/share.jpg`, `web/public/favicon.svg`, `web/src/app/favicon.ico` replacement if needed. Never touches app tokens or `ui/*`. |
| TAB Portfolio | `web/src/app/(app)/portfolio/**`, `web/src/components/portfolio/**` |
| TAB Onboarding | `web/src/app/(app)/onboarding/**`, `web/src/components/onboarding/**` |
| TAB Market | `web/src/app/(app)/market/**`, `web/src/components/market/**` |
| TAB Vault | `web/src/app/(app)/vault/**`, `web/src/components/vault/**` |
| TAB Admin | `web/src/app/(app)/admin/**`, `web/src/components/admin/**` |

Shared and frozen for everyone: `web/src/lib/*`, `web/src/hooks/*`, `web/src/config/*`, `web/src/abi/*`, `*.test.ts`, `contracts/**`, `e2e/**` (selector edits only per C.8, in the same commit), all logic/math files (`compute.ts`, `math.ts`, `vault-math.ts`, `logic.ts`, `use-*.ts`): visual and markup changes only. A tab agent that needs a primitive that does not exist asks SYSTEM (or builds a local component inside its own folder using tokens only; no raw colours).

Git: stage only your own files; never `checkout`, `reset`, `stash` or `clean`; on an `index.lock` collision wait and retry; commit messages end with `Co-authored with Claude Code — AIVH AI Venture Holdings LLC`. Do not commit the skill, `web/.taste-skill/`, `node_modules` or `.next`.

---

## E. Verification checklist

Commands (each owner runs its own; Node 22, pnpm, from `/home/suyash/effiti/Hackathon/Web3/rwa-defi-app/web`): `pnpm exec tsc --noEmit`, `pnpm lint`, `pnpm test` (vitest, must stay green), `pnpm build`. Serve the production build for checks on a spare port: `pnpm build && pnpm start -p 3300` (do NOT use 3200, which serves the user's demo state, and do not stop anvil on 8545).

**Landing (gate), from `web/`:**
```bash
node $SKILL/scripts/copy-lint.mjs <(page text) --kind software      # draft already 0 FAIL / 0 WARN
node $SKILL/scripts/gate.mjs --start http://127.0.0.1:3300/ --kind software \
  --category "RWA lending vault for tokenized invoices and gold" --primary "Open the app"
node $SKILL/scripts/gate.mjs                                         # until the last line is GATE: PASS or GATE: OPEN
```
Rebuild before every gate run (it checks the running server). Also per `SKILL.md` step 6: `consistency.mjs --widths 1440,1024,820,768,390 --rhythm-widths 1440,820,768,390 --profile .taste-skill/chrome-check --page software --category ... --primary "Open the app"`, `assets/layout/check.mjs --url http://127.0.0.1:3300/ --sizes 1440x900,1024x768,820x1180,768x1024,390x844 --shots shots/layout`, `shoot.mjs`, `perf.mjs`. Max three gate rounds; waivers only with a reason in `.taste-skill/waivers.json`; never edit the kit's files. A gate that reports `GATE: SETUP` on a framework shell means the page was not served: arm with the URL and re-run.

**Landing screenshots (1440x900 and 390x844) must show:** hero alone on the first screen (no neighbour), h1 "RWA lending for verified investors" on two lines at 1440, the notice line with 101, both buttons above the fold, the window with fair value $0.9880 / HF / debt visible above the fade, the painted ground present (not empty), the pause disc; every later section exactly one screen with its h2 top-aligned; the statement section half-ink at rest and fully readable; both diagrams drawn (not empty); the dark band is one section and not adjacent to the footer; equal left/right edges; focus ring visible on Tab (skip link first); reduced-motion shot shows every finished state and nothing hidden; no console errors; no hydration warnings in dev.

**App screenshots (every tab at 1440x900 and 390x844, disconnected via `http://127.0.0.1:3300/<route>` AND connected read-only):** connected shots use the e2e injected wallet (`e2e/wallet.ts`) against the already-running anvil, **reads only** (no transactions, no state change; never run `run.sh`, which resets the chain). Required to see:
- header: fixed, opaque, hairline, wordmark, five words with the 2px current bar, KYC badge + connect on the right; at 390 wordmark, connect and the menu button, the sheet opens full screen with 56px rows.
- no green pill, no dark ground, no uppercase tracked labels, no `font-semibold`, no emerald anywhere except the success state tokens (the new success is `#15693c`, not `emerald`).
- Portfolio: stats row (5-up at 1440; Net worth + 2x2 at 390), Holdings table with badges and `Redeem at par` only for settled assets, Loans with HF gauge (amber at 1.34), no horizontal page scroll at 390 (the table scrolls inside its card).
- Onboarding: 5/7 columns at 1440, single column at 390, checklist first.
- Market: two asset cards compact, formula in an inset panel, order book visible at 1440 on the first screen.
- Vault: Lend 5 / Borrow 7, preview panel with the gauge, positions, queue.
- Admin: selector, status strip, runbook, two columns of cards.
- Contrast: spot-check muted labels (4.5:1 minimum) and state text; focus ring visible on every control; every control 44px tall under 768.
- Dialog (Buy, Liquidate, Redeem) opens with flat scrim, no blur.
- Toast style checked once by triggering a harmless read-only action or by rendering the Toaster in isolation (no transactions).

**Regression:** `pnpm test` green (pricing, portfolio, vault, market, admin and activity logic). e2e selectors: grep `e2e/demo.spec.ts` for every string in C.8 against the changed files (`rg -n "<string>" web/src`) before committing. Do not run the Playwright walkthrough unless the user asks (it recreates the chain).

**Definition of done:** `GATE: PASS` or `GATE: OPEN` with every open FAIL listed; `tsc`, `lint`, `test`, `build` green; screenshots at 1440 and 390 for "/" and the five routes in `docs/design/screens/` (optional commit); no change to contracts, hooks, math or tx behaviour (diff of `web/src/lib`, `web/src/hooks`, `*.ts` logic files is empty); no violet, no skill files in the repo.

---

## F. Recorded decisions and adaptations (so nobody re-litigates)

1. Landing and app are separate root layouts (route groups) because the kit's global CSS collides with Tailwind; the "/" redirect to /portfolio is removed. The task text names `web/src/app/page.tsx` for LANDING: with route groups it is `web/src/app/(landing)/page.tsx`.
2. Light grade only. The dealt palette is light and the dark evening grade is optional; the old dark theme is retired rather than maintained twice.
3. The palette's ink and action are the same teal (`#06525c`), so primary-button hover cannot "step toward the ink" visibly in the kit's CSS; in the app the primary darkens toward black (C.3). On the landing the kit's own CSS plus the 1px step and press sink show the hover (check `hover` in `consistency.mjs`; fix by markup, never by overriding kit files).
4. "ERC-3643-style" is not claimed on the page: the repo does not say it. The landing says "KYC-gated", "checks the compliance registry on every transfer" (docs/ARCHITECTURE.md).
5. App header is 64px (56 on phones) instead of the kit's 72/56, and the app footer is a single row: a recorded app-bar adaptation. `nav-mega` panels live on the landing only.
6. App text is 14px for helper text and table cells (the skill's 16px minimum is a landing rule); labels 13px; nothing under 13px.
7. Cross-root-layout links (landing <-> app) are hard navigations.
8. Hero moment `cursor-spotlight` is not used; one moment total (`word-highlight`).
