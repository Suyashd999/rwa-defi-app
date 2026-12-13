"use client";

import { useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { erc20Abi } from "viem";
import type { Abi, Address, ContractFunctionArgs, ContractFunctionName, Hex, TransactionReceipt } from "viem";
import { useAccount, useConfig, usePublicClient, useWriteContract } from "wagmi";
import { readContract, waitForTransactionReceipt } from "wagmi/actions";

import { useDeployment } from "@/hooks/use-deployment";
import { decodeTxError } from "@/lib/errors";
import { explorerTxUrl } from "@/lib/explorer";
import { shortHash } from "@/lib/format";

type WriteMutability = "nonpayable" | "payable";

/** A typed contract write. `abi` + `functionName` + `args` are checked against each other by viem. */
export type TxRequest<
  TAbi extends Abi = Abi,
  TFn extends ContractFunctionName<TAbi, WriteMutability> = ContractFunctionName<TAbi, WriteMutability>,
> = {
  /** Toast title, e.g. "Supply USDC" */
  label: string;
  address: Address;
  abi: TAbi;
  functionName: TFn;
  args?: ContractFunctionArgs<TAbi, WriteMutability, TFn>;
  value?: bigint;
};

export type TxResult = { hash: Hex; receipt: TransactionReceipt };

export type UseTx = {
  /**
   * Sends a write, shows pending -> success (explorer link) / error (decoded revert reason) toasts,
   * waits for the receipt and invalidates all queries. Resolves to null on rejection/revert (never throws).
   */
  send: <TAbi extends Abi, TFn extends ContractFunctionName<TAbi, WriteMutability>>(
    req: TxRequest<TAbi, TFn>,
  ) => Promise<TxResult | null>;
  /** true while any tx sent through this hook instance is in flight */
  isPending: boolean;
};

export function useTx(): UseTx {
  const config = useConfig();
  const queryClient = useQueryClient();
  const { writeContractAsync } = useWriteContract();
  const { address: account, chainId: walletChainId } = useAccount();
  const { chainId: deploymentChainId } = useDeployment();
  const [inFlight, setInFlight] = useState(0);
  const chainId = walletChainId ?? deploymentChainId;
  const publicClient = usePublicClient({ chainId });

  const send = useCallback<UseTx["send"]>(
    async (req) => {
      const toastId = toast.loading(`${req.label}…`, { description: "Confirm in your wallet" });
      setInFlight((n) => n + 1);
      try {
        // Estimate first: a reverting call is surfaced (decoded) without ever prompting the wallet,
        // and the estimate gets headroom (2x on local anvil, 1.3x elsewhere) so state drift can't OOG it.
        let gas: bigint | undefined;
        if (publicClient) {
          const estimate = await publicClient.estimateContractGas({
            address: req.address,
            abi: req.abi,
            functionName: req.functionName,
            args: req.args,
            value: req.value,
            account,
          } as never);
          gas = chainId === 31337 ? estimate * 2n : (estimate * 13n) / 10n;
        }

        const hash = await writeContractAsync({
          address: req.address,
          abi: req.abi,
          functionName: req.functionName,
          args: req.args,
          value: req.value,
          chainId,
          gas,
        } as never);

        const url = explorerTxUrl(chainId, hash);
        toast.loading(`${req.label}: pending`, {
          id: toastId,
          description: url ? `Tx ${shortHash(hash)}` : `Tx hash ${hash}`,
          action: url ? { label: "View", onClick: () => window.open(url, "_blank", "noopener,noreferrer") } : undefined,
        });

        const receipt = await waitForTransactionReceipt(config, { hash, chainId });
        if (receipt.status !== "success") throw new Error("Transaction reverted on-chain");

        toast.success(`${req.label}: confirmed`, {
          id: toastId,
          description: url ? `Tx ${shortHash(hash)}` : `Tx hash ${hash}`,
          action: url ? { label: "View on Basescan", onClick: () => window.open(url, "_blank", "noopener,noreferrer") } : undefined,
          duration: 8_000,
        });
        await queryClient.invalidateQueries();
        return { hash, receipt };
      } catch (err) {
        toast.error(`${req.label} failed`, { id: toastId, description: decodeTxError(err), duration: 10_000 });
        return null;
      } finally {
        setInFlight((n) => n - 1);
      }
    },
    [account, chainId, config, publicClient, queryClient, writeContractAsync],
  );

  return { send, isPending: inFlight > 0 };
}

export type Approval = {
  /** ERC20 to approve (USDC or an asset token) */
  token: Address;
  spender: Address;
  /** amount the following tx will pull; approval is only sent if current allowance < amount */
  amount: bigint;
  /** toast name, e.g. "USDC" -> "Approve USDC" */
  symbol: string;
};

export type UseApproveAndSend = {
  /**
   * Ensures every approval is sufficient (sending `approve(spender, amount)` for each that is not),
   * then sends `tx`. Labels show progress "(1/2)". Resolves to the final tx result, or null if any step failed.
   */
  approveAndSend: <TAbi extends Abi, TFn extends ContractFunctionName<TAbi, WriteMutability>>(args: {
    approvals: Approval | Approval[];
    tx: TxRequest<TAbi, TFn>;
  }) => Promise<TxResult | null>;
  isPending: boolean;
};

export function useApproveAndSend(): UseApproveAndSend {
  const config = useConfig();
  const { address, chainId: walletChainId } = useAccount();
  const { chainId: deploymentChainId } = useDeployment();
  const chainId = walletChainId ?? deploymentChainId;
  const { send, isPending } = useTx();

  const approveAndSend = useCallback<UseApproveAndSend["approveAndSend"]>(
    async ({ approvals, tx }) => {
      if (!address) {
        toast.error(`${tx.label} failed`, { description: "Connect a wallet first" });
        return null;
      }
      const list = Array.isArray(approvals) ? approvals : [approvals];
      const needed: Approval[] = [];
      try {
        for (const a of list) {
          const allowance = await readContract(config, {
            address: a.token, abi: erc20Abi, functionName: "allowance", args: [address, a.spender], chainId,
          });
          if (allowance < a.amount) needed.push(a);
        }
      } catch (err) {
        toast.error(`${tx.label} failed`, { description: decodeTxError(err) });
        return null;
      }

      const total = needed.length + 1;
      for (const [i, a] of needed.entries()) {
        const ok = await send({
          label: `Approve ${a.symbol} (${i + 1}/${total})`,
          address: a.token,
          abi: erc20Abi,
          functionName: "approve",
          args: [a.spender, a.amount],
        });
        if (!ok) return null;
      }
      return send(total > 1 ? { ...tx, label: `${tx.label} (${total}/${total})` } : tx);
    },
    [address, chainId, config, send],
  );

  return { approveAndSend, isPending };
}
