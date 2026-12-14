import { Arrow } from "./glyphs";

// Hero "centred" (layout-v4.md): notice line, h1, lead, two buttons, then one lit frame holding the real Vault tab as
// live HTML. The markup is the finished (repaid) picture; layout.js [data-ly-steps] replays it as a loop and the CSS in
// landing.css swaps the debt, health factor and gauge on the .is-off state of the last [data-step]. No script of ours.

const WINDOW_LABEL =
  "RWA Vault's Vault tab: a 4,000 INV-ACME position with 2,500 USDC debt and health factor 1.34; a 2,500 USDC coupon then repays 100 USDC of the debt.";

const PAINTING_PALETTE = JSON.stringify({ bg: "#a3b0b6", accent: "#c49a6c" });
const PAINTING_PARAMS = JSON.stringify({ blur: 1, brush: 0.35, slope: 0, hillY: 0.3, horizon: 0.62, drift: 0 });

export function Hero() {
  return (
    <section className="hero hero--centred" data-enter aria-labelledby="hero-h">
      <div className="wrap">
        <div className="hero-text">
          <div className="hero__c">
            <p className="hero-notice">Deploys to Base Sepolia and local anvil. 101 contract tests pass.</p>
            <h1 id="hero-h">RWA lending for verified investors</h1>
            <p className="hero__lead">
              Buy tokenized invoices and gold, lock them as collateral and borrow USDC. Each price comes from a formula you can read on-chain, and every holder is KYC-checked.
            </p>
            <div className="btn-row">
              <a className="btn btn--primary" href="/portfolio">Open the app<Arrow /></a>
              <a className="btn btn--secondary" href="#pricing">See how pricing works</a>
            </div>
          </div>
          <div
            className="hero__window"
            data-fx="painterly-landscape"
            data-fx-seed="7"
            data-fx-palette={PAINTING_PALETTE}
            data-fx-params={PAINTING_PARAMS}
            data-ui-pause-host
          >
            <div className="ly-piece hw lw ui">
              <div className="hw__shot" role="img" aria-label={WINDOW_LABEL}>
                <div className="hw__bar">
                  <span className="hw__nav">
                    <span>Portfolio</span>
                    <span>Onboarding</span>
                    <span>Market</span>
                    <span className="is-current">Vault</span>
                  </span>
                  <span className="hw__kyc">KYC verified</span>
                </div>
                <div className="hw__body" data-ly-steps="900">
                  <div className="hw__feed">
                    <p className="hw__label">Activity</p>
                    <ul>
                      <li data-step>Coupon paid: <b>2,500 USDC</b></li>
                      <li data-step>Vault claims <b>100 USDC</b></li>
                      <li data-step>Debt repaid by <b>100 USDC</b></li>
                    </ul>
                  </div>
                  <div className="hw__pos">
                    <div className="hw__head">
                      <span className="hw__title">INV-ACME position</span>
                      <span className="lw-badge">Active</span>
                    </div>
                    <div className="hw__fv">
                      <span>Fair value <b>$0.9880</b> per token</span>
                      <span className="hw__chip">= $1.0000 x 0.9880 / 1.0000</span>
                    </div>
                    <dl className="hw__kv">
                      <div><dt>Collateral</dt><dd>4,000.00 INV-ACME</dd></div>
                      <div><dt>Collateral value</dt><dd>$3,952.00</dd></div>
                      <div>
                        <dt>Debt</dt>
                        <dd className="hw__swap"><span className="before">$2,500.00</span><span className="after">$2,400.00</span></dd>
                      </div>
                    </dl>
                    <div className="hw__gauge">
                      <span className="hw__glabel">Health factor</span>
                      <span className="hw__hf">
                        <b className="hw__swap"><span className="before">1.34</span><span className="after">1.40</span></b>
                        <span className="hw__state">At risk</span>
                      </span>
                      <span className="hw__track">
                        <i className="before" style={{ width: "67%" }} />
                        <i className="after" style={{ width: "70%" }} />
                      </span>
                    </div>
                  </div>
                  <i className="hw__flag" data-step aria-hidden="true" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
