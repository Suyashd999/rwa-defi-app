import { cssVars } from "./glyphs";

// #compliance: two cards 6 + 6, a hub diagram (the registry and its four checks) and a UI fragment (the KYC card).
// The hub is held still (pulse none) and so is the KYC fragment (`data-ui-still`). The two .group wrappers stack in one
// flow on a phone (no fixed screen height, so no dead ground); from 640px landing.css makes them `display: contents`.

const HUB = {
  layout: "hub",
  alt: "ComplianceRegistry checks every transfer of INV-ACME and GOLD-1G, and every call from the marketplace and the lending vault",
  center: { label: "ComplianceRegistry", meta: "isVerified", icon: "ui:shield-check" },
  spokes: [
    { label: "INV-ACME", icon: "ui:file-text" },
    { label: "GOLD-1G", icon: "ui:coins" },
    { label: "Marketplace", icon: "ui:store" },
    { label: "Lending vault", icon: "ui:landmark" },
  ],
  // held still, like the lifecycle diagram: no node changes when the card scrolls into view (the gate reads that as a
  // scroll reveal); the hero window is the page's one loop
  motion: { pulse: "none" },
};

// The hub's names for a phone, in the diagram's reading order: the centre, then what it checks.
const KEY = [
  ["shield-check", "ComplianceRegistry"],
  ["file-text", "INV-ACME"],
  ["coins", "GOLD-1G"],
  ["store", "Marketplace"],
  ["landmark", "Lending vault"],
];

export function Compliance() {
  return (
    <section className="section" id="compliance" aria-labelledby="compliance-h">
      <div className="wrap grid">
        <div className="group">
          <div className="section-head">
            <h2 id="compliance-h">ComplianceRegistry: only verified wallets can hold tokenized assets</h2>
            <p>
              Every transfer of INV-ACME and GOLD-1G checks the compliance registry, and so do the marketplace and the vault. Self-attestation lasts 30 days on testnet and expires on chain time.
            </p>
          </div>
          <article className="card card--open m-nolift cmp">
            <h3>Checks every asset transfer</h3>
            <div className="panel cmp__panel">
              <div className="dg" data-diagram={JSON.stringify(HUB)} />
            </div>
            {/* a phone draws the hub as icons alone, so the same five names are listed under it (hidden from 640px) */}
            <ul className="cmp__key" aria-hidden="true">
              {KEY.map(([icon, label]) => (
                <li key={label}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/assets/icons/ui-${icon}.svg`} alt="" width={20} height={20} />
                  <b>{label}</b>
                </li>
              ))}
            </ul>
          </article>
        </div>
        <div className="group">
          <article className="card card--open m-nolift cmp">
            <h3>Verifies vault wallets on testnet</h3>
            <p>On testnet you attest yourself for 30 days. In production a KYC admin backed by a real provider sets the status.</p>
            <div className="panel cmp__panel">
              <div className="stage">
                <div
                  className="at-rise fit"
                  style={cssVars({ "--fit-max": "400px", "--ax": "max(24px, 50% - 200px)", "--ay": "32px", "--ay-sm": "24px" })}
                  data-ui-still
                >
                  <div
                    className="lw ui kc"
                    role="img"
                    aria-label="Identity verification card: status Verified, expires in 30 days 0 hours, with the buttons Renew self-attestation (testnet) and Get test USDC"
                  >
                    <div className="kc__head">
                      <span className="kc__title">Identity verification</span>
                      <span className="lw-badge">Verified</span>
                    </div>
                    <dl className="kc__kv">
                      <div><dt>Status</dt><dd>Verified</dd></div>
                      <div><dt>Expires in</dt><dd>30d 0h</dd></div>
                    </dl>
                    <div className="kc__actions">
                      <span className="kc__btn">Renew self-attestation (testnet)</span>
                      <span className="kc__btn kc__btn--primary">Get test USDC</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}
