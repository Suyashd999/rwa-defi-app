import { describe, expect, it } from "vitest";

import { discountText, dueDateFromDays, tenorDays } from "./logic";

describe("tenorDays", () => {
  it("maps the default 1 day .. 365 days bounds", () => {
    expect(tenorDays(86_400n, 365n * 86_400n)).toEqual({ min: 1, max: 364 });
  });
  it("rounds a partial-day minimum up and never returns less than 1", () => {
    expect(tenorDays(90_000n, 30n * 86_400n)).toEqual({ min: 2, max: 29 });
    expect(tenorDays(60n, 10n * 86_400n).min).toBe(1);
  });
});

describe("dueDateFromDays", () => {
  it("adds whole days plus one hour of drift to chain time", () => {
    expect(dueDateFromDays(1_000n, 7)).toBe(1_000n + 7n * 86_400n + 3_600n);
  });
  it("stays inside the contract tenor window for the UI bounds", () => {
    const now = 1_700_000_000n;
    const { min, max } = tenorDays(86_400n, 365n * 86_400n);
    expect(dueDateFromDays(now, min) >= now + 86_400n).toBe(true);
    expect(dueDateFromDays(now, max) <= now + 365n * 86_400n).toBe(true);
  });
});

describe("discountText", () => {
  it("shows discount below a reference price", () => {
    expect(discountText(960_000n, 1_000_000n, "face")).toBe("4.00% below face");
    expect(discountText(960_000n, 979_700n, "fair value")).toBe("2.01% below fair value");
  });
  it("shows a premium above the reference", () => {
    expect(discountText(1_010_000n, 1_000_000n, "face")).toBe("1.00% above face");
  });
  it("handles a missing reference", () => {
    expect(discountText(960_000n, undefined, "fair value")).toBe("fair value: n/a");
  });
});
