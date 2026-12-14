"use client";

import { useCallback, useMemo } from "react";
import { toast } from "sonner";
import { keccak256, toBytes, zeroHash, type Abi, type Address, type Hex } from "viem";

import { assetOnboardingAbi, complianceRegistryAbi, riskEngineAbi, rWAAssetTokenAbi } from "@/abi";
import { useDeployment } from "@/hooks/use-deployment";
import { useApproveAndSend, useTx, type TxResult } from "@/hooks/use-tx";
import { normalizeRef, type RiskParams, type SubmitInput } from "@/lib/onboarding";

export type RoleTarget =
  | { contract: "AssetOnboarding" | "ComplianceRegistry" | "RiskEngine"; role: "VALIDATOR_ROLE" | "DEFAULT_ADMIN_ROLE" | "KYC_ADMIN" | "RISK_ADMIN" | "PRICE_FEEDER" }
  /** onboarded tokens only */
  | { contract: "Token"; token: Address; symbol: string; role: "OPERATOR_ROLE" | "DEFAULT_ADMIN_ROLE" };

export const ROLE_HASHES: Record<RoleTarget["role"], Hex> = {
  DEFAULT_ADMIN_ROLE: zeroHash,
  VALIDATOR_ROLE: keccak256(toBytes("VALIDATOR_ROLE")),
  KYC_ADMIN: keccak256(toBytes("KYC_ADMIN")),
  RISK_ADMIN: keccak256(toBytes("RISK_ADMIN")),
  PRICE_FEEDER: keccak256(toBytes("PRICE_FEEDER")),
  OPERATOR_ROLE: keccak256(toBytes("OPERATOR_ROLE")),
};

/** "AssetOnboarding.VALIDATOR_ROLE" / "WO-3.OPERATOR_ROLE". */
export function roleTargetLabel(t: RoleTarget): string {
  return `${t.contract === "Token" ? t.symbol : t.contract}.${t.role}`;
}

type Tx = Promise<TxResult | null>;

export type OnboardingActions = {
  applyAsIssuer(companyName: string, profileHash: Hex): Tx;
  submitApplication(input: SubmitInput): Tx;
  resubmit(id: bigint, input: SubmitInput, note: string): Tx;
  withdraw(id: bigint): Tx;
  confirmOrder(id: bigint, termsHash: Hex): Tx;
  disputeOrder(id: bigint, reason: string): Tx;
  /** approve USDC to AssetOnboarding if needed, then pay */
  payOrder(id: bigint, amount: bigint): Tx;
  claimReview(id: bigint): Tx;
  releaseReview(id: bigint): Tx;
  requestChanges(id: bigint, note: string): Tx;
  approve(id: bigint, params: RiskParams, debtorCheck: string): Tx;
  reject(id: bigint, reason: string): Tx;
  tokenize(id: bigint): Tx;
  cancel(id: bigint, reason: string): Tx;
  /** "Expire application" */
  expire(id: bigint): Tx;
  /** "Reconcile settlement" */
  reconcileSettled(id: bigint): Tx;
  /** "Write off" */
  writeOff(id: bigint, reason: string): Tx;
  approveIssuer(issuer: Address): Tx;
  rejectIssuer(issuer: Address, reason: string): Tx;
  suspendIssuer(issuer: Address, reason: string): Tx;
  reinstateIssuer(issuer: Address): Tx;
  setIssuerExposureLimit(issuer: Address, limit: bigint): Tx;
  setDefaultExposureLimit(limit: bigint): Tx;
  setTenorBounds(minTenor: bigint, maxTenor: bigint): Tx;
  setServicer(servicer: Address): Tx;
  /** "Set token admin" */
  setTokenAdmin(tokenAdmin: Address): Tx;
  setPaused(paused: boolean): Tx;
  grantRole(target: RoleTarget, account: Address): Tx;
  revokeRole(target: RoleTarget, account: Address): Tx;
  /* Token servicing on onboarded tokens (spec 6.7 labels). */
  enterGrace(token: Address): Tx;
  cure(token: Address): Tx;
  markDefaulted(token: Address): Tx;
  /** "Redeem <symbol>" (e.g. "Redeem WO-1") */
  redeem(token: Address, symbol: string, amount: bigint): Tx;
  isPending: boolean;
};

const toParams = (i: SubmitInput) => ({
  debtor: i.debtor,
  debtorName: i.debtorName,
  workOrderRef: normalizeRef(i.workOrderRef),
  faceAmount: i.faceAmount,
  dueDate: i.dueDate,
  documentHash: i.documentHash,
});

/**
 * Every onboarding write, built on useTx / useApproveAndSend (gas estimated first with headroom, so a reverting
 * call shows its decoded reason without a wallet prompt; pending / success / error toasts; queries invalidated).
 * Toast labels are exactly those of ONBOARDING-SPEC 6.
 */
export function useOnboardingActions(): OnboardingActions {
  const { deployment, isSupported } = useDeployment();
  const { send, isPending: sendPending } = useTx();
  const { approveAndSend, isPending: approvePending } = useApproveAndSend();
  const onboarding = isSupported ? deployment.AssetOnboarding : undefined;

  const ob = useCallback(
    (label: string, functionName: string, args: readonly unknown[]): Tx => {
      if (!onboarding) {
        toast.error(`${label} failed`, { description: "Asset onboarding is not deployed on this network." });
        return Promise.resolve(null);
      }
      return send({ label, address: onboarding, abi: assetOnboardingAbi as Abi, functionName, args } as never);
    },
    [onboarding, send],
  );

  const tok = useCallback(
    (label: string, token: Address, functionName: string, args: readonly unknown[] = []): Tx =>
      send({ label, address: token, abi: rWAAssetTokenAbi as Abi, functionName, args } as never),
    [send],
  );

  const roleCall = useCallback(
    (fn: "grantRole" | "revokeRole", target: RoleTarget, account: Address): Tx => {
      const label = fn === "grantRole" ? "Grant role" : "Revoke role";
      const role = ROLE_HASHES[target.role];
      if (target.contract === "Token") return tok(label, target.token, fn, [role, account]);
      if (target.contract === "AssetOnboarding") return ob(label, fn, [role, account]);
      const address = target.contract === "ComplianceRegistry" ? deployment.ComplianceRegistry : deployment.RiskEngine;
      const abi = (target.contract === "ComplianceRegistry" ? complianceRegistryAbi : riskEngineAbi) as Abi;
      return send({ label, address, abi, functionName: fn, args: [role, account] } as never);
    },
    [deployment.ComplianceRegistry, deployment.RiskEngine, ob, send, tok],
  );

  return useMemo<OnboardingActions>(
    () => ({
      applyAsIssuer: (companyName, profileHash) => ob("Apply as issuer", "applyAsIssuer", [companyName, profileHash]),
      submitApplication: (input) => ob("Submit work order", "submitApplication", [toParams(input)]),
      resubmit: (id, input, note) => ob("Resubmit application", "resubmit", [id, toParams(input), note]),
      withdraw: (id) => ob("Withdraw application", "withdraw", [id]),
      confirmOrder: (id, termsHash) => ob("Confirm work order", "confirmOrder", [id, termsHash]),
      disputeOrder: (id, reason) => ob("Dispute work order", "disputeOrder", [id, reason]),
      payOrder: (id, amount) => {
        if (!onboarding) return ob("Pay work order", "payOrder", [id]);
        return approveAndSend({
          approvals: { token: deployment.MockUSDC, spender: onboarding, amount, symbol: "USDC" },
          tx: { label: "Pay work order", address: onboarding, abi: assetOnboardingAbi as Abi, functionName: "payOrder", args: [id] } as never,
        });
      },
      claimReview: (id) => ob("Claim review", "claimReview", [id]),
      releaseReview: (id) => ob("Release review", "releaseReview", [id]),
      requestChanges: (id, note) => ob("Request changes", "requestChanges", [id, note]),
      approve: (id, params, debtorCheck) => ob("Approve application", "approve", [id, params, debtorCheck]),
      reject: (id, reason) => ob("Reject application", "reject", [id, reason]),
      tokenize: (id) => ob("Tokenize", "tokenize", [id]),
      cancel: (id, reason) => ob("Cancel application", "cancel", [id, reason]),
      expire: (id) => ob("Expire application", "expire", [id]),
      reconcileSettled: (id) => ob("Reconcile settlement", "reconcileSettled", [id]),
      writeOff: (id, reason) => ob("Write off", "writeOff", [id, reason]),
      approveIssuer: (issuer) => ob("Approve issuer", "approveIssuer", [issuer]),
      rejectIssuer: (issuer, reason) => ob("Reject issuer", "rejectIssuer", [issuer, reason]),
      suspendIssuer: (issuer, reason) => ob("Suspend issuer", "suspendIssuer", [issuer, reason]),
      reinstateIssuer: (issuer) => ob("Reinstate issuer", "reinstateIssuer", [issuer]),
      setIssuerExposureLimit: (issuer, limit) => ob("Set exposure limit", "setIssuerExposureLimit", [issuer, limit]),
      setDefaultExposureLimit: (limit) => ob("Set default exposure limit", "setDefaultExposureLimit", [limit]),
      setTenorBounds: (minTenor, maxTenor) => ob("Set tenor bounds", "setTenorBounds", [minTenor, maxTenor]),
      setServicer: (servicer) => ob("Set servicer", "setServicer", [servicer]),
      setTokenAdmin: (tokenAdmin) => ob("Set token admin", "setTokenAdmin", [tokenAdmin]),
      setPaused: (paused) => (paused ? ob("Pause onboarding", "pause", []) : ob("Unpause onboarding", "unpause", [])),
      grantRole: (target, account) => roleCall("grantRole", target, account),
      revokeRole: (target, account) => roleCall("revokeRole", target, account),
      enterGrace: (token) => tok("Enter grace", token, "enterGrace"),
      cure: (token) => tok("Cure", token, "cure"),
      markDefaulted: (token) => tok("Mark defaulted", token, "markDefaulted"),
      redeem: (token, symbol, amount) => tok(`Redeem ${symbol}`, token, "redeem", [amount]),
      isPending: sendPending || approvePending,
    }),
    [approveAndSend, approvePending, deployment.MockUSDC, ob, onboarding, roleCall, sendPending, tok],
  );
}
