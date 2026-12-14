import type { CSSProperties } from "react";

// Small inline marks the kit's markup uses as written (chevron on a nav word, the drawn arrow on a primary button).
// Server components: no state, no client code.

export function Chev() {
  return (
    <svg className="chev" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M3 4.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Arrow() {
  return (
    <svg className="m-arrow" viewBox="0 0 12 12" aria-hidden="true">
      <path className="m-arrow__stem" d="M1 6h8" />
      <path className="m-arrow__head" d="M4.5 2.5 8 6l-3.5 3.5" />
    </svg>
  );
}

/** Typed custom properties for an inline style (the kit sets --ax, --ay, --p-h, --fit-max on its own elements). */
export const cssVars = (vars: Record<string, string>) => vars as CSSProperties;
