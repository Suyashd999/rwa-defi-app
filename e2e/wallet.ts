import type { BrowserContext } from "@playwright/test";

/**
 * Injects an EIP-1193 wallet into every page of a browser context. JSON-RPC is forwarded to the local anvil node,
 * which signs for its unlocked default accounts, so no private key ever touches the browser.
 * The provider is exposed as `window.ethereum` and announced via EIP-6963 (RainbowKit's "Browser Wallet").
 *
 * The in-page script is plain JS in a string so it is immune to TS-transpiler helper injection.
 */
export async function injectWallet(context: BrowserContext, account: string, rpcUrl: string): Promise<void> {
  const script = `(() => {
  const ACCOUNT = ${JSON.stringify(account)};
  const RPC = ${JSON.stringify(rpcUrl)};
  const CHAIN_ID = "0x7a69"; // 31337
  const listeners = new Map();
  let nextId = 1;

  async function forward(method, params) {
    const res = await fetch(RPC, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }),
    });
    const json = await res.json();
    if (json.error) {
      const err = new Error(json.error.message);
      err.code = json.error.code;
      err.data = json.error.data;
      throw err;
    }
    return json.result;
  }

  const provider = {
    isMetaMask: false,
    isE2EWallet: true,
    async request({ method, params }) {
      const p = params || [];
      switch (method) {
        case "eth_requestAccounts":
        case "eth_accounts":
          return [ACCOUNT];
        case "eth_chainId":
          return CHAIN_ID;
        case "net_version":
          return "31337";
        case "wallet_switchEthereumChain":
        case "wallet_addEthereumChain":
        case "wallet_revokePermissions":
          return null;
        case "wallet_requestPermissions":
        case "wallet_getPermissions":
          return [{ parentCapability: "eth_accounts" }];
        case "eth_sendTransaction": {
          // anvil signs for its unlocked default accounts
          const tx = Object.assign({}, p[0], { from: ACCOUNT });
          return forward(method, [tx]);
        }
        default:
          return forward(method, p);
      }
    },
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(fn);
      return provider;
    },
    removeListener(event, fn) {
      if (listeners.has(event)) listeners.get(event).delete(fn);
      return provider;
    },
  };
  provider.off = provider.removeListener;

  Object.defineProperty(window, "ethereum", { value: provider, configurable: true, writable: true });

  const info = {
    uuid: "7a7a7a7a-0000-4000-8000-e2e0e2e0e2e0",
    name: "E2E Anvil Wallet",
    icon: "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIzMiIgaGVpZ2h0PSIzMiI+PHJlY3Qgd2lkdGg9IjMyIiBoZWlnaHQ9IjMyIiByeD0iNiIgZmlsbD0iIzEwYjk4MSIvPjwvc3ZnPg==",
    rdns: "dev.e2e.anvil",
  };
  const announce = () =>
    window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info, provider }) }));
  window.addEventListener("eip6963:requestProvider", announce);
  announce();
})();`;
  await context.addInitScript(script);
}
