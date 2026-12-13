# Deployments

`<chainId>.json` files here are copies of the repo-root `deployments/<chainId>.json`
written by the Foundry deploy script (copy them after each deploy).

- Files committed as `{}` are placeholders meaning "not deployed": `getDeployment()` returns `undefined`.
- Expected fields: `chainId`, `deployBlock`, `MockUSDC`, `ComplianceRegistry`, `RiskEngine`,
  `RWAFactory`, `INV_ACME`, `GOLD_1G`, `DefiLendingVault`, `RWAMarketplace`.
- To support a new chain, add a JSON file and register it in `src/config/contracts.ts`.
