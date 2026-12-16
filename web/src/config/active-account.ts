import { getAddress, type Address } from "viem";
import type { Config, Connector } from "wagmi";

import { orderAccounts, sameAccountSet, type AccountPreference } from "@/lib/account-order";

/**
 * Active-account override for injected wallets (MetaMask and friends), installed once on the wagmi config.
 *
 * wagmi treats `connection.accounts[0]` as the active account (`useAccount().address`, and the `from` of every
 * transaction). The wallet already permits several accounts to this site, so "switching" is just returning those same
 * permitted accounts with the user's pick first. No keys, no local signer: every transaction still goes through the
 * wallet, which is asked to sign from one of its own permitted accounts.
 *
 * Wrapped per connector (in place, so it also covers the EIP-6963 connectors wagmi discovers by itself):
 *   getAccounts()  -> permitted accounts, preferred first
 *   connect()      -> same ordering on the returned accounts; a fresh (non-reconnect) connect clears the preference
 *   disconnect()   -> clears the preference
 * plus a provider `accountsChanged` / `disconnect` listener that clears the preference, so the wallet's own selection
 * (its account comes first in `eth_accounts`) always wins when the user switches inside the wallet.
 */

const STORAGE_KEY = "rwa.preferredAccount";
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

type Eip1193Like = {
  request(args: { method: string; params?: unknown }): Promise<unknown>;
  on?(event: string, listener: (...args: never[]) => void): unknown;
  removeListener?(event: string, listener: (...args: never[]) => void): unknown;
};

/** Thrown for states the UI can explain; never carries addresses. */
export class AccountSwitchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AccountSwitchError";
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Preference (localStorage, with an in-memory copy so a blocked storage still works for the current page)
// ---------------------------------------------------------------------------------------------------------------------

let preference: AccountPreference | null | undefined; // undefined = not loaded yet

function loadPreference(): AccountPreference | null {
  if (preference !== undefined) return preference;
  if (typeof window === "undefined") return null; // server render: nothing stored, do not cache
  preference = null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (
        typeof parsed === "object" &&
        parsed !== null &&
        typeof (parsed as AccountPreference).address === "string" &&
        typeof (parsed as AccountPreference).anchor === "string" &&
        ADDRESS.test((parsed as AccountPreference).address) &&
        ADDRESS.test((parsed as AccountPreference).anchor)
      ) {
        preference = { address: (parsed as AccountPreference).address, anchor: (parsed as AccountPreference).anchor };
      }
    }
  } catch (error) {
    console.warn("Preferred account could not be read from storage; following the wallet.", errorName(error));
  }
  return preference;
}

function savePreference(next: AccountPreference | null): void {
  preference = next;
  if (typeof window === "undefined") return;
  try {
    if (next) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch (error) {
    console.warn("Preferred account could not be saved to storage; it lasts for this page only.", errorName(error));
  }
}

const clearPreference = () => {
  if (loadPreference() !== null) savePreference(null);
};

const errorName = (error: unknown): string => (error instanceof Error ? error.name : "UnknownError");

// ---------------------------------------------------------------------------------------------------------------------
// Permitted-accounts store (per connector uid), consumed with useSyncExternalStore by the switcher
// ---------------------------------------------------------------------------------------------------------------------

const EMPTY: readonly Address[] = Object.freeze([]) as readonly Address[];
const permitted = new Map<string, readonly Address[]>();
const listeners = new Set<() => void>();

function setPermitted(uid: string, accounts: readonly Address[]): void {
  const previous = permitted.get(uid) ?? EMPTY;
  if (sameAccountSet(previous, accounts)) return; // keep the snapshot reference stable
  permitted.set(uid, accounts.length ? accounts : EMPTY);
  listeners.forEach((listener) => listener());
}

export function subscribePermittedAccounts(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Accounts the wallet has permitted for this site, as last read from it (wallet order, not display order). */
export function getPermittedAccounts(connectorUid: string | undefined): readonly Address[] {
  return connectorUid ? (permitted.get(connectorUid) ?? EMPTY) : EMPTY;
}

// ---------------------------------------------------------------------------------------------------------------------
// Connector wrapping
// ---------------------------------------------------------------------------------------------------------------------

type Mutable = {
  getAccounts: () => Promise<readonly Address[]>;
  connect: (parameters?: { isReconnecting?: boolean }) => Promise<{ accounts: readonly unknown[]; chainId: number }>;
  disconnect: () => Promise<void>;
};

const rawAccountReaders = new Map<string, () => Promise<readonly Address[]>>();
const patched = new WeakSet<object>();
const listening = new Map<string, { provider: Eip1193Like; accountsChanged: () => void; disconnect: () => void }>();

const toAddress = (item: unknown): string => (typeof item === "string" ? item : String((item as { address: string }).address));

function detachProviderListeners(uid: string): void {
  const entry = listening.get(uid);
  if (!entry) return;
  entry.provider.removeListener?.("accountsChanged", entry.accountsChanged);
  entry.provider.removeListener?.("disconnect", entry.disconnect);
  listening.delete(uid);
}

async function attachProviderListeners(connector: Connector, readRaw: () => Promise<readonly Address[]>): Promise<void> {
  if (listening.has(connector.uid)) return;
  const provider = (await connector.getProvider()) as Eip1193Like | undefined;
  if (!provider?.on || listening.has(connector.uid)) return;

  // The wallet changed its own selection/permissions: its order (selected account first) wins from now on.
  const accountsChanged = () => {
    clearPreference();
    readRaw().then(
      (accounts) => setPermitted(connector.uid, accounts),
      (error: unknown) => console.warn("Could not refresh permitted accounts after a wallet change.", errorName(error)),
    );
  };
  const disconnect = () => {
    clearPreference();
    setPermitted(connector.uid, EMPTY);
  };
  provider.on("accountsChanged", accountsChanged);
  provider.on("disconnect", disconnect);
  listening.set(connector.uid, { provider, accountsChanged, disconnect });
}

function patchConnector(connector: Connector): void {
  const target = connector as unknown as Mutable;
  if (patched.has(connector) || typeof target.getAccounts !== "function" || typeof target.connect !== "function") return;
  patched.add(connector);

  const baseGetAccounts = target.getAccounts.bind(connector);
  const baseConnect = target.connect.bind(connector);
  const baseDisconnect = target.disconnect.bind(connector);
  rawAccountReaders.set(connector.uid, baseGetAccounts);

  target.getAccounts = async () => {
    const raw = await baseGetAccounts();
    setPermitted(connector.uid, raw);
    return orderAccounts(raw, loadPreference());
  };

  target.connect = async (parameters) => {
    // A fresh connect just ran the wallet's own account picker: start from the wallet's selection.
    if (!parameters?.isReconnecting) clearPreference();
    const result = await baseConnect(parameters);
    const accounts = result.accounts;
    setPermitted(connector.uid, accounts.map((item) => getAddress(toAddress(item))));
    void attachProviderListeners(connector, baseGetAccounts).catch((error: unknown) =>
      console.warn("Could not watch wallet account changes.", errorName(error)),
    );
    const ordered = orderAccounts(accounts, loadPreference(), toAddress);
    return ordered === accounts ? result : { ...result, accounts: ordered };
  };

  target.disconnect = async () => {
    try {
      await baseDisconnect();
    } finally {
      clearPreference();
      detachProviderListeners(connector.uid);
      setPermitted(connector.uid, EMPTY);
    }
  };
}

let installedConfig: Config | undefined;

/** Wraps every connector on `config`, including ones wagmi adds later (EIP-6963 discovery). Call once at module load. */
export function installActiveAccountOverride(config: Config): void {
  installedConfig = config;
  const patchAll = () => config.connectors.forEach(patchConnector);
  patchAll();
  config._internal.connectors.subscribe(patchAll);
}

// ---------------------------------------------------------------------------------------------------------------------
// Public actions (used by the header switcher)
// ---------------------------------------------------------------------------------------------------------------------

function currentConnector(): { connector: Connector; readRaw: () => Promise<readonly Address[]> } {
  const config = installedConfig;
  if (!config) throw new AccountSwitchError("Account switching is not available yet.");
  const uid = config.state.current;
  const connector = uid ? config.connectors.find((c) => c.uid === uid) : undefined;
  const readRaw = connector ? rawAccountReaders.get(connector.uid) : undefined;
  if (!connector || !readRaw) throw new AccountSwitchError("Connect a wallet first.");
  return { connector, readRaw };
}

/** Re-reads the permitted accounts from the wallet (no prompt). Safe to call whenever the menu opens. */
export async function refreshPermittedAccounts(): Promise<void> {
  const { connector, readRaw } = currentConnector();
  setPermitted(connector.uid, await readRaw());
}

/**
 * Makes `address` the active account without opening the wallet. Only an account the wallet has permitted can be
 * chosen. Emits the connector's `change` event, which wagmi turns into a new `useAccount().address`.
 */
export async function selectAccount(address: string): Promise<void> {
  const { connector, readRaw } = currentConnector();
  const raw = await readRaw();
  setPermitted(connector.uid, raw);
  const chosen = raw.find((account) => account.toLowerCase() === address.toLowerCase());
  if (!chosen) throw new AccountSwitchError("That account is not permitted in your wallet. Use Add accounts.");
  const first = raw[0];
  if (first && first.toLowerCase() === chosen.toLowerCase()) savePreference(null); // the wallet's own pick: follow it
  else savePreference({ address: chosen, anchor: first ?? chosen });
  connector.emitter.emit("change", { accounts: orderAccounts(raw, loadPreference()) });
}

/**
 * Opens the wallet's account permission prompt once so the user can grant more accounts to this site, then refreshes
 * the list and the active connection. Rejects with the wallet's error (code 4001 when the user cancels).
 */
export async function requestMoreAccounts(): Promise<void> {
  const { connector, readRaw } = currentConnector();
  const provider = (await connector.getProvider()) as Eip1193Like | undefined;
  if (!provider) throw new AccountSwitchError("Wallet provider not found.");
  await provider.request({ method: "wallet_requestPermissions", params: [{ eth_accounts: {} }] });
  const raw = await readRaw();
  setPermitted(connector.uid, raw);
  connector.emitter.emit("change", { accounts: orderAccounts(raw, loadPreference()) });
}
