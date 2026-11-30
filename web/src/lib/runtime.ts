/**
 * Where the API lives. In Docker the gateway serves the web app and the API
 * on one origin, so everything is same-origin. For `npm run dev` set
 * NEXT_PUBLIC_API_ORIGIN=http://localhost:3001.
 */
const ORIGIN = (process.env.NEXT_PUBLIC_API_ORIGIN ?? "").replace(/\/$/, "");

export function apiUrl(path: string): string {
  return `${ORIGIN}${path}`;
}

export function wsUrl(path: "/ws" | "/care"): string {
  if (ORIGIN) return ORIGIN.replace(/^http/, "ws") + path;
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}${path}`;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init?: { method?: string; body?: unknown; signal?: AbortSignal }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(apiUrl(path), {
      method: init?.method ?? (init?.body !== undefined ? "POST" : "GET"),
      headers: init?.body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: init?.signal,
    });
  } catch {
    throw new ApiError("Can't reach the Suraksha server.", "network", 0);
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
  if (!res.ok) throw new ApiError(data.message ?? `HTTP ${res.status}`, data.error ?? "error", res.status);
  return data as T;
}

export interface StatusInfo {
  wispr: { configured: boolean; mode: "rest" | "stream"; languages: string[] };
  llm: { configured: boolean; provider: string | null; model: string | null };
  twilio: { configured: boolean; voice: boolean; sms: boolean; whatsapp: boolean; public_url: boolean };
  escalation: { mode: "live" | "simulated"; ack_timeout_ms: number };
  fall_no_response_ms: number;
  phone_checkin: { ready: boolean; missing: string[] };
  speech_paths: string[];
}
