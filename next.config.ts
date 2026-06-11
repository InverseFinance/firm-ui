import type { NextConfig } from "next";

const INVERSE_API = process.env.NEXT_PUBLIC_INVERSE_API_URL || "https://www.inverse.finance/api";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Some inverse.finance API endpoints (e.g. /dbr, /dola-price) don't send CORS
  // headers, so the browser can't call them cross-origin. Proxy everything
  // through the Next server instead — the upstream stays the Inverse API.
  async rewrites() {
    return [{ source: "/api/inverse/:path*", destination: `${INVERSE_API}/:path*` }];
  },
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "assets.coingecko.com" },
      { protocol: "https", hostname: "cdn.jsdelivr.net" },
      { protocol: "https", hostname: "inverse.finance" },
      { protocol: "https", hostname: "www.inverse.finance" },
    ],
  },
};

export default nextConfig;
