// #demo: the eight-step demo in numbers. Text left (h2, line, end state), a rows card right (Does / Result). Every
// figure is the README demo table's, shortened; the actor is inside each sentence.

const STEPS = [
  ["Both take 10,000 USDC and self-attest", "Both verified"],
  ["Lender supplies 5,000 USDC", "5,000 shares"],
  ["Borrower buys 4,000 INV-ACME at $0.98", "Pays 3,920 USDC"],
  ["Borrower deposits 4,000 INV-ACME, borrows 2,500 USDC", "Health factor 1.34"],
  ["Operator distributes a 2,500 USDC coupon", "Debt about 2,400; HF 1.40"],
  ["Risk admin sets INV-ACME PD to 50%", "Fair value 0.70; HF 0.99"],
  ["Lender liquidates 1,200 USDC", "Gets 1,800 INV-ACME; HF 1.09"],
  ["Operator funds settlement; both redeem", "Borrower about 1,000; lender 1,800"],
];

// Health factor after steps 4 to 7, the README's own figures. The fill is HF / 2 (the app's gauge scale: ticks at 1.0
// and 1.5); the state words are the gauge's (At risk 1.1 to 1.5; below 1.1 danger), "Liquidatable" below 1.
const HF = [
  { step: 4, what: "Deposit and borrow", hf: "1.34", fill: 67, state: "At risk", danger: false },
  { step: 5, what: "Coupon repays 100 USDC", hf: "1.40", fill: 70, state: "At risk", danger: false },
  { step: 6, what: "PD set to 50%", hf: "0.99", fill: 49.5, state: "Liquidatable", danger: true },
  { step: 7, what: "Lender liquidates", hf: "1.09", fill: 54.5, state: "Liquidatable soon", danger: true },
];

export function Demo() {
  return (
    <section className="section" id="demo" aria-labelledby="demo-h">
      <div className="wrap grid">
        <div className="group span-6">
          <div className="split-col">
            <h2 id="demo-h">The eight-step RWA Vault demo, in numbers</h2>
            <p className="t-lead">
              A Foundry test replays the same eight steps and asserts every figure. Run it yourself against anvil or Base Sepolia.
            </p>
            <div
              className="frame frame--lit dm-frame"
              role="img"
              aria-label="Health factor after steps 4 to 7: 1.34 at risk, 1.40 at risk, 0.99 liquidatable, 1.09 liquidatable soon; a position is liquidatable below 1"
            >
              <div className="lw ui dh">
                <div className="dh__head">
                  <span className="dh__title">Health factor, step by step</span>
                  <span className="dh__note">Liquidatable below 1</span>
                </div>
                <ul className="dh__rows">
                  {HF.map((r) => (
                    <li key={r.step} className={r.danger ? "is-danger" : undefined}>
                      <span className="dh__what"><span className="dh__n">{r.step}</span>{r.what}</span>
                      <span className="dh__hf"><b>{r.hf}</b><span className="dh__state">{r.state}</span></span>
                      <span className="hw__track" aria-hidden="true"><i style={{ width: `${r.fill}%` }} /></span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
        <div className="group span-6">
          <div className="card m-nolift dm" data-visual>
            <div className="dm__head" aria-hidden="true">
              <span>Does</span>
              <span>Result</span>
            </div>
            <ol className="rows dm__rows">
              {STEPS.map(([does, result]) => (
                <li key={does}>
                  <span className="rows__name">{does}</span>
                  <span className="rows__value">{result}</span>
                </li>
              ))}
            </ol>
            <div className="dm__foot">
              <p className="demo__end">End state: the borrower holds about 9,580 USDC, the lender 5,600 USDC, and lenders lose nothing.</p>
              <a className="link" href="/onboarding">Start the demo in Onboarding</a>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
