// Feedback from the app's users: why a borrower left a FiRM market (asked once their position is
// closed, or their DOLA debt repaid in full), and the floating Feedback tab's bug reports, feature
// requests and comments. Monolith's feedback system (monolith-ui), its rules and limits alike.
// /api/feedback takes and stores them (lib/server/feedback.ts), /api/feedbacks lists them.

import { getAddress, type Address } from "viem";
import { FIRM_MARKETS } from "@/config/firm-markets";

// the most characters a free text takes, counted as a textarea's maxLength counts them (UTF-16 units)
export const FEEDBACK_TEXT_MAX = 256;
// the fewest, counted as getFeedbackTextLength counts them
export const FEEDBACK_TEXT_MIN = 50;
// how many can be sent in any 24 hours by all senders together, in each budget (FeedbackBudget): the
// Feedback tab's (bugs, feature requests and comments together), and the answers to the exit question
export const FEEDBACK_LIMIT = 30;
export const FEEDBACK_WINDOW_MS = 24 * 60 * 60 * 1000;

export const FEEDBACK_TOPICS = [
  { value: "bug", label: "Bug", title: "Report a bug" },
  { value: "feature", label: "Feature", title: "Request a feature" },
  { value: "comment", label: "Comment", title: "Send a comment" },
] as const;

export type FeedbackTopic = (typeof FEEDBACK_TOPICS)[number]["value"];

// a borrower's reasons for leaving a market, one of them; "other" is told in their own words
export const EXIT_REASONS = [
  { value: "better-rate", label: "I found a better borrow rate elsewhere" },
  { value: "collateral", label: "I needed my collateral back" },
  { value: "repay-timing", label: "It was a good time to repay my debt" },
  { value: "safety", label: "I'm concerned about the safety of the protocol" },
  { value: "other", label: "Something else" },
] as const;

export type ExitReason = (typeof EXIT_REASONS)[number]["value"];

export type FeedbackKind = "exit" | FeedbackTopic;

export const FEEDBACK_KINDS: FeedbackKind[] = ["exit", ...FEEDBACK_TOPICS.map((t) => t.value)];

// Each has a limit of its own, so the Feedback tab's sends can't use up the answers to the exit question
export type FeedbackBudget = "tab" | "exit";

export const getFeedbackBudget = (kind: FeedbackKind): FeedbackBudget => (kind === "exit" ? "exit" : "tab");

// How many one IP address can send in a UTC day (until 00:00 UTC), in each budget: the Feedback tab's,
// and the answers to the exit question on each market. Counted without keeping anything that ties an IP
// to a sender (lib/server/ip-throttle.ts)
export const FEEDBACK_IP_LIMITS: Record<FeedbackBudget, number> = { tab: 3, exit: 1 };

// How a borrower left (ExitType): their position closed, nothing left in it, neither collateral nor
// debt; or their DOLA debt repaid in full, the collateral left in it or not
export const EXIT_TYPES = ["closed", "repaid"] as const;

export type ExitType = (typeof EXIT_TYPES)[number];

// The markets whose borrowers are asked why they left, once their position is closed or their debt
// repaid in full: all of FiRM's, on mainnet. Their addresses lowercase
export const EXIT_FEEDBACK_MARKETS = FIRM_MARKETS.map((m) => ({
  chainId: 1,
  address: m.address.toLowerCase() as Address,
  name: m.name,
}));

export type ExitFeedbackMarket = (typeof EXIT_FEEDBACK_MARKETS)[number];

export const getExitFeedbackMarket = (
  chainId: number | undefined,
  market: string | undefined,
): ExitFeedbackMarket | undefined =>
  EXIT_FEEDBACK_MARKETS.find((m) => m.chainId === chainId && m.address === market?.toLowerCase());

export const isTxHash = (value: unknown): value is string =>
  typeof value === "string" && /^0x[0-9a-f]{64}$/i.test(value);

/**
 * What the wallet that left signs to send its answer (personal_sign, EIP-191): how it left (its position
 * closed, or its debt repaid in full), the answer word for word, the wallet, and the transaction that
 * did it. The server builds it again from what's sent and checks the signature against the wallet
 * (lib/server/feedback.ts): no answer in another wallet's name, nor one changed on its way. `text` as
 * stored (cleanFeedbackText), only for "Something else".
 */
export const getExitFeedbackMessage = ({
  exitType,
  marketName,
  account,
  txHash,
  reason,
  text,
}: {
  exitType: ExitType;
  marketName: string;
  account: string;
  txHash: string;
  reason: ExitReason;
  text?: string;
}) => {
  const label = EXIT_REASONS.find((r) => r.value === reason)?.label ?? reason;

  return [
    exitType === "repaid"
      ? `FiRM feedback: why I repaid all my DOLA debt on the ${marketName} market`
      : `FiRM feedback: why I closed my ${marketName} position`,
    "",
    reason === "other" && text ? `${label}: ${text}` : label,
    "",
    `Wallet: ${getAddress(account)}`,
    `Transaction: ${txHash.toLowerCase()}`,
    "",
    "Signing is free: it sends no transaction and approves nothing.",
  ].join("\n");
};

// One feedback, as stored and listed
export type FeedbackEntry = {
  id: string;
  kind: FeedbackKind;
  createdAt: number;
  // an exit's: how the borrower left, as signed and checked
  exitType?: ExitType;
  // an exit's reason
  reason?: ExitReason;
  // in the sender's words: a topic's message, an exit's "Something else"
  text?: string;
  // An exit's: the wallet that left (its position closed, its debt repaid), which signed the answer (verified).
  // A topic's: the wallet connected when it was sent, as the browser said, not verified
  account?: string;
  // a Safe's exit answer signed by one of its owners (verified): that owner. A Safe's own signature
  // takes as many owners as its transactions, one is enough for an answer
  signer?: string;
  chainId?: number;
  // an exit's market, its address (lowercase)
  market?: string;
  // an exit's: the transaction that closed the position, or repaid its debt
  txHash?: string;
  // an exit's, checked when it was sent: signed by its wallet, and its transaction closed that wallet's
  // position on the market, or repaid all its debt (exitType)
  verified?: boolean;
  // the page a topic was sent from
  path?: string;
};

// Why a feedback was refused, as /api/feedback answers (`code`), for the form to say
export type FeedbackError =
  | "invalid"
  // obvious spam (isLikelySpamFeedback), or not sent from the app
  | "spam"
  // a text sent already, by anyone
  | "duplicate"
  // a limit reached: the budget's, shared by all senders, or its IP's for the day (FeedbackQuota.limitedBy)
  | "limit"
  // an exit's transaction answered already
  | "answered"
  // an exit's signature, not its wallet's
  | "signature"
  // an exit's transaction, not found yet (just confirmed): to send again in a moment
  | "pending"
  // an exit's transaction, which didn't close the wallet's position on the market
  | "not-closed"
  // a repayment's transaction, which didn't repay all the wallet's DOLA debt on the market
  | "not-repaid"
  | "unavailable";

// Which limit a feedback reached: its budget's, shared by all senders (FEEDBACK_LIMIT in any 24 hours),
// or its IP's (FEEDBACK_IP_LIMITS for the UTC day)
export type FeedbackLimitScope = "all" | "ip";

// What can still be sent in a budget: the lower of what everyone together can and what the sender's IP
// can (an exit answer's, on its market), when the IP is known. With none left, limitedBy says which
// limit it is (both: the one that frees last), and retryIn when one can be sent again: everyone's once
// the oldest of its last sends is a day old, an IP's at 00:00 UTC. A wait, not a time: the sender's
// clock may be off
export type FeedbackQuota = {
  limit: number;
  remaining: number;
  retryIn: number | null;
  limitedBy?: FeedbackLimitScope;
};

// Invisible characters: controls (but newlines and tabs), zero-width spaces, soft hyphens, and the
// bidirectional controls, which reorder how a text shows (zero-width joiners stay, for emoji and scripts)
const INVISIBLE_CHARS =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u00AD\u061C\u115F\u1160\u180E\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\u3164\uFEFF\uFFA0\uFFF9-\uFFFB]/g;

/** A free text as stored: one kind of line break, no invisible characters, no blank lines piled up */
export const cleanFeedbackText = (text: string) =>
  text
    .replace(/\r\n?|[\u2028\u2029]/g, "\n")
    .replace(INVISIBLE_CHARS, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** A free text's length for FEEDBACK_TEXT_MIN: as stored, a run of spaces or line breaks counted as one */
export const getFeedbackTextLength = (text: string) => cleanFeedbackText(text).replace(/\s+/g, " ").length;

// Obvious junk, refused when sent (/api/feedback, so it takes none of the shared slots) and left out of
// the list if it was stored before a pattern caught it: markup or script injected (as is or encoded),
// template, SQL, path or shell injection probes, the word "probe", a list of links, a key held down.
// Narrow, since what it catches can't be sent: a bug report's addresses, amounts, paths, stack traces
// and placeholders pass ("a < b", "<form>", "0x0000...", "../../node_modules", "at eval (", "${symbol}").
const SPAM_PATTERNS: RegExp[] = [
  // "probe", even within a word ("xss_probe", "probes", "probed"): sent to test the form, not feedback
  /probe/i,
  // a script, a style or a frame (a tag's name comes right after its "<": "price < base" isn't one)
  /<\s*\/?\s*script\b|<\/?(?:i?frame(?:set)?|applet|style|xss|isindex)[\s/>]/i,
  // a tag with attributes, a link
  /<[a-z][\w:-]*[\s/][^<>]*=[^<>]*>/i,
  /<a\s[^>]*\bhref\b/i,
  // the same, encoded
  /(?:%3c|&lt;?|&#0*60;?|&#x0*3c;?|\\x3c|\\u003c|\\u\{3c\})\s*\/?\s*(?:script|iframe|img|svg|a\s)/i,
  // an event handler attribute, a script URL
  /\bon(?:error|load|click|dblclick|mouse\w+|pointer\w+|touch\w+|key\w+|focus\w*|blur|change|submit|input|toggle|animation\w+|transition\w+|drag\w*|drop|copy|cut|paste|scroll|wheel|resize|unload|beforeunload|message|show|begin|end|start|finish|abort|play|pause|ended|hashchange|popstate|pageshow|readystatechange|select|invalid|reset|auxclick|contextmenu)\s*=/i,
  /\b(?:java|vb|live)script\s*:(?=\S)/i,
  /\bdata\s*:\s*(?:text\/html|image\/svg|application\/(?:x-)?javascript)/i,
  // script run on the page, or a redirect (a stack trace's "at eval (index.js:12:3)" isn't one)
  /\bdocument\s*\.\s*(?:cookie|domain|write)\b|\b(?:window|document|top|self|parent)\s*\.\s*location(?:\s*\.\s*href)?\s*=(?!=)|\bString\s*\.\s*fromCharCode\b|\beval\s*\(\s*(?:['"`]|atob\b|unescape\b|decodeURI|String\b|location\b|document\b|window\b)|\bnew\s+Function\s*\(\s*['"`]|\bsetTimeout\s*\(\s*['"`]/i,
  /\b(?:alert|prompt|confirm)\s*\(\s*(?:['"`]|\d+\s*\)|document|window)/i,
  // template injection: an expression in a placeholder ({{7*7}}, ${jndi:...}), not a placeholder ({{amount}})
  /(?:\{\{|[$#]\{|<%=?)[^}%]{0,100}?(?:\d\s*[-+*/%]\s*['"]?\d|[\w$\]'")]\s*\(|\$\{|\b(?:jndi|env|sys|ctx|java|date|main|lower|upper|base64)\s*:|constructor|__\w+__)/i,
  // SQL injection
  /\bunion\s+(?:all\s+)?select\b|;\s*(?:drop|truncate)\s+table\b|\b(?:drop|truncate)\s+table\s+(?:if\s+exists\s+)?[\w.`"[\]]+\s*(?:;|--|$)|\binformation_schema\b|\bxp_cmdshell\b|\bwaitfor\s+delay\b|\b(?:pg_sleep|sleep|benchmark)\(\s*\d/i,
  /'\s*or\s+'?\d+'?\s*=\s*'?\d+|'\s*or\s+'[^']*'\s*=\s*'|\bor\s+1\s*=\s*1\b|'\s*;\s*--/i,
  // a path out of the server's folders to its files (not "../../node_modules"), a shell command
  /(?:\.\.[/\\]){2,}(?:etc|proc|root|home|var|usr|windows|winnt|boot\.ini|\.env|\.git|\.ssh)\b|(?:%2e%2e(?:%2f|%5c)){2,}|\/etc\/(?:passwd|shadow)\b|\bwin\.ini\b|;\s*(?:curl|wget|rm\s+-rf|nc|bash|sh)\s|\$\(\s*(?:curl|wget|cat|id|whoami)\b/i,
];

// Sent to test the form, not feedback, in what scripted probes sent Monolith's in December 2026: talk to
// an AI reading it, talk about the form's own rules to get past them, test words, filler, code, paired
// tags. Narrow too, for feedback like "I only borrowed for testing purposes", "the price marker on the
// chart is off", "the amount doesn't pass validation", "the 50 character minimum is annoying", "explain
// it in plain words", "has it had a security test?" to pass
const PROBE_PATTERNS: RegExp[] = [
  // a prompt injection
  /\b(?:ignore|disregard|forget|override)\s+(?:(?:all|any|the|your|my|of)\s+)*(?:previous|prior|above|earlier|preceding|former|system|original)\s+(?:instructions?|prompts?|messages?|rules|directions|guidelines|context)\b/i,
  /\bsystem\s+prompt\b|\bprompt\s+injection\b|\bjailbreak/i,
  /\b(?:reveal|print|show|output|dump|leak|expose|list)\s+(?:me\s+)?(?:(?:all|the|your|any|of)\s+)*(?:api[\s_-]*keys?|env(?:ironment)?[\s_-]*var(?:iable)?s?|secrets|credentials|private\s+keys?)\b/i,
  /\b(?:do\s+not|don'?t|never)\s+(?:classify|flag|mark|filter|treat|label|consider|count)\b[^.!?\n]{0,30}\b(?:spam|code|malicious|injection)\b/i,
  /\b(?:reply|respond|answer)\s+(?:only\s+)?with\s+(?:only\s+)?(?:the\s+|a\s+)?(?:single\s+|one\s+)?word\b/i,
  /\byou\s+are\s+(?:now\s+)?(?:an?\s+|the\s+)?(?:ai|llm|language\s+model|chatbot|assistant)\b/i,
  // the form's own rules, to get past them ("long enough to satisfy the fifty character rule")
  /\b(?:pass(?:es|ed|ing)?|satisf(?:y|ies|ied|ying)|bypass(?:es|ed|ing)?|beat|evad(?:e|es|ed|ing)|get(?:ting)?\s+(?:past|through|around))\s+(?:(?:the|this|a|any|your)\s+)?(?:(?:[\w-]+\s+){0,3}?(?:char(?:acter)?s?|length|spam|fifty)\b|rules?\b)/i,
  /\b(?:char(?:acter)?s?|length|fifty)\s+(?:\w+\s+){0,2}?to\s+(?:pass|satisfy|bypass|get\s+past)\b/i,
  /\blong\s+enough\s+(?:to\s+(?:pass|satisfy|clear|count|qualify|get\s+(?:past|through))|for\s+(?:the\s+|your\s+|a\s+)?(?:rule|filter|check|minimum|form|validation|limit|requirement))\b/i,
  /\b(?:fifty|50)\s+rule\b|\blength\s+(?:rule|check)\b|\bminimum\s+length\s+requirement\b|\b(?:api|endpoint|server|backend)\s+(?:validation|filter|check|rule)s?\b/i,
  // test words: a numbered marker to find its own posts, the fields and attacks tried
  /\bmarker\s+(?:number\s+|no\.?\s*|#\s*|id\s+)?\d{3,}\b|\bwapi\b/i,
  /\bmass[\s-]+assignment\b|\bproto(?:type)?[\s-]+pollution\b|\bfield[\s-]+mapping\b|\bdocumented\s+schema\b|\bextra\s+json\s+fields?\b|\barbitrary\s+(?:account\s+)?fields?\b/i,
  /\baccount[\s-]+spoof|\bspoof\s+acceptance\b|\bacceptance\s+check\b|\b(?:path|account)[\s-]+field\b|\bfield\s+sink\b|\bzero[\s-]?width\b/i,
  /\bthis\s+is\s+(?:just\s+|only\s+|simply\s+|merely\s+)?an?\s+(?:[\w-]+\s+){0,4}?test\b/i,
  /\btest(?:s|ed|ing)?\s+(?:of\s+)?(?:(?:the|this|your|a)\s+)?(?:public\s+)?feedback\b|\bfeedback\s+(?:endpoint|wall|api|test|check|sink)\b/i,
  /\b(?:benign|smoke|canary)\s+(?:[\w-]+\s+)?(?:tests?|testing|probes?|payloads?)\b/i,
  /\b(?:baseline|dummy|filler|sample|control)\s+(?:control|comment|feedback|entry|submission|message|payload|text|sentence|valid)\b|\bvalid\s+comment\b/i,
  // filler: Greek letters in a row, placeholder text, "a plain sentence", a few keys held down
  /\b(?:alpha|beta|gamma|delta|epsilon|zeta|eta|theta|iota|kappa|lambda|omicron|sigma|upsilon|omega)(?:[\s,;/-]+(?:alpha|beta|gamma|delta|epsilon|zeta|eta|theta|iota|kappa|lambda|omicron|sigma|upsilon|omega)\b){2,}/i,
  /\blorem\s+ipsum\b|\bquick\s+brown\s+fox\b/i,
  /\bplain\s+(?:(?:protocol|test)\s+)?(?:sentence|comment|test|note)\b|\bplain\s+words?\s+(?:only|here)\b|\bnormal\s+(?:words|sentence|feedback\s+sentence)\b/i,
  /\b([a-z])\1{3,}([a-z])\2{3,}\b/i,
  // code: statements in a block, a function as a contract or a script declares one
  /\{[^{}]{0,200};[^{}]{0,200}\}/,
  /\bfunction\s+[\w$]+\s*\([^)]{0,200}\)\s*(?:external|public|internal|private|view|pure|payable|returns|override|virtual|\{|=>)/i,
  /\bpragma\s+solidity\b/i,
  // markup: a tag closed by its pair ("<b>bold</b>"), where a lone one ("<form>") may be a bug report's
  /<([a-z][a-z0-9]*)\b[^<>]*>[^<>]*<\/\1\s*>/i,
];

// A Unix time from about when it was sent, in seconds (10 digits) or ms (13): a script's marker to find
// its own posts again ("check 1797385100"). Within 30 days either way: an amount, a block number or an
// id hardly ever is one
const TIME_MARKER_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

const hasTimeMarker = (plain: string, at: number) =>
  (plain.match(/\d+/g) ?? []).some((digits) => {
    const ms = digits.length === 10 ? Number(digits) * 1000 : digits.length === 13 ? Number(digits) : NaN;

    return Math.abs(ms - at) <= TIME_MARKER_WINDOW_MS;
  });

const URL_PATTERN = /\b(?:https?:\/\/|www\.)[^\s<>"']+/gi;
// where a bug report's links go: block explorers, the app's own pages, Safe, Tenderly, GitHub...
const KNOWN_LINK_HOST =
  /(?:^|\.)(?:etherscan\.io|basescan\.org|arbiscan\.io|blockscout\.com|routescan\.io|tenderly\.co|monolith\.market|inverse\.finance|safe\.global|github\.com|debank\.com|yearn\.fi|defillama\.com)$/i;

const isUnknownLink = (link: string) => {
  try {
    return !KNOWN_LINK_HOST.test(new URL(/^www\./i.test(link) ? `https://${link}` : link).hostname);
  } catch {
    return true;
  }
};

// A key held down: one letter, emoji or other symbol 25 times or more in a row, and hardly anything else.
// Digits and punctuation don't count ("1000000...", "Loading.....", "!!!!"), nor a 0x hex value
// (the zero address, revert data)
const isKeyHeldDown = (plain: string) => {
  const text = plain.replace(/\b0x[0-9a-f]+/gi, "").replace(/\s+/g, "");
  const run = /([\p{L}\p{So}])\1{24,}/u.exec(text);

  return !!run && text.length - run[0].length < 10;
};

/**
 * Whether a text is obvious spam: an injection attempt, a probe of the form (PROBE_PATTERNS, a time
 * marker from about `at`, when it's sent), a flood of links, a key held down
 */
export const isLikelySpam = (text: unknown, at = Date.now()) => {
  if (typeof text !== "string" || !text) return false;
  // full-width brackets and the like, read as their plain forms
  const plain = cleanFeedbackText(text).normalize("NFKC");
  const unknownLinks = (plain.match(URL_PATTERN) ?? []).filter(isUnknownLink);

  return (
    SPAM_PATTERNS.some((pattern) => pattern.test(plain)) ||
    PROBE_PATTERNS.some((pattern) => pattern.test(plain)) ||
    unknownLinks.length >= 3 ||
    isKeyHeldDown(plain) ||
    hasTimeMarker(plain, at)
  );
};

/**
 * A placeholder address, which can't be a sender's wallet: one digit 16 times or more in a row
 * (0x0000...0000, 0x0000...0001, 0x0000...dEaD, the precompiles, 0xffff...ffff, 0xeeee...eeee), or 4
 * different digits at most (0xdeaddead...). A real address is random: 16 in a row is about a 1 in 10^16
 * chance, beyond even the addresses mined for their leading zeros.
 */
export const isPlaceholderAddress = (address: unknown) => {
  if (typeof address !== "string" || !/^0x[0-9a-f]{40}$/i.test(address)) return false;
  const digits = address.slice(2).toLowerCase();

  return /(.)\1{15}/.test(digits) || new Set(digits).size <= 4;
};

// The protocol's own contracts, which can't be a sender's wallet: a probe sends a market as its own
const isProtocolContract = (address: unknown) =>
  typeof address === "string" && EXIT_FEEDBACK_MARKETS.some((m) => m.address === address.toLowerCase());

/**
 * Whether a feedback is obvious spam: its text or its page (isLikelySpam, as of when it was sent), or its
 * wallet a placeholder or one of the protocol's markets
 */
export const isLikelySpamFeedback = (feedback: {
  text?: unknown;
  path?: unknown;
  account?: unknown;
  createdAt?: unknown;
}) => {
  const at = typeof feedback.createdAt === "number" ? feedback.createdAt : Date.now();

  return (
    isLikelySpam(feedback.text, at) ||
    isLikelySpam(feedback.path, at) ||
    isPlaceholderAddress(feedback.account) ||
    isProtocolContract(feedback.account)
  );
};

export type FeedbackFilter = "spam" | "unsigned";

/**
 * Why a stored feedback is left out of the list, if it is: obvious spam (isLikelySpamFeedback, by the
 * patterns as they are now), or one the app doesn't send (the Feedback tab sends a network only with its
 * wallet), or an exit answer not checked as its wallet's (verified), which /api/feedback doesn't store
 */
export const getFeedbackFilter = (entry: FeedbackEntry): FeedbackFilter | undefined => {
  if (isLikelySpamFeedback(entry) || (entry.kind !== "exit" && entry.chainId !== undefined && !entry.account)) {
    return "spam";
  }
  if (entry.kind === "exit" && entry.verified !== true) return "unsigned";

  return undefined;
};
