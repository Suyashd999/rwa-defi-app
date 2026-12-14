// #risk: the page's one statement, set in type only. The dealt moment `word-highlight` (data-moment) turns the words
// from half ink to ink as the paragraph crosses the screen; without script, on a phone-still or under reduced motion
// every word is ink. Plain text, no <strong>: the palette is mono-accent, so an accent word would be invisible.

export function Statement() {
  return (
    <section className="section statement" id="risk" data-moment="word-highlight" aria-labelledby="risk-h">
      <div className="wrap grid">
        <h2 id="risk-h" className="span-5">One RiskEngine sets every limit</h2>
        <p className="mo-wh__text span-6 start-7">
          Every loan is only as good as its price, so the price is public. Fair value, loan limits, health factor and liquidation all read one RiskEngine contract. When health factor falls below 1, any verified wallet can liquidate.
        </p>
      </div>
    </section>
  );
}
