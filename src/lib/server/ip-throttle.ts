import { createHmac, randomBytes } from "node:crypto";

import type { WrappedNodeRedisClient } from "handy-redis";

/*
 * Limits per IP address that keep nothing tying an IP to a sender, nor to what it sent. An IP only picks
 * a bucket for the UTC day (IpThrottle.bucket): an HMAC of the IP and of what it's counted for, keyed
 * with a salt drawn at random for that day, cut to 20 bits, so that about 4,000 IPv4 addresses share
 * each bucket: even with the salt, a bucket can't be told back to its IP. A limit's keys hold no time
 * (all of a day's expire at its end), no wallet and nothing of what was sent, and the salt expires with
 * them: after the day, nothing is left. Monolith's (monolith-ui), its own keys.
 */

// the day's salt, drawn by its first request (SET NX: one for all)
const getSaltKey = (day: string) => `firm-ip-salt-v1-${day}`;
// 20 bits: the 2^32 IPv4 addresses over 2^20 buckets, 4,096 in each
const BUCKET_HEX_LENGTH = 5;

/** The UTC day of a time, as a key's part (2026-12-21), and when it ends, in ms */
export const getUtcDay = (now: number) => {
  const date = new Date(now);

  return {
    day: date.toISOString().slice(0, 10),
    endsAt: Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1),
  };
};

// An IPv4's 4 numbers, if it is one
const parseIpv4 = (ip: string) => {
  if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(ip)) return undefined;
  const numbers = ip.split(".").map(Number);

  return numbers.every((n) => n <= 255) ? numbers : undefined;
};

// An IPv6's 8 groups, as hex without leading zeros, if it is one (with "::", or ending in an IPv4)
const parseIpv6 = (ip: string) => {
  let text = ip.toLowerCase();
  const ipv4 = /(?:^|:)(\d{1,3}(?:\.\d{1,3}){3})$/.exec(text);

  if (ipv4) {
    const n = parseIpv4(ipv4[1]);

    if (!n) return undefined;
    text = `${text.slice(0, text.length - ipv4[1].length)}${((n[0] << 8) | n[1]).toString(16)}:${((n[2] << 8) | n[3]).toString(16)}`;
  }
  const halves = text.split("::");

  if (halves.length > 2) return undefined;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;

  // "::" stands for one zero group at least
  if (halves.length === 1 ? missing !== 0 : missing < 1) return undefined;
  const groups = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill("0"), ...tail];

  return groups.every((g) => /^[0-9a-f]{1,4}$/.test(g)) ? groups.map((g) => parseInt(g, 16).toString(16)) : undefined;
};

/**
 * An IP as it's counted: an IPv4 as it is, an IPv6 as its /64 (a subscriber's, who can use any address
 * in it), an IPv4 mapped in an IPv6 as that IPv4. Undefined if it's neither
 */
export const normalizeIp = (ip: string) => {
  const ipv4 = parseIpv4(ip);

  if (ipv4) return ipv4.join(".");
  // brackets, a port, a zone: dropped
  const groups = parseIpv6(ip.replace(/^\[([^\]]*)\](?::\d+)?$/, "$1").split("%")[0]);

  if (!groups) return undefined;
  if (groups.slice(0, 5).every((g) => g === "0") && groups[5] === "ffff") {
    const [high, low] = [parseInt(groups[6], 16), parseInt(groups[7], 16)];

    return [high >> 8, high & 255, low >> 8, low & 255].join(".");
  }

  return `${groups.slice(0, 4).join(":")}::/64`;
};

/**
 * A request's IP as it's counted (normalizeIp), from the header Vercel sets from the connection
 * (x-real-ip, the same as its x-forwarded-for, which it overwrites: a client can't send its own).
 * Undefined without one, e.g. outside Vercel
 */
export const getRequestIp = (request: Request) => {
  const raw = (request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0])?.trim();

  return raw ? (normalizeIp(raw) ?? raw.toLowerCase().slice(0, 64)) : undefined;
};

export type IpThrottle = {
  // the day, for its keys' names, and when they expire (ms)
  day: string;
  endsAt: number;
  // the IP's bucket for what it's counted for (`scope`), that day: 5 hex digits
  bucket: (scope: string) => string;
};

/** An IP's buckets on the UTC day of `now`, the day's salt drawn by its first request; undefined without an IP */
export const getIpThrottle = async (
  redis: WrappedNodeRedisClient,
  ip: string | undefined,
  now: number,
): Promise<IpThrottle | undefined> => {
  if (!ip) return undefined;
  const { day, endsAt } = getUtcDay(now);
  const key = getSaltKey(day);
  let salt = await redis.get(key);

  if (!salt) {
    const drawn = randomBytes(32).toString("hex");

    // another request may draw it at the same time: the first one set is the day's
    await redis.set(key, drawn, ["PX", Math.max(1, endsAt - now)], "NX");
    salt = (await redis.get(key)) ?? drawn;
  }
  const daySalt = salt;

  return {
    day,
    endsAt,
    bucket: (scope) =>
      createHmac("sha256", daySalt).update(`${scope}\n${ip}`).digest("hex").slice(0, BUCKET_HEX_LENGTH),
  };
};
