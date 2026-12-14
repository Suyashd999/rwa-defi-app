// #risk: the page's one statement, set in type only. The dealt moment `word-highlight` (data-moment) turns the words
// from half ink to ink as the paragraph crosses the screen; without script, on a phone-still or under reduced motion
// every word is ink. Plain text, no <strong>: the palette is mono-accent, so an accent word would be invisible.
// The words sit in 7 columns (the split's k=5 line) so the statement is seven lines, not eight: the gate counts display-size words as
// headings, and the last line has to sit high enough that it never shares a screen with the next section's h2.

export function Statement() {
  return (
    <section className="section statement" id="risk" data-moment="word-highlight" aria-labelledby="risk-h">
      <div className="wrap grid">
        <h2 id="risk-h" className="span-5">One RiskEngine sets every limit in the vault</h2>
        <p className="mo-wh__text span-7 start-6">
          Every loan is only as good as its price, so the price is public. Fair value, loan limits, health factor and liquidation all read one RiskEngine contract. When health factor falls below 1, any verified wallet can liquidate.
        </p>
      </div>
    </section>
  );
}
