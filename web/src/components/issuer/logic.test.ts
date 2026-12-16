import { describe, expect, it } from "vitest";

import {
  discountText,
  dueDateFromDays,
  dueDateFromDuration,
  dueInError,
  showDueUnitSelect,
  tenorBoundsForUnit,
  tenorBoundText,
  tenorDays,
} from "./logic";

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

describe("due-in units (default minTenor = 1 day)", () => {
  const MIN = 86_400n;
  const MAX = 365n * 86_400n;
  it("hides the unit select", () => {
    expect(showDueUnitSelect(MIN)).toBe(false);
    expect(showDueUnitSelect(0n)).toBe(false);
  });
  it("days bounds and due date are identical to the legacy helpers", () => {
    expect(tenorBoundsForUnit("days", MIN, MAX)).toEqual(tenorDays(MIN, MAX));
    expect(dueDateFromDuration(1_000n, 7, "days")).toBe(dueDateFromDays(1_000n, 7));
  });
  it("keeps the original validation wording", () => {
    expect(dueInError("7", "days", MIN, MAX)).toBeUndefined();
    expect(dueInError("0", "days", MIN, MAX)).toBe("Between 1 and 364 days (tenor limits).");
    expect(dueInError("365", "days", MIN, MAX)).toBe("Between 1 and 364 days (tenor limits).");
    expect(dueInError("1.5", "days", MIN, MAX)).toBe("Enter a whole number of days.");
    expect(dueInError("", "days", MIN, MAX)).toBe("Enter a whole number of days.");
    expect(dueInError("0", "days", MIN, 0n)).toBeUndefined();
  });
});

describe("due-in units (testnet minTenor = 600s)", () => {
  const MIN = 600n;
  const MAX = 365n * 86_400n;
  it("shows the unit select", () => expect(showDueUnitSelect(MIN)).toBe(true));
  it("converts units to seconds with the right drift", () => {
    expect(dueDateFromDuration(1_000n, 15, "minutes")).toBe(1_000n + 900n + 30n);
    expect(dueDateFromDuration(1_000n, 2, "hours")).toBe(1_000n + 7_200n + 30n);
    expect(dueDateFromDuration(1_000n, 2, "days")).toBe(1_000n + 172_800n + 3_600n);
  });
  it("derives bounds per unit", () => {
    expect(tenorBoundsForUnit("minutes", MIN, MAX)).toEqual({ min: 10, max: 525_599 });
    expect(tenorBoundsForUnit("hours", MIN, MAX)).toEqual({ min: 1, max: 8_759 });
    expect(tenorBoundsForUnit("days", MIN, MAX)).toEqual({ min: 1, max: 364 });
  });
  it("validates minutes against 600s", () => {
    expect(dueInError("15", "minutes", MIN, MAX)).toBeUndefined();
    expect(dueInError("10", "minutes", MIN, MAX)).toBeUndefined();
    expect(dueInError("9", "minutes", MIN, MAX)).toBe("Between 10 minutes and 365 days (tenor limits).");
    expect(dueInError("0", "minutes", MIN, MAX)).toBe("Between 10 minutes and 365 days (tenor limits).");
    expect(dueInError("1.5", "minutes", MIN, MAX)).toBe("Enter a whole number of minutes.");
  });
  it("the accepted bounds always satisfy the contract window", () => {
    const now = 1_700_000_000n;
    const b = tenorBoundsForUnit("minutes", MIN, MAX);
    expect(dueDateFromDuration(now, b.min, "minutes") >= now + MIN).toBe(true);
    expect(dueDateFromDuration(now, b.max, "minutes") <= now + MAX).toBe(true);
  });
});

describe("due-in units (demo minTenor = 60s)", () => {
  const MIN = 60n;
  const MAX = 365n * 86_400n;
  it("shows the unit select and accepts whole minutes from 1", () => {
    expect(showDueUnitSelect(MIN)).toBe(true);
    expect(tenorBoundsForUnit("minutes", MIN, MAX).min).toBe(1);
    expect(dueInError("2", "minutes", MIN, MAX)).toBeUndefined();
    expect(dueInError("1", "minutes", MIN, MAX)).toBeUndefined();
  });
  it("rejects 0 minutes with the live bounds", () => {
    expect(dueInError("0", "minutes", MIN, MAX)).toBe("Between 1 minute and 365 days (tenor limits).");
  });
  it("2 minutes lands inside the contract window", () => {
    const now = 1_700_000_000n;
    const due = dueDateFromDuration(now, 2, "minutes");
    expect(due).toBe(now + 120n + 30n);
    expect(due >= now + MIN && due <= now + MAX).toBe(true);
  });
});

describe("tenorBoundText", () => {
  it("picks the largest evenly dividing unit", () => {
    expect(tenorBoundText(60n)).toBe("1 minute");
    expect(tenorBoundText(600n)).toBe("10 minutes");
    expect(tenorBoundText(3_600n)).toBe("1 hour");
    expect(tenorBoundText(365n * 86_400n)).toBe("365 days");
    expect(tenorBoundText(90_000n)).toBe("25 hours");
    expect(tenorBoundText(90_001n)).toBe("1d 1h");
  });
});
