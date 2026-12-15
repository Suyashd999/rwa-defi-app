import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { formatUsdc } from "./format";

const SRC = join(__dirname, "..");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return sourceFiles(p);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [p] : [];
  });
}

describe("currency formatting", () => {
  it("formatUsdc emits exactly one dollar sign", () => {
    expect(formatUsdc(10_000_000_000n)).toBe("$10,000.00");
    expect(formatUsdc(-1_500_000n)).toBe("-$1.50");
    expect(formatUsdc(10_000_000_000n)).not.toContain("$$");
  });

  // formatUsdc() already prepends "$"; a literal "$" in front of it renders "$$10,000.00".
  it("no source prepends a literal $ to formatUsdc()", () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(SRC)) {
      readFileSync(file, "utf8")
        .split("\n")
        .forEach((line, i) => {
          // template literal "$${formatUsdc(" or JSX text "${formatUsdc(" not inside a template literal
          const tpl = /\$\$\{\s*formatUsdc\(/.test(line);
          const jsx = /(^|[>\s])\$\{\s*formatUsdc\(/.test(line) && !line.includes("`");
          const concat = /["']\$["']\s*\+\s*formatUsdc\(/.test(line);
          if (tpl || jsx || concat) offenders.push(`${file.slice(SRC.length + 1)}:${i + 1}: ${line.trim()}`);
        });
    }
    expect(offenders).toEqual([]);
  });
});
