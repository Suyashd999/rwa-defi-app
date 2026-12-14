import { Arrow } from "./glyphs";

// footer.closing: row 1 the close (close-type: the h2, one line, one big button), row 2 the directory (footer-dark:
// the wordmark at 48px, two link columns, the legal row). One dark ground; the lending band is not next to it.

const PRODUCT = [
  ["Fair value", "#pricing"],
  ["Verified wallets", "#compliance"],
  ["Lending", "#lending"],
  ["Demo", "#demo"],
];
const APP = [
  ["Portfolio", "/portfolio"],
  ["Onboarding", "/onboarding"],
  ["Market", "/market"],
  ["Vault", "/vault"],
];

export function Closing() {
  return (
    <footer className="footer closing footer--dark ground-inverse" aria-labelledby="close-h">
      <div className="wrap">
        <div className="closing__cta close--type">
          <div className="section-head">
            <h2 id="close-h">Try the vault on local anvil</h2>
            <p className="t-small muted">Free test USDC from the faucet. Testnet software. Not audited.</p>
          </div>
          <a className="btn btn--primary btn--xl btn--wide" href="/portfolio">Open the app<Arrow /></a>
        </div>
        <div className="closing__links">
          <div className="grid">
            <div className="span-6 stack-5"><a className="footer__mark" href="#top">RWA Vault</a></div>
            <div className="span-3 start-7 footer__col">
              <h3>Product</h3>
              <ul>{PRODUCT.map(([name, href]) => <li key={name}><a href={href}>{name}</a></li>)}</ul>
            </div>
            <div className="span-3 footer__col">
              <h3>App</h3>
              <ul>{APP.map(([name, href]) => <li key={name}><a href={href}>{name}</a></li>)}</ul>
            </div>
          </div>
          <div className="footer__legal">
            <span>&copy; 2026 RWA Vault</span>
            <span>Testnet software. Not audited.</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
