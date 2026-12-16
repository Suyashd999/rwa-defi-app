import { describe, expect, it } from "vitest";

import { orderAccounts, sameAccountSet, sortAccountsStable } from "./account-order";

const A = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
const B = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const C = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";

describe("orderAccounts", () => {
  it("moves the preferred account first and keeps the rest in order", () => {
    expect(orderAccounts([A, B, C], { address: C, anchor: A })).toEqual([C, A, B]);
    expect(orderAccounts([A, B, C], { address: B, anchor: A })).toEqual([B, A, C]);
  });

  it("ignores a preference that is not in the permitted list", () => {
    const accounts = [A, B];
    expect(orderAccounts(accounts, { address: C, anchor: A })).toBe(accounts);
  });

  it("returns an empty list unchanged", () => {
    const accounts: string[] = [];
    expect(orderAccounts(accounts, { address: A, anchor: A })).toBe(accounts);
  });

  it("is a no-op for a single account and when there is no preference", () => {
    const single = [A];
    expect(orderAccounts(single, { address: A, anchor: A })).toBe(single);
    const two = [A, B];
    expect(orderAccounts(two, null)).toBe(two);
    expect(orderAccounts(two, undefined)).toBe(two);
  });

  it("matches addresses case-insensitively", () => {
    expect(orderAccounts([A, B], { address: B.toLowerCase(), anchor: A.toUpperCase().replace("0X", "0x") })).toEqual([B, A]);
  });

  it("is a no-op when the preferred account is already first", () => {
    const accounts = [B, A];
    expect(orderAccounts(accounts, { address: B, anchor: B })).toBe(accounts);
  });

  it("drops the preference when the wallet's own first account moved off the anchor", () => {
    const accounts = [C, A, B]; // user switched to C inside the wallet
    expect(orderAccounts(accounts, { address: B, anchor: A })).toBe(accounts);
  });

  it("reorders objects through addressOf (capabilities shape)", () => {
    const items = [{ address: A }, { address: B }];
    expect(orderAccounts(items, { address: B, anchor: A }, (x) => x.address)).toEqual([{ address: B }, { address: A }]);
  });
});

describe("sortAccountsStable", () => {
  it("orders by lowercase hex without a rank", () => {
    expect(sortAccountsStable([A, B, C])).toEqual([C, B, A]);
  });

  it("puts ranked addresses first, by rank", () => {
    const rank = (a: string) => ({ [A.toLowerCase()]: 0, [B.toLowerCase()]: 1 })[a.toLowerCase()];
    expect(sortAccountsStable([C, B, A], rank)).toEqual([A, B, C]);
  });

  it("does not mutate its input", () => {
    const input = [B, A];
    sortAccountsStable(input);
    expect(input).toEqual([B, A]);
  });
});

describe("sameAccountSet", () => {
  it("ignores order and case, but not membership", () => {
    expect(sameAccountSet([A, B], [B.toLowerCase(), A])).toBe(true);
    expect(sameAccountSet([A, B], [A, C])).toBe(false);
    expect(sameAccountSet([A], [A, B])).toBe(false);
  });
});
