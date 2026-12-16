import { describe, expect, it } from "vitest";

import { formatDurationCompact } from "./format";

describe("formatDurationCompact", () => {
  it("formats sub-day and whole-day limits without zero parts", () => {
    expect(formatDurationCompact(60n)).toBe("1m");
    expect(formatDurationCompact(600n)).toBe("10m");
    expect(formatDurationCompact(365n * 86_400n)).toBe("365d");
    expect(formatDurationCompact(90_000n)).toBe("1d 1h");
    expect(formatDurationCompact(3_660n)).toBe("1h 1m");
    expect(formatDurationCompact(45)).toBe("45s");
  });
  it("treats non-positive as 0s", () => {
    expect(formatDurationCompact(0n)).toBe("0s");
    expect(formatDurationCompact(-5)).toBe("0s");
  });
});
