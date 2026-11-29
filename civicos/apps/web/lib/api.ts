import { createClient } from "./supabase/server";

/**
 * Client for the CivicOS API (apps/api, on Render). Calls carry the signed-in user's own Supabase access token, which
 * the API verifies and applies to every database query, so Row Level Security still decides what the user can see.
 * Without CIVICOS_API_URL (VITE_API_URL) the web app falls back to its built-in keyword retrieval.
 */
export function apiConfigured(): boolean {
  return Boolean(process.env.CIVICOS_API_URL);
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

const UNREACHABLE =
  "The CivicOS API could not be reached. It sleeps when idle on the free plan and takes about a minute to wake up; try again shortly.";

async function request<T>(method: string, path: string, body: unknown, token: string | null, timeoutMs: number): Promise<T> {
  if (!apiConfigured()) throw new ApiError("The CivicOS API is not configured (VITE_API_URL).", 503);
  const base = process.env.CIVICOS_API_URL!.replace(/\/+$/, "");
  let res: Response;
  try {
    res = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new ApiError(UNREACHABLE, 503);
  }
  const json = (await res.json().catch(() => null)) as { detail?: unknown } | null;
  if (!res.ok) {
    const d = json?.detail;
    // FastAPI validation errors arrive as a list of {msg}
    const detail = typeof d === "string" ? d
      : Array.isArray(d) && typeof d[0]?.msg === "string" ? String(d[0].msg).replace(/^Value error, /, "")
      : `The CivicOS API returned an error (${res.status}).`;
    throw new ApiError(detail, res.status);
  }
  return json as T;
}

/** POST as the signed-in user. */
export async function callApi<T>(path: string, body?: unknown, timeoutMs = 120_000): Promise<T> {
  const supabase = await createClient();
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new ApiError("Sign in again.", 401);
  return request<T>("POST", path, body, session.access_token, timeoutMs);
}

/** Endpoints that need no sign-in: registration, resident sign-up, live weather and air quality. */
export function publicApi<T>(method: "GET" | "POST", path: string, body?: unknown, timeoutMs = 90_000): Promise<T> {
  return request<T>(method, path, body, null, timeoutMs);
}

/** GET as the signed-in user (live traffic). */
export async function getApi<T>(path: string, timeoutMs = 90_000): Promise<T> {
  const supabase = await createClient();
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new ApiError("Sign in again.", 401);
  return request<T>("GET", path, undefined, session.access_token, timeoutMs);
}

/** Absolute URL of an API path (map tile templates). */
export function apiUrl(path: string): string {
  return `${(process.env.CIVICOS_API_URL ?? "").replace(/\/+$/, "")}${path}`;
}
