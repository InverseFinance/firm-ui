"use client";

import { useCallback } from "react";
import { useAccount, type Connector } from "wagmi";
import { getAddress, type Address, type Hex } from "viem";
import { API_BASE } from "@/lib/api";
import { getQueryClient } from "@/lib/query-client";
import { fetchSafeAccount } from "@/lib/safe";
import { isSafeConnector } from "@/lib/tx-send";
import { multisigQuery } from "@/hooks/use-multisig";

/*
 * The proof of agreement, as on inverse-web: before a wallet enters a position (a deposit, a borrow, a
 * leverage, a stake, a swap or a zap), it signs the terms (config/proof-of-agreement), once. The Inverse
 * API keeps the signature by address (/api/poa), so a wallet that signed on inverse.finance isn't asked
 * again here, nor there once it signed here. Exits don't ask (the modal says so). Nor does a Safe or
 * another multisig, as on inverse-web: its signature would take its owners'.
 *
 * An action asks with useFirmAction's `needPoaFirst`, or usePoaGate for a flow of its own. PoaModal,
 * mounted once in the root layout, shows the terms and has the wallet sign them.
 */

// The API sends no CORS headers: reached through the same-origin rewrite (next.config.ts). It keeps the
// signature under the address as sent, so it's always sent checksummed, as inverse-web sends it.
const poaUrl = (account: Address) => `${API_BASE}/poa?address=${getAddress(account)}`;

export type PoaStatus = { accepted: boolean; timestamp?: number };

/** Whether `account` signed the agreement, as the Inverse API has it. */
export async function fetchPoaStatus(account: Address): Promise<PoaStatus> {
  const res = await fetch(poaUrl(account), { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`Proof of agreement: API ${res.status}`);
  const data = (await res.json()) as { accepted?: unknown; timestamp?: unknown };
  return { accepted: data.accepted === true, timestamp: typeof data.timestamp === "number" ? data.timestamp : undefined };
}

// read afresh each time it's asked (not the app's 30s): a wallet may have signed meanwhile, on inverse.finance
export const poaStatusQuery = (account: Address) => ({
  queryKey: ["poa", account.toLowerCase()],
  queryFn: () => fetchPoaStatus(account),
  staleTime: 0,
  retry: 1,
});

// A wallet that signed stays so (the agreement is irrevocable): kept in this browser, not asked of the
// API again
const storageKey = (account: Address) => `firm-poa:${account.toLowerCase()}`;

export function hasSignedHere(account: Address): boolean {
  try {
    return localStorage.getItem(storageKey(account)) !== null;
  } catch {
    return false;
  }
}

function keepSigned(account: Address, timestamp?: number) {
  try {
    localStorage.setItem(storageKey(account), JSON.stringify({ accepted: true, timestamp: timestamp ?? Date.now() }));
  } catch {
    // storage unavailable (e.g. blocked): the API is asked again next time
  }
}

/**
 * Records the wallet's signature of the agreement with the Inverse API, which checks it's the wallet's
 * (an EOA's, or by EIP-1271 a contract's). `status` 401: it didn't see the wallet's signature of its
 * current text.
 */
export async function savePoaSignature(account: Address, signature: Hex): Promise<{ ok: true } | { ok: false; status: number }> {
  const res = await fetch(poaUrl(account), {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({ sig: signature }),
  });
  const data = (await res.json().catch(() => null)) as { accepted?: unknown; timestamp?: unknown } | null;
  if (!res.ok || data?.accepted !== true) return { ok: false, status: res.status };
  const timestamp = typeof data.timestamp === "number" ? data.timestamp : undefined;
  keepSigned(account, timestamp);
  getQueryClient().setQueryData(poaStatusQuery(account).queryKey, { accepted: true, timestamp });
  return { ok: true };
}

/**
 * Reads ahead whether the connected wallet signed (e.g. on inverse.finance): one that did isn't asked,
 * nor kept waiting for the API, as it enters a position.
 */
export function prefetchPoaStatus(account: Address) {
  if (hasSignedHere(account)) return;
  getQueryClient()
    .fetchQuery(poaStatusQuery(account))
    .then((status) => status.accepted && keepSigned(account, status.timestamp))
    .catch(() => {
      // asked again as it enters a position
    });
  void getQueryClient().prefetchQuery(multisigQuery(account));
}

// as useMultisig has it: connected as a Safe, a Safe, or another contract that answers getOwners
async function isMultisig(account: Address, connector: Connector | undefined): Promise<boolean> {
  if (isSafeConnector(connector)) return true;
  const [safe, read] = await Promise.all([
    fetchSafeAccount(account).catch(() => null),
    getQueryClient().fetchQuery(multisigQuery(account)).catch(() => null),
  ]);
  return !!safe || !!read?.isMultisig;
}

// ---------------------------------------------------------------------------
// The modal's request: one at a time, answered once
// ---------------------------------------------------------------------------

export type PoaRequest = {
  id: number;
  account: Address;
  /** what had focus as it was asked (the action's button): no trigger opened the modal, focus goes back to it */
  opener: Element | null;
};
type RequestState = { request: PoaRequest | null; open: boolean };

let state: RequestState = { request: null, open: false };
let settle: ((agreed: boolean) => void) | null = null;
let answer: Promise<boolean> | null = null;
let lastId = 0;
const listeners = new Set<() => void>();

function setState(next: RequestState) {
  state = next;
  listeners.forEach((listener) => listener());
}

// opens the modal for `account`: resolves true once its signature is recorded, false once it's closed
function askToSign(account: Address): Promise<boolean> {
  // asked again for the same wallet meanwhile (e.g. a double click): the same answer
  if (state.open && answer && state.request?.account === account) return answer;
  settle?.(false);
  answer = new Promise<boolean>((resolve) => {
    settle = resolve;
  });
  setState({ request: { id: ++lastId, account, opener: document.activeElement }, open: true });
  return answer;
}

/**
 * Answers request `id` (the modal's), if it's still the open one: `agreed`, the signature was recorded;
 * otherwise the modal was closed, or the wallet changed meanwhile. The request stays for the modal's
 * closing animation.
 */
export function settlePoaRequest(id: number, agreed: boolean) {
  if (!state.open || state.request?.id !== id) return;
  const resolve = settle;
  settle = null;
  answer = null;
  setState({ ...state, open: false });
  resolve?.(agreed);
}

export function subscribePoaRequest(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getPoaRequest(): RequestState {
  return state;
}

const NO_REQUEST: RequestState = { request: null, open: false };

export function getServerPoaRequest(): RequestState {
  return NO_REQUEST;
}

/**
 * Asks for the proof of agreement when the connected wallet hasn't signed it: resolves true once it's
 * signed, or when it needn't be; false when the wallet declined or the modal was closed. Not connected,
 * it's true: the action itself asks for the wallet.
 */
export function usePoaGate(): () => Promise<boolean> {
  const { address, connector } = useAccount();
  return useCallback(async () => {
    if (!address) return true;
    const account = getAddress(address);
    if (hasSignedHere(account)) return true;
    if (await isMultisig(account, connector)) return true;
    try {
      const status = await getQueryClient().fetchQuery(poaStatusQuery(account));
      if (status.accepted) {
        keepSigned(account, status.timestamp);
        return true;
      }
    } catch {
      // the API didn't answer: asked to sign, which records it
    }
    return askToSign(account);
  }, [address, connector]);
}
