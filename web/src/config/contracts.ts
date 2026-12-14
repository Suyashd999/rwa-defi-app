import deployment31337 from "./deployments/31337.json";
import deployment84532 from "./deployments/84532.json";

/** Contract addresses for one chain. Mirrors the JSON written by the deploy script. */
export type Deployment = {
  chainId: number;
  deployBlock: number;
  MockUSDC: `0x${string}`;
  ComplianceRegistry: `0x${string}`;
  RiskEngine: `0x${string}`;
  RWAFactory: `0x${string}`;
  INV_ACME: `0x${string}`;
  GOLD_1G: `0x${string}`;
  DefiLendingVault: `0x${string}`;
  RWAMarketplace: `0x${string}`;
  /** Asset onboarding (optional: absent on networks where it is not deployed). */
  AssetOnboarding?: `0x${string}`;
  /** Paged read views over AssetOnboarding (getApplications / getIssuers); deployed with it. */
  AssetOnboardingLens?: `0x${string}`;
};

const ADDRESS_KEYS = [
  "MockUSDC",
  "ComplianceRegistry",
  "RiskEngine",
  "RWAFactory",
  "INV_ACME",
  "GOLD_1G",
  "DefiLendingVault",
  "RWAMarketplace",
] as const satisfies readonly (keyof Deployment)[];

/** Optional keys: validated when present; an invalid value is treated as absent. */
const OPTIONAL_ADDRESS_KEYS = ["AssetOnboarding", "AssetOnboardingLens"] as const satisfies readonly (keyof Deployment)[];

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

/** Runtime-validate untrusted JSON; returns undefined for placeholders / partial files. */
function parseDeployment(raw: unknown): Deployment | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.chainId !== "number" || typeof r.deployBlock !== "number") return undefined;
  for (const key of ADDRESS_KEYS) {
    const v = r[key];
    if (typeof v !== "string" || !ADDRESS_RE.test(v)) return undefined;
  }
  const out = { ...r } as Record<string, unknown>;
  for (const key of OPTIONAL_ADDRESS_KEYS) {
    const v = out[key];
    if (v !== undefined && (typeof v !== "string" || !ADDRESS_RE.test(v))) delete out[key];
  }
  return out as unknown as Deployment;
}

// Static map (build-safe). Each JSON is `{}` until the deploy output is copied in.
const RAW: Record<number, unknown> = {
  31337: deployment31337,
  84532: deployment84532,
};

/** Deployment for a chain, or undefined if not deployed / file is still the `{}` placeholder. */
export function getDeployment(chainId: number): Deployment | undefined {
  return parseDeployment(RAW[chainId]);
}

