/**
 * Pure helpers for the header account switcher. wagmi treats `accounts[0]` of a connection as the active account,
 * so "switching" means returning the wallet's permitted accounts with the chosen one first.
 */

/** `address` is the account the user picked in this app; `anchor` is the wallet's own first account at that moment. */
export type AccountPreference = { address: string; anchor: string };

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * Reorders `accounts` so the preferred one is first. Returns the SAME array when nothing changes (0 or 1 account, no
 * preference, preference not in the list, preference already first).
 *
 * The preference is honoured only while `accounts[0]` still equals `preference.anchor`: `accounts` is the wallet's raw
 * order, where the wallet's own selected account comes first. If that changed (the user switched inside the wallet,
 * even while this page was closed) the wallet wins and the preference is ignored.
 */
export function orderAccounts<T>(
  accounts: readonly T[],
  preference: AccountPreference | null | undefined,
  addressOf: (item: T) => string = (item) => String(item),
): readonly T[] {
  if (!preference || accounts.length < 2) return accounts;
  if (!same(addressOf(accounts[0]!), preference.anchor)) return accounts;
  const index = accounts.findIndex((item) => same(addressOf(item), preference.address));
  if (index <= 0) return accounts;
  return [accounts[index]!, ...accounts.slice(0, index), ...accounts.slice(index + 1)];
}

/**
 * Stable display order for the switcher list, so rows (and their "Account N" fallback names) never jump when the
 * active account changes. Ranked addresses (demo personas) first by rank, then the rest by lowercase hex.
 */
export function sortAccountsStable(
  accounts: readonly string[],
  rankOf: (address: string) => number | undefined = () => undefined,
): string[] {
  return [...accounts].sort((a, b) => {
    const ra = rankOf(a);
    const rb = rankOf(b);
    if (ra !== undefined && rb !== undefined && ra !== rb) return ra - rb;
    if (ra !== undefined && rb === undefined) return -1;
    if (ra === undefined && rb !== undefined) return 1;
    const la = a.toLowerCase();
    const lb = b.toLowerCase();
    return la < lb ? -1 : la > lb ? 1 : 0;
  });
}

/** Order-insensitive, case-insensitive equality of two address lists. */
export function sameAccountSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const lower = new Set(a.map((x) => x.toLowerCase()));
  return b.every((x) => lower.has(x.toLowerCase()));
}
