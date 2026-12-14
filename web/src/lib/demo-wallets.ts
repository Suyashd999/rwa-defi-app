import type { Address } from "viem";

/**
 * Local demo personas (anvil default mnemonic, accounts 0-5; public test addresses, no keys here).
 * Only meaningful on chain 31337; every lookup is gated on that chain id. Company names are fictitious.
 */
export const DEMO_WALLETS: { index: number; address: Address; persona: string }[] = [
  { index: 0, address: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266", persona: "Platform admin" },
  { index: 1, address: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8", persona: "Wallet A (investor / borrower)" },
  { index: 2, address: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC", persona: "Wallet B (lender / liquidator)" },
  { index: 3, address: "0x90F79bf6EB2c4f870365E785982E1f101E93b906", persona: "Harbor Metalworks Ltd (issuer)" },
  { index: 4, address: "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65", persona: "Summit Construction Co (debtor)" },
  { index: 5, address: "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc", persona: "Platform validation desk (admin team)" },
];

const BY_ADDRESS = new Map(DEMO_WALLETS.map((w) => [w.address.toLowerCase(), w.persona]));

/** Persona label for a demo wallet on the local chain; undefined elsewhere or for unknown addresses. */
export function personaOf(address: string | undefined | null, chainId: number): string | undefined {
  if (!address || chainId !== 31337) return undefined;
  return BY_ADDRESS.get(address.toLowerCase());
}
