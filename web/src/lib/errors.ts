import { BaseError, ContractFunctionRevertedError, UserRejectedRequestError } from "viem";

/** Human-readable reason for a failed write/simulation. Never includes secrets or raw RPC bodies. */
export function decodeTxError(err: unknown): string {
  if (err instanceof BaseError) {
    if (err.walk((e) => e instanceof UserRejectedRequestError)) return "Transaction rejected in wallet";
    const reverted = err.walk((e) => e instanceof ContractFunctionRevertedError);
    if (reverted instanceof ContractFunctionRevertedError) {
      if (reverted.reason) return reverted.reason;
      const name = reverted.data?.errorName;
      if (name) {
        const args = reverted.data?.args;
        return args && args.length ? `${name}(${args.map(String).join(", ")})` : name;
      }
      if (reverted.shortMessage) return reverted.shortMessage;
    }
    return err.shortMessage || "Transaction failed";
  }
  if (err instanceof Error) return err.message.split("\n")[0] ?? "Transaction failed";
  return "Transaction failed";
}
