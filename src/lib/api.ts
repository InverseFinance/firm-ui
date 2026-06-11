// Thin client for the Inverse Finance public API. No local API routes — everything
// is served by https://www.inverse.finance/api (configurable via env), reached
// through a same-origin rewrite (/api/inverse/* → upstream) because some upstream
// endpoints don't send CORS headers. See next.config.ts.

export const API_BASE = "/api/inverse";

export async function apiGet<T>(path: string, init?: RequestInit): Promise<T> {
  const url = path.startsWith("http") ? path : `${API_BASE}${path}`;
  const res = await fetch(url, {
    ...init,
    headers: { accept: "application/json", ...(init?.headers || {}) },
  });
  if (!res.ok) {
    throw new Error(`API ${res.status} for ${path}`);
  }
  return (await res.json()) as T;
}
