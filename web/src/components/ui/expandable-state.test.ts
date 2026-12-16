import { describe, expect, it } from "vitest";

import { setExpanded } from "./expandable-state";

describe("setExpanded", () => {
  it("opens several rows when multiple is allowed", () => {
    expect(setExpanded(["a"], "b", true, true)).toEqual(["a", "b"]);
  });

  it("keeps only one row open in single mode", () => {
    expect(setExpanded(["a"], "b", true, false)).toEqual(["b"]);
  });

  it("closes a row and leaves the others", () => {
    expect(setExpanded(["a", "b"], "a", false, true)).toEqual(["b"]);
  });

  it("returns the same reference when nothing changes", () => {
    const open = ["a"];
    expect(setExpanded(open, "a", true, true)).toBe(open);
    expect(setExpanded(open, "a", true, false)).toBe(open);
    expect(setExpanded(open, "z", false, true)).toBe(open);
  });
});
