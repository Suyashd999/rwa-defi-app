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

export function Demo() {
  return (
    <section className="section g2m" id="demo" aria-labelledby="demo-h">
      <div className="wrap grid">
        <div className="group span-5">
          <div className="split-col">
              <h2 id="demo-h">The eight-step demo, in numbers</h2>
              <p className="t-lead">
                A Foundry test replays the same eight steps and asserts every figure. Run it yourself against anvil or Base Sepolia.
              </p>
              <p className="demo__end">End state: the borrower holds about 9,580 USDC, the lender 5,600 USDC, and lenders lose nothing.</p>
          </div>
        </div>
        <div className="group span-6 start-7">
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
          </div>
        </div>
      </div>
    </section>
  );
}
