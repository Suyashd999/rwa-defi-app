import { connectorsForWallets } from "@rainbow-me/rainbowkit";
import {
  injectedWallet,
  metaMaskWallet,
  walletConnectWallet,
} from "@rainbow-me/rainbowkit/wallets";
import { createConfig, http } from "wagmi";
import { baseSepolia, foundry } from "wagmi/chains";

import { installActiveAccountOverride } from "@/config/active-account";

/** Optional: WalletConnect Cloud project id. App works without it (injected wallets only). */
const projectId = process.env.NEXT_PUBLIC_WC_PROJECT_ID?.trim() || undefined;

const baseSepoliaRpc =
  process.env.NEXT_PUBLIC_BASE_SEPOLIA_RPC?.trim() || "https://sepolia.base.org";

export const ANVIL_RPC = "http://127.0.0.1:8545";

// foundry = anvil, chainId 31337, default RPC http://127.0.0.1:8545
export const chains = [foundry, baseSepolia] as const;

const connectors = connectorsForWallets(
  [
    {
      groupName: "Wallets",
      // metaMask / walletConnect need a WalletConnect project id; only add them when provided.
      wallets: projectId
        ? [injectedWallet, metaMaskWallet, walletConnectWallet]
        : [injectedWallet],
    },
  ],
  {
    appName: "RWA Vault",
    // RainbowKit requires a string; a placeholder is safe because WC wallets are omitted without a real id.
    projectId: projectId ?? "no-walletconnect",
  },
);

export const wagmiConfig = createConfig({
  chains,
  connectors,
  transports: {
    [foundry.id]: http(ANVIL_RPC),
    [baseSepolia.id]: http(baseSepoliaRpc),
  },
  ssr: true,
});

// Lets the header switcher pick among the wallet's permitted accounts without opening the wallet (see active-account.ts).
installActiveAccountOverride(wagmiConfig);
