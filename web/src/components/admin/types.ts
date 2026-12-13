import type { AssetInfo } from "@/hooks/use-assets";
import type { UseRoles } from "@/hooks/use-roles";

import type { AdminChain } from "./use-admin-chain";

/** Props shared by every per-asset admin card. */
export type AssetCardProps = {
  asset: AssetInfo;
  roles: UseRoles;
  chain: AdminChain;
};
