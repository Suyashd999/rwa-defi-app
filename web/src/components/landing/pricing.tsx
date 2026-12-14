// #pricing: the formula and what it gives. Split pair 5 / 6: words left, the pricing card (live HTML, still) on the lit
// ground right. Every figure is the one the Market page prints for INV-ACME (PD 2%, LGD 60%, r 12%, face $1.0000).

const RESULTS = [
  ["At maturity, PD 2.00%", "$0.9880"],
  ["60 days out, PD 2.00%", "$0.9689"],
  ["At maturity, PD 50.00%", "$0.7000"],
];

export function Pricing() {
  return (
    <section className="section" id="pricing" aria-labelledby="pricing-h">
      <div className="wrap">
        <div className="grid">
          <div className="span-5 split-col">
            <h2 id="pricing-h">Fair value of tokenized assets, as one formula</h2>
            <p className="t-lead">
              INV-ACME pays 1 USDC at maturity. The RiskEngine contract discounts that face value for default risk and time, and the vault and the market both read the result.
            </p>
          </div>
          <div className="frame frame--lit frame--split pr-frame span-6 start-7">
            <div className="lw ui pc" role="group" aria-label="How we price this">
              <div className="pc__head">
                <span className="pc__title">How we price this</span>
                <ul className="pc__chips" aria-label="Inputs">
                  <li>PD 2.00%</li>
                  <li>LGD 60.00%</li>
                  <li>r 12.00% / yr</li>
                </ul>
              </div>
              <div className="pc__formula">
                <code>FairValue = Face x (1 - PD x LGD) / (1 + r x t/365)</code>
                <code>= $1.0000 x (1 - 2.00% x 60.00%) / (1 + 12.00% x 0.00/365)</code>
                <code>= $1.0000 x 0.9880 / 1.0000 = $0.9880</code>
              </div>
              <p className="pc__action"><a className="link" href="/market">Try it in Market</a></p>
              <ul className="pc__rows">
                {RESULTS.map(([label, value]) => (
                  <li key={label}><span>{label}</span><b>{value}</b></li>
                ))}
              </ul>
              <p className="pc__foot">GOLD-1G: last pushed spot price, valid 1 day</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
