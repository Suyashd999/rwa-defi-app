import { Chev, cssVars } from "./glyphs";

// nav-mega (sections-library.md): the wordmark, four words that each match a section h2, one panel under Lending that
// lists the four real app pages and one picture card (a still health-factor gauge on the lit ground), and the main
// action. Links into the app are plain anchors: the landing and the app are separate root layouts.

const APP_LINKS = [
  { group: "Lend and trade", items: [
    { href: "/vault", name: "Vault", line: "Lend USDC, borrow against RWA" },
    { href: "/market", name: "Market", line: "Buy tokenized invoices, gold" },
  ] },
  { group: "Your account", items: [
    { href: "/onboarding", name: "Onboarding", line: "Verify and fund a test wallet" },
    { href: "/portfolio", name: "Portfolio", line: "Holdings, loans, dividends" },
  ] },
];

export function LandingNav() {
  return (
    <header className="nav">
      <div className="wrap nav__bar">
        <a className="skip-link" href="#top">Skip to content</a>
        <a className="nav__logo" href="#top">RWA Vault</a>
        <nav className="nav__links" aria-label="Main">
          <div className="nav__item"><a className="nav__link" href="#pricing">Fair value</a></div>
          <div className="nav__item"><a className="nav__link" href="#compliance">Verified wallets</a></div>
          <div className="nav__item">
            <a className="nav__link" href="#lending">Lending <Chev /></a>
            <div className="nav__menu">
              <div className="wrap grid">
                {APP_LINKS.map((col) => (
                  <div key={col.group} className="menu-col span-3">
                    <p className="t-label">{col.group}</p>
                    {col.items.map((it) => (
                      <a key={it.href} href={it.href}>{it.name}<span>{it.line}</span></a>
                    ))}
                  </div>
                ))}
                <a className="menu-card span-3 start-10" href="#lending">
                  <div className="panel">
                    <div className="stage">
                      <div className="at-corner" style={cssVars({ "--ax": "24px", "--ay": "28px" })} data-ui-still>
                        <div className="lw ui hg" role="img" aria-label="Health factor 1.40, at risk">
                          <span className="hg__label">Health factor</span>
                          <span className="hg__row"><b className="hg__num">1.40</b><span className="hg__state">At risk</span></span>
                          <span className="hg__track"><i /></span>
                        </div>
                      </div>
                    </div>
                  </div>
                  <span className="t-card">Health factor</span>
                  <span className="t-small muted">Liquidatable below 1</span>
                </a>
              </div>
            </div>
          </div>
          <div className="nav__item"><a className="nav__link" href="#demo">Demo</a></div>
        </nav>
        <div className="nav__actions">
          <a className="btn btn--primary" href="/portfolio">Open the app</a>
        </div>
        <button className="nav__toggle" type="button" aria-expanded="false" aria-label="Menu">
          <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M2 5h14M2 13h14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
        </button>
      </div>
    </header>
  );
}
