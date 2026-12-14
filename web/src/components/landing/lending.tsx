// #lending: the page's one dark band (.ground-inverse). One section-size lifecycle diagram of the demo loan, pulsing.

// Seven steps of the demo loan, the numbers from the README demo table, laid out as a zigzag so each card keeps
// its own air (a straight row of seven cards would be too tight to keep their number lines).
const NODES = [
  { id: "supply", label: "Supply", sub: "5,000 USDC", icon: "ui:landmark" },
  { id: "deposit", label: "Deposit", sub: "4,000 INV-ACME", icon: "ui:lock" },
  { id: "borrow", label: "Borrow", sub: "2,500 USDC", icon: "ui:banknote" },
  { id: "coupon", label: "Coupon repays", sub: "100 USDC, HF 1.40", icon: "ui:coins" },
  { id: "pd", label: "PD to 50%", sub: "HF 0.99", icon: "ui:trending-down" },
  { id: "liquidate", label: "Liquidate", sub: "1,200 USDC", icon: "ui:gavel" },
  { id: "settle", label: "Settle at par", sub: "Both redeem", icon: "ui:circle-check", done: true },
];

const LIFECYCLE = {
  layout: "free",
  alt: "Lifecycle of the demo loan from supply to settlement at par",
  nodes: NODES.map((n, i) => ({
    ...n,
    at: [Math.round((0.085 + i * 0.1383) * 1000) / 1000, i % 2 === 0 ? 0.3 : 0.7],
    atCompact: [i % 2 === 0 ? 0.3 : 0.7, Math.round((0.07 + i * 0.143) * 1000) / 1000],
  })),
  edges: NODES.slice(1).map((n, i) => ({ from: NODES[i].id, to: n.id, curve: "elbow" })),
  motion: { cycle: 3.2 },
};

export function Lending() {
  return (
    <section className="section ground-inverse" id="lending" aria-labelledby="lending-h">
      <div className="wrap">
        <div className="section-head">
          <h2 id="lending-h">Lending, borrowing and liquidation in one vault</h2>
          <p>
            Lenders supply USDC. Borrowers lock INV-ACME or GOLD-1G and draw up to 80% or 75% of its value. Coupons repay debt automatically; below health factor 1, a liquidator steps in.
          </p>
        </div>
        <div className="fill lc" data-ui-pause-host>
          <div className="dg" data-diagram={JSON.stringify(LIFECYCLE)} />
        </div>
      </div>
    </section>
  );
}
