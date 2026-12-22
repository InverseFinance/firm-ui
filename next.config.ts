import type { NextConfig } from "next";

const INVERSE_API = process.env.NEXT_PUBLIC_INVERSE_API_URL || "https://www.inverse.finance/api";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  typescript: {
    ignoreBuildErrors: true,
  },
  // nothing renders next/image (every image is a plain <img>), so the image optimizer and its
  // /_next/image endpoint are turned off: several recent Next.js advisories went through them
  images: {
    unoptimized: true,
  },
  // no agent files: next dev would otherwise keep an AGENTS.md of instructions for AI coding agents
  // in the repo, and next build would check npm and print upgrade reminders meant for them
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  },
  // Some inverse.finance API endpoints (e.g. /dbr, /dola-price) don't send CORS
  // headers, so the browser can't call them cross-origin. Proxy everything
  // through the Next server instead — the upstream stays the Inverse API.
  async rewrites() {
    return [
      { source: "/api/inverse/:path*", destination: `${INVERSE_API}/:path*` },
      // Aave v3 GraphQL (used by the landing rate-race chart for historical
      // variable borrow APY) — proxied same-origin to avoid CORS on the POST.
      { source: "/api/aave/:path*", destination: "https://api.v3.aave.com/:path*" },
      // Merkl v4 (borrow-incentive campaigns + claimable rewards). It answers
      // with no Access-Control-Allow-Origin at all, so a direct browser call is
      // blocked — proxy it same-origin like the others.
      { source: "/api/merkl/:path*", destination: "https://api.merkl.xyz/:path*" },
      // StakeDAO's hub (merkle rewards some StakeDAO strategies pay depositors):
      // its CORS only lets StakeDAO's own sites and localhost in
      { source: "/api/stakedao/:path*", destination: "https://hub.stakedao.org/:path*" },
      // Safe{Wallet} reads a Safe App's manifest next to the URL it was given,
      // which may be any page: they all get the one in public/
      { source: "/:path+/manifest.json", destination: "/manifest.json" },
    ];
  },
  // the Safe App manifest is fetched from Safe{Wallet}'s origin, wherever it's read
  async headers() {
    return [
      {
        source: "/:path*/manifest.json",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Access-Control-Allow-Methods", value: "GET" },
          { key: "Access-Control-Allow-Headers", value: "X-Requested-With, content-type, Authorization" },
        ],
      },
    ];
  },
};

export default nextConfig;
