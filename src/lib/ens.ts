// Primary ENS names for addresses, for display.
//
// Lookups go through the ENS ReverseRecords contract, which names up to a
// hundred addresses in one eth_call (~1.6M gas) and checks each name's forward
// resolution on-chain. Requests made within a few milliseconds of each other —
// a table rendering its rows — are batched into that one call, and every answer,
// "no name" included, is kept for a day in memory and in localStorage, so a
// revisit or a re-sort only asks the chain about addresses it hasn't seen.
import { parseAbi, type Address } from "viem";
import { normalize } from "viem/ens";
import { readContract } from "@wagmi/core";
import { wagmiConfig, httpPublicClient } from "@/lib/wagmi";

const REVERSE_RECORDS = "0x3671aE578E63FdF66ad4F3E12CC0c0d71Ac7510C" as Address;
const REVERSE_RECORDS_ABI = parseAbi([
  "function getNames(address[] addresses) view returns (string[] r)",
]);

export const ENS_TTL_MS = 24 * 60 * 60 * 1000;
const STORAGE_KEY = "firm-ens-names";
const BATCH_SIZE = 100;
const BATCH_WINDOW_MS = 50;

type Entry = { name: string | null; at: number };

let memory: Record<string, Entry> | null = null;

function entries(): Record<string, Entry> {
  if (memory) return memory;
  memory = {};
  try {
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "{}") as Record<string, Entry>;
    const now = Date.now();
    // expired answers are dropped on load, so the stored map doesn't grow forever
    for (const [address, e] of Object.entries(stored)) if (now - e.at < ENS_TTL_MS) memory[address] = e;
  } catch {
    // unreadable or blocked storage: start empty, lookups still work
  }
  return memory;
}

function persist() {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries()));
  } catch {
    // full or blocked: the in-memory copy still serves this visit
  }
}

/** The answer on record for an address if it's under a day old: a name, or null for none. */
export function cachedEnsName(address: string): Entry | undefined {
  const e = entries()[address.toLowerCase()];
  return e && Date.now() - e.at < ENS_TTL_MS ? e : undefined;
}

/** A primary name not already in normalized form could be a look-alike, so it isn't shown. */
function displayable(name: string | undefined): string | null {
  if (!name) return null;
  try {
    return normalize(name) === name ? name : null;
  } catch {
    return null;
  }
}

async function getNames(addresses: Address[]): Promise<readonly string[]> {
  const call = {
    address: REVERSE_RECORDS,
    abi: REVERSE_RECORDS_ABI,
    functionName: "getNames",
    args: [addresses],
  } as const;
  try {
    return await readContract(wagmiConfig, call);
  } catch {
    // a wallet's RPC can refuse what the configured one serves (see httpPublicClient)
    return httpPublicClient.readContract(call);
  }
}

type Waiter = { resolve: (name: string | null) => void; reject: (e: unknown) => void };
let pending = new Map<string, Waiter[]>();
let timer: ReturnType<typeof setTimeout> | null = null;

async function flush() {
  timer = null;
  const batch = pending;
  pending = new Map();
  const addresses = [...batch.keys()];
  for (let i = 0; i < addresses.length; i += BATCH_SIZE) {
    const chunk = addresses.slice(i, i + BATCH_SIZE);
    try {
      const names = await getNames(chunk as Address[]);
      const at = Date.now();
      chunk.forEach((address, j) => {
        const name = displayable(names[j]);
        entries()[address] = { name, at };
        batch.get(address)!.forEach((w) => w.resolve(name));
      });
      persist();
    } catch (e) {
      // nothing cached on failure: the caller's retry, or a later visit, asks again
      chunk.forEach((address) => batch.get(address)!.forEach((w) => w.reject(e)));
    }
  }
}

/** The address's primary ENS name, or null when it has none. Batched and cached, see above. */
export function lookupEnsName(address: string): Promise<string | null> {
  const key = address.toLowerCase();
  const hit = cachedEnsName(key);
  if (hit) return Promise.resolve(hit.name);
  return new Promise((resolve, reject) => {
    const waiting = pending.get(key) ?? [];
    waiting.push({ resolve, reject });
    pending.set(key, waiting);
    timer ??= setTimeout(flush, BATCH_WINDOW_MS);
  });
}
