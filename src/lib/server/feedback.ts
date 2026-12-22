// The feedbacks' server side (lib/feedback.ts): /api/feedback takes them (POST) and says what can still
// be sent (GET), /api/feedbacks lists them. Monolith's (monolith-ui's api/feedback.ts and
// api/feedbacks.ts), its keys FiRM's own, its exit answers checked on FiRM's markets.

import { createHash, randomUUID } from "node:crypto";

import {
  getAddress,
  isAddress,
  isAddressEqual,
  parseAbi,
  parseEventLogs,
  recoverMessageAddress,
  TransactionReceiptNotFoundError,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";

import {
  EXIT_REASONS,
  EXIT_TYPES,
  FEEDBACK_IP_LIMITS,
  FEEDBACK_KINDS,
  FEEDBACK_LIMIT,
  FEEDBACK_TEXT_MAX,
  FEEDBACK_TEXT_MIN,
  FEEDBACK_WINDOW_MS,
  cleanFeedbackText,
  getExitFeedbackMarket,
  getExitFeedbackMessage,
  getFeedbackBudget,
  getFeedbackFilter,
  getFeedbackTextLength,
  isLikelySpamFeedback,
  isTxHash,
  type ExitFeedbackMarket,
  type ExitReason,
  type ExitType,
  type FeedbackBudget,
  type FeedbackEntry,
  type FeedbackError,
  type FeedbackKind,
  type FeedbackQuota,
} from "@/lib/feedback";
import { getIpThrottle, getRequestIp, type IpThrottle } from "@/lib/server/ip-throttle";
import { getRedisClient } from "@/lib/server/redis";
import { mainnetServerClient } from "@/lib/server/rpc";
import { isSignedBySafeOwner } from "@/lib/server/safe-signature";

// the networks a Feedback tab's wallet can be on: FiRM's, mainnet
const SUPPORTED_CHAIN_IDS = [1];

// every feedback, newest first (LPUSH), the oldest dropped past FEEDBACKS_KEPT
const FEEDBACKS_KEY = "firm-feedbacks-v1";
const FEEDBACKS_KEPT = 2000;
// The limits shared by all senders: FEEDBACK_LIMIT slots in each budget (the Feedback tab's, the exit
// question's), each taken by a send for FEEDBACK_WINDOW_MS (SET NX PX: two sends can't take the same
// one) and free again a day later. And each IP's for the UTC day (getIpSlots)
const SLOT_KEYS: Record<FeedbackBudget, string[]> = {
  tab: Array.from({ length: FEEDBACK_LIMIT }, (_, i) => `firm-feedback-slot-v1-tab-${i}`),
  exit: Array.from({ length: FEEDBACK_LIMIT }, (_, i) => `firm-feedback-slot-v1-exit-${i}`),
};

// An IP's slots for the day (IpThrottle: nothing tying the IP to a sender is kept): FEEDBACK_IP_LIMITS of
// the budget, the Feedback tab's, or for an exit answer its market's. Their keys name no market: it's
// in the bucket. Undefined for an exit answer without a market
type IpSlots = { keys: string[]; endsAt: number };

const getIpSlots = (throttle: IpThrottle, budget: FeedbackBudget, market?: ExitFeedbackMarket): IpSlots | undefined => {
  const scope = budget === "exit" ? market && `exit-${market.chainId}-${market.address}` : "tab";

  if (!scope) return undefined;
  const bucket = throttle.bucket(scope);

  return {
    keys: Array.from(
      { length: FEEDBACK_IP_LIMITS[budget] },
      (_, i) => `firm-feedback-ip-v1-${budget}-${throttle.day}-${bucket}-${i}`,
    ),
    endsAt: throttle.endsAt,
  };
};

// A transaction's exit answer, once one is sent: one per transaction
const EXIT_TX_KEPT_MS = 365 * 24 * 60 * 60 * 1000;
const getExitTxKey = (txHash: string) => `firm-feedback-exit-tx-v1-${txHash.toLowerCase()}`;
// A free text sent already, by anyone, as its words (case, punctuation, spacing and look-alike
// characters aside): refused again for a month. A hash, the text is in the list
const TEXT_KEPT_MS = 30 * 24 * 60 * 60 * 1000;
const getTextKey = (text: string) => {
  const plain = cleanFeedbackText(text).normalize("NFKC").toLowerCase();
  // a text without any (emoji, symbols): as it is
  const words = plain.replace(/[^\p{L}\p{N}]+/gu, " ").trim() || plain;

  return `firm-feedback-text-v1-${createHash("sha256").update(words).digest("hex")}`;
};
// a request's body: a text of 256 characters at most, a few fields, and an exit's signature (65 bytes
// from a wallet's key; a Safe's owners' or a smart account's can be a few KB, e.g. ERC-6492's for an
// account not deployed yet)
const MAX_BODY_LENGTH = 16_384;
const MAX_SIGNATURE_LENGTH = 2 + 2 * 6_000;
const SIGNATURE_PATTERN = /^0x(?:[0-9a-f]{2})+$/i;

// The app's own pages only: no CORS headers, a body sent as JSON (which another site's page can't send
// without asking first: a preflight, refused here), and a post from another site's page refused
// (isCrossSite)
const headers = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

const reply = (body: object, status = 200) => Response.json(body, { status, headers });

// a send refused, with why for the form (`code`)
const refuse = (status: number, code: FeedbackError, error: string, extra?: object) =>
  reply({ success: false, code, error, ...extra }, status);

// What can still be sent in a budget, by everyone together: with every slot taken, the first to free
// is when the next one is taken, in retryIn ms
const readSharedQuota = async (budget: FeedbackBudget): Promise<FeedbackQuota> => {
  const redis = getRedisClient();
  // in ms; -2: no key, a free slot
  const ttls = await Promise.all(SLOT_KEYS[budget].map((key) => redis.pttl(key)));
  const remaining = ttls.filter((ttl) => ttl === -2).length;
  const expiries = ttls.filter((ttl) => ttl > 0);

  return { limit: FEEDBACK_LIMIT, remaining, retryIn: remaining || !expiries.length ? null : Math.min(...expiries) };
};

// what an IP can still send today: its free slots, all free again when the day ends
const readIpQuota = async ({ keys, endsAt }: IpSlots): Promise<FeedbackQuota> => {
  const remaining = (await getRedisClient().mget(...keys)).filter((value) => value === null).length;

  return { limit: keys.length, remaining, retryIn: remaining ? null : Math.max(0, endsAt - Date.now()) };
};

// What a sender can still send in a budget: the lower of everyone's quota and its IP's (when known).
// With none left, limitedBy says which (both: the one that frees last)
const readQuota = async (budget: FeedbackBudget, ipSlots?: IpSlots): Promise<FeedbackQuota> => {
  const [all, ip] = await Promise.all([readSharedQuota(budget), ipSlots && readIpQuota(ipSlots)]);
  const reached = (
    [
      ["all", all],
      ["ip", ip],
    ] as const
  ).flatMap(([limitedBy, quota]) => (quota?.remaining === 0 ? [{ ...quota, limitedBy }] : []));

  if (reached.length) return reached.reduce((a, b) => ((b.retryIn ?? 0) > (a.retryIn ?? 0) ? b : a));

  return ip && ip.remaining < all.remaining ? ip : all;
};

// The first free one of `keys`, taken with `value` for `ttl` ms (SET NX PX: of two sends, one takes it):
// its key, or undefined when they're all taken
const takeFreeKey = async (keys: string[], value: string, ttl: number) => {
  const redis = getRedisClient();
  const values = await redis.mget(...keys);

  for (const [i, current] of values.entries()) {
    // free when read, but another send may take it first: then the next free one
    if (current === null && (await redis.set(keys[i], value, ["PX", ttl], "NX"))) return keys[i];
  }

  return undefined;
};

// A free slot of the budget, taken for a day
const takeSlot = (budget: FeedbackBudget, now: number) => takeFreeKey(SLOT_KEYS[budget], String(now), FEEDBACK_WINDOW_MS);

// A free slot of the IP's, taken until the day ends: no time in it, all of the day's expire together
const takeIpSlot = ({ keys, endsAt }: IpSlots, now: number) => takeFreeKey(keys, "1", Math.max(1, endsAt - now));

// A post from another site's page, as the browser tells (Sec-Fetch-Site, which a page can't set) or,
// in an older one, its Origin. A request with neither isn't from a page (e.g. curl): it could be sent
// anyway
const isCrossSite = (request: Request) => {
  const site = request.headers.get("sec-fetch-site");

  if (site) return site === "cross-site";
  const origin = request.headers.get("origin");

  if (!origin) return false;
  try {
    const { host } = new URL(origin);

    return ![new URL(request.url).host, request.headers.get("host"), request.headers.get("x-forwarded-host")].includes(host);
  } catch {
    // "null": a sandboxed frame, a file
    return true;
  }
};

const isText = (value: unknown): value is string => typeof value === "string";

// why a free text (as stored: cleaned) isn't valid, if it isn't: missing, or under FEEDBACK_TEXT_MIN
const checkText = (text: string) => {
  if (!text) return "Missing text";
  if (getFeedbackTextLength(text) < FEEDBACK_TEXT_MIN) return `At least ${FEEDBACK_TEXT_MIN} characters`;

  return undefined;
};

// a pathname the app routes (no query, no "//", which a browser reads as another site)
const PATH_PATTERN = /^\/(?!\/)[\w\-./~%:@]{0,200}$/;

// A Feedback tab's request the app doesn't send, so a script's: the Feedback tab sends the page it's on,
// and a network only with the wallet connected on it
const isForgedTabRequest = (body: any) =>
  !isText(body.path) ||
  !body.path.startsWith("/") ||
  (body.chainId !== undefined && !(isText(body.account) && isAddress(body.account, { strict: false })));

type NewEntry = Omit<FeedbackEntry, "id" | "createdAt">;

// An exit answer, to check before it's stored (checkExit). `signer`: for a Safe's, the one of its
// owners who signed it, when the Safe's own signature would need more of them
type ExitClaim = {
  market: ExitFeedbackMarket;
  exitType: ExitType;
  account: Address;
  txHash: Hex;
  reason: ExitReason;
  text?: string;
  signature: Hex;
  signer?: Address;
};

type Parsed = { entry: NewEntry; exit?: ExitClaim } | { error: string };

// The feedback in the request, checked field by field: only what's expected is stored. What it's about
// has to be valid; the context around a topic (the wallet, its network, the page) is dropped if it
// isn't, e.g. a wallet on a network the app doesn't support. An exit answer names its market, how its
// wallet left (exitType: its position closed, or its debt repaid in full), its wallet and its
// transaction, and is signed (getExitFeedbackMessage) by the wallet, or for a Safe by one of its owners
// (`signer`): checked by checkExit
const parseFeedback = (body: any): Parsed => {
  if (!body || typeof body !== "object") return { error: "Invalid feedback" };
  const kind = body.kind as FeedbackKind;

  if (!FEEDBACK_KINDS.includes(kind)) return { error: "Invalid kind" };
  if (body.text !== undefined && !isText(body.text)) return { error: "Invalid text" };
  if (isText(body.text) && body.text.length > FEEDBACK_TEXT_MAX) return { error: `At most ${FEEDBACK_TEXT_MAX} characters` };
  const text = isText(body.text) ? cleanFeedbackText(body.text) : "";
  const account = isText(body.account) && isAddress(body.account, { strict: false }) ? getAddress(body.account) : undefined;
  const chainId: number | undefined = SUPPORTED_CHAIN_IDS.includes(body.chainId) ? body.chainId : undefined;

  if (kind === "exit") {
    const market = getExitFeedbackMarket(chainId, isText(body.market) ? body.market : undefined);
    const exitType = EXIT_TYPES.find((t) => t === body.exitType);
    const reason = EXIT_REASONS.find((r) => r.value === body.reason)?.value;

    if (!market) return { error: "Invalid market" };
    if (!exitType) return { error: "Invalid exit" };
    if (!reason) return { error: "Invalid reason" };
    // only "Something else" is told in words, and then it has to be
    const textError = reason === "other" ? checkText(text) : undefined;

    if (textError) return { error: textError };
    if (!account) return { error: "Missing wallet" };
    if (!isTxHash(body.txHash)) return { error: "Invalid transaction" };
    if (!isText(body.signature) || body.signature.length > MAX_SIGNATURE_LENGTH || !SIGNATURE_PATTERN.test(body.signature)) {
      return { error: "Invalid signature" };
    }
    if (body.signer !== undefined && !(isText(body.signer) && isAddress(body.signer, { strict: false }))) {
      return { error: "Invalid signer" };
    }
    const signer = isText(body.signer) ? getAddress(body.signer) : undefined;
    const txHash = body.txHash.toLowerCase() as Hex;
    const answerText = reason === "other" ? text : undefined;

    return {
      entry: {
        kind,
        exitType,
        reason,
        ...(answerText && { text: answerText }),
        account,
        ...(signer && { signer }),
        chainId: market.chainId,
        market: market.address,
        txHash,
      },
      exit: { market, exitType, account, txHash, reason, text: answerText, signature: body.signature as Hex, signer },
    };
  }
  const textError = checkText(text);

  if (textError) return { error: textError };
  const path = isText(body.path) && PATH_PATTERN.test(body.path) ? body.path : undefined;

  return { entry: { kind, text, account, chainId, path } };
};

// A FiRM market's: what a borrower's own transaction does to their position (Repay, Withdraw), and
// what's left in it. Its collateral is held by the borrower's escrow
const MARKET_EXIT_ABI = parseAbi([
  "event Repay(address indexed account, address indexed repayer, uint256 amount)",
  "event Withdraw(address indexed account, address indexed to, uint256 amount)",
  "function debts(address account) view returns (uint256)",
  "function escrows(address account) view returns (address)",
]);
const ESCROW_ABI = parseAbi(["function balance() view returns (uint256)"]);
// What an escrow may keep once a transaction withdrew all of it, counted as nothing: a collateral that
// grows while it's held, by what it grew since its balance was read for a "Max" withdrawal (an INV
// escrow's staking yield, each block; stETH's daily rebase; a Safe's withdrawal executed days later),
// and a rebasing collateral's rounding (a transfer of all of an stETH balance can leave a wei or two).
// At most a thousandth of what the transaction withdrew (LEFT_OVER_SHARE), COLLATERAL_DUST at the least
const COLLATERAL_DUST = 10n;
const LEFT_OVER_SHARE = 1_000n;

type Refusal = { status: number; code: FeedbackError; error: string };

/**
 * Whether an exit answer is the borrower's: signed by the wallet it names (with its key, or as that
 * wallet's contract checks it: a Safe's owners, a smart account), or for a Safe by one of its owners
 * (`signer`: a Safe's own signature takes as many owners as its transactions, one is enough for an
 * answer), and its transaction did what it says (exitType) to that wallet's position on the market:
 * repaid some of its debt (a Repay of it, whoever paid, as a deleverage's) and left none; or for a
 * closed position, repaid or withdrew (a Withdraw of its collateral) and left nothing in it, neither
 * debt nor collateral (a sliver aside: see LEFT_OVER_SHARE). A liquidation's (Liquidate) isn't the
 * borrower's doing.
 * Why it's refused, if it is; an error if the chain can't be read
 */
const checkExit = async ({
  market,
  exitType,
  account,
  txHash,
  reason,
  text,
  signature,
  signer,
}: ExitClaim): Promise<Refusal | undefined> => {
  const client = mainnetServerClient;
  const message = getExitFeedbackMessage({ exitType, marketName: market.name, account, txHash, reason, text });
  const isRepaid = exitType === "repaid";
  const notDone = (error: string): Refusal => ({ status: 422, code: isRepaid ? "not-repaid" : "not-closed", error });
  // signed with the wallet's own key: checked here, without asking the chain
  const isKeySigned =
    !signer &&
    (await recoverMessageAddress({ message, signature }).then(
      (address) => isAddressEqual(address, account),
      () => false,
    ));
  const receipt = await client.getTransactionReceipt({ hash: txHash }).catch((e: unknown) => {
    if (e instanceof TransactionReceiptNotFoundError || (e as Error | undefined)?.name === "TransactionReceiptNotFoundError") {
      return null;
    }
    throw e;
  });

  // just confirmed, the node may not have it yet: the app sends it again in a moment
  if (!receipt) return { status: 404, code: "pending", error: "Transaction not found" };
  // what it did to the position: its market's events of the wallet
  const events =
    receipt.status === "success"
      ? parseEventLogs({ abi: MARKET_EXIT_ABI, logs: receipt.logs }).filter(
          (log) => isAddressEqual(log.address, market.address) && isAddressEqual(log.args.account, account),
        )
      : [];
  const isAdjusted = events.some((log) => (log.eventName === "Repay" ? log.args.amount > 0n : !isRepaid));

  if (!isAdjusted) return notDone(isRepaid ? "Not a repayment of this position" : "Not a transaction of this position");
  // the collateral it withdrew
  const withdrawn = events.reduce((sum, log) => (log.eventName === "Withdraw" ? sum + log.args.amount : sum), 0n);
  const isSigned = signer
    ? // a Safe owner's, an owner at the transaction's block
      await isSignedBySafeOwner(client, { safe: account, owner: signer, message, signature, blockNumber: receipt.blockNumber })
    : // a contract's signature: its isValidSignature (ERC-1271), or ERC-6492's for an account not deployed yet
      isKeySigned || (await client.verifyMessage({ address: account, message, signature }));

  if (!isSigned) return { status: 401, code: "signature", error: "Invalid signature" };
  // once the transaction's block is done, no debt left, and for a closed position no collateral in its
  // escrow either (none without one)
  const { blockNumber } = receipt;
  const [debt, escrow] = await Promise.all([
    client.readContract({ address: market.address, abi: MARKET_EXIT_ABI, functionName: "debts", args: [account], blockNumber }),
    isRepaid
      ? undefined
      : client.readContract({ address: market.address, abi: MARKET_EXIT_ABI, functionName: "escrows", args: [account], blockNumber }),
  ]);

  if (debt !== 0n) return notDone(isRepaid ? "Debt not repaid" : "Position not closed");
  if (escrow && !isAddressEqual(escrow, zeroAddress)) {
    const collateral = await client.readContract({ address: escrow, abi: ESCROW_ABI, functionName: "balance", blockNumber });
    const leftOver = withdrawn / LEFT_OVER_SHARE > COLLATERAL_DUST ? withdrawn / LEFT_OVER_SHARE : COLLATERAL_DUST;

    if (collateral > leftOver) return notDone("Position not closed");
  }

  return undefined;
};

/**
 * GET /api/feedback. What can still be sent in a budget, for a form before it's written: ?kind=exit for
 * the exit question's (with &chainId=&market=, its market's from this IP too), the Feedback tab's
 * otherwise
 */
export async function getFeedbackQuota(request: Request) {
  const params = new URL(request.url).searchParams;
  const budget: FeedbackBudget = params.get("kind") === "exit" ? "exit" : "tab";
  const market =
    budget === "exit" ? getExitFeedbackMarket(Number(params.get("chainId")), params.get("market") ?? undefined) : undefined;

  try {
    const throttle = await getIpThrottle(getRedisClient(), getRequestIp(request), Date.now());

    return reply({ success: true, quota: await readQuota(budget, throttle && getIpSlots(throttle, budget, market)) });
  } catch (e) {
    console.log("feedback quota", e);

    return reply({ success: false, error: "Unavailable" }, 500);
  }
}

/**
 * POST /api/feedback. A feedback: an exit's reason, or a bug, a feature request or a comment from the
 * Feedback tab. Up to FEEDBACK_LIMIT of each budget (the tab's, the exit question's) in any 24 hours from
 * all senders together, and from one IP FEEDBACK_IP_LIMITS a UTC day (the tab's, an exit answer per
 * market); past either, a 429 with the wait until one can be sent (quota.retryIn) and which limit it is
 * (quota.limitedBy). Refused before any of it is taken: obvious spam or a request the app doesn't send
 * (422), a text sent already (409), and an exit answer not signed by its wallet nor, for a Safe, by one
 * of its owners (401), or whose transaction didn't close that wallet's position, or repay all its debt
 * for a repayment's (422; 404 while it can't be found), or answered already (409). Each refusal has its
 * `code`
 */
export async function postFeedback(request: Request) {
  if (isCrossSite(request)) return refuse(403, "invalid", "Cross-site request");
  // exactly JSON: "text/plain;application/json" is a type another site's page sends without asking
  const contentType = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();

  if (contentType !== "application/json") return refuse(415, "invalid", "Expected JSON");
  const raw = await request.text().catch(() => "");

  if (raw.length > MAX_BODY_LENGTH) return refuse(413, "invalid", "Too long");
  let body: any;

  try {
    body = JSON.parse(raw);
  } catch {
    return refuse(400, "invalid", "Invalid JSON");
  }
  const parsed = parseFeedback(body);

  if ("error" in parsed) return refuse(400, "invalid", parsed.error);
  const { entry, exit } = parsed;

  // its text and page as they would be stored, its wallet (not a placeholder, nor a market of the
  // protocol), and a Feedback tab's request as the app sends one
  if (isLikelySpamFeedback(entry) || (!exit && isForgedTabRequest(body))) return refuse(422, "spam", "Looks like spam");
  const budget = getFeedbackBudget(entry.kind);
  const redis = getRedisClient();
  // what this send takes, freed if it isn't stored: its transaction's answer, its text, its IP's slot, a slot
  const taken: string[] = [];
  const release = () => (taken.length ? redis.del(...taken.splice(0)).catch(() => undefined) : undefined);

  try {
    const throttle = await getIpThrottle(redis, getRequestIp(request), Date.now());
    const ipSlots = throttle && getIpSlots(throttle, budget, exit?.market);
    const refuseAtLimit = async () => refuse(429, "limit", "Limit reached", { quota: await readQuota(budget, ipSlots) });
    // atomic: of two sends of the same, one takes it
    const take = async (key: string, ttl: number) => {
      const isTaken = !!(await redis.set(key, String(Date.now()), ["PX", ttl], "NX"));

      if (isTaken) taken.push(key);

      return isTaken;
    };
    const txKey = exit ? getExitTxKey(exit.txHash) : undefined;
    const textKey = entry.text ? getTextKey(entry.text) : undefined;

    // what can be told without the chain first
    if (txKey && (await redis.exists(txKey))) return refuse(409, "answered", "Already answered");
    if (textKey && (await redis.exists(textKey))) return refuse(409, "duplicate", "Already sent");
    // its IP's limit reached, before the chain is asked (its slot is taken once it's all checked)
    if (ipSlots && !(await redis.mget(...ipSlots.keys)).includes(null)) return refuseAtLimit();
    if (exit) {
      const refusal = await checkExit(exit);

      if (refusal) return refuse(refusal.status, refusal.code, refusal.error);
    }
    if (txKey && !(await take(txKey, EXIT_TX_KEPT_MS))) return refuse(409, "answered", "Already answered");
    if (textKey && !(await take(textKey, TEXT_KEPT_MS))) {
      await release();

      return refuse(409, "duplicate", "Already sent");
    }
    const now = Date.now();
    const ipSlot = ipSlots && (await takeIpSlot(ipSlots, now));

    if (ipSlot) taken.push(ipSlot);
    // its IP's slot first, then one of everyone's
    const slot = ipSlots && !ipSlot ? undefined : await takeSlot(budget, now);

    if (!slot) {
      await release();

      return refuseAtLimit();
    }
    taken.push(slot);
    const stored: FeedbackEntry = { id: randomUUID(), createdAt: now, ...entry, ...(exit && { verified: true }) };

    await redis.lpush(FEEDBACKS_KEY, JSON.stringify(stored));
    taken.length = 0;
    // stored: the rest can't fail the send (a retry would store it twice)
    await redis.ltrim(FEEDBACKS_KEY, 0, FEEDBACKS_KEPT - 1).catch((e) => console.log("feedback trim", e));
    const quota = await readQuota(budget, ipSlots).catch(() => undefined);

    return reply({ success: true, ...(quota && { quota }) });
  } catch (e) {
    // not stored (Redis or the chain failed): its transaction, its text and its slots are free again
    await release();
    console.log("feedback", e);

    return refuse(500, "unavailable", "Unavailable");
  }
}

const listHeaders = { ...headers, "X-Robots-Tag": "noindex, nofollow" };

const parseEntry = (raw: string): FeedbackEntry[] => {
  try {
    const entry = JSON.parse(raw);

    return entry && typeof entry === "object" && typeof entry.id === "string" ? [entry] : [];
  } catch {
    return [];
  }
};

/**
 * GET /api/feedbacks. Every feedback kept, newest first. Obvious spam is refused when it's sent; checked
 * again as it's read (getFeedbackFilter), what a pattern added since flags (stored before it) is only
 * counted, and listed with ?filtered=1
 */
export async function listFeedbacks(request: Request) {
  const withFiltered = new URL(request.url).searchParams.get("filtered") === "1";

  try {
    const entries = (await getRedisClient().lrange(FEEDBACKS_KEY, 0, FEEDBACKS_KEPT - 1)).flatMap(parseEntry);
    const isFiltered = entries.map((entry) => !!getFeedbackFilter(entry));
    const filtered = entries.filter((_, i) => isFiltered[i]);

    return Response.json(
      {
        success: true,
        timestamp: Date.now(),
        feedbacks: entries.filter((_, i) => !isFiltered[i]),
        filteredCount: filtered.length,
        ...(withFiltered && { filtered }),
      },
      { headers: listHeaders },
    );
  } catch (e) {
    console.log("feedbacks", e);

    return Response.json({ success: false, error: "Unavailable" }, { status: 500, headers: listHeaders });
  }
}
