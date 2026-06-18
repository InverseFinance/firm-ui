// Thin client for the Inverse Finance public API. No local API routes — everything
// is served by https://www.inverse.finance/api (configurable via env), reached
// through a same-origin rewrite (/api/inverse/* → upstream) because some upstream
// endpoints don't send CORS headers. See next.config.ts.

export const API_BASE = "/api/inverse";

// Absolute upstream base — used for POSTs that must hit the real API directly
// (the /api/inverse rewrite is read-only/GET-oriented).
export const INVERSE_API_URL =
  process.env.NEXT_PUBLIC_INVERSE_API_URL || "https://www.inverse.finance/api";

/**
 * POST JSON to the Inverse API at NEXT_PUBLIC_INVERSE_API_URL and return the
 * parsed body regardless of HTTP status (the API returns `{status,message}`
 * with 400 for validation errors, which callers need to read).
 */
export async function apiPost<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${INVERSE_API_URL}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(body),
  });
  return (await res.json()) as T;
}

/** PUT JSON to the Inverse API (same direct-upstream behaviour as apiPost). */
export async function apiPut<T>(path: string, body: unknown): Promise<T> {
  // const res = await fetch(`${INVERSE_API_URL}${path}`, {
  const res = await fetch(`${INVERSE_API_URL}${path}`, {
    method: "PUT",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(body),
  });
  return (await res.json()) as T;
}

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
