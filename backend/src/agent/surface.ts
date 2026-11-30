/** What the browser tells the agent about the page in front of her. */
export interface SurfaceField {
  id: string;
  label: string;
  type: "choice" | "number" | "text";
  options?: string[];
  min?: number;
  max?: number;
  value?: string | number | null;
}

export interface SurfaceAction {
  id: string;
  label: string;
  hint?: string;
}

export interface Surface {
  route: string;
  title: string;
  summary?: string;
  fields?: SurfaceField[];
  actions?: SurfaceAction[];
}

/** Things the browser does on the agent's behalf (visibly). */
export type UiAction =
  | { type: "navigate"; route: string }
  | { type: "set_field"; id: string; value: string | number }
  | { type: "click"; id: string };

/** Things the server did. */
export type Effect =
  | { type: "sos_started"; session_id: string }
  | { type: "checkin_started" }
  | { type: "checkin_updated"; changed: string[] }
  | { type: "checkin_submitted"; risk: string }
  | { type: "call"; contact_id: string; contact_name: string; ok: boolean; simulated: boolean; detail: string }
  | { type: "message"; contact_id: string; contact_name: string; ok: boolean; simulated: boolean; detail: string };

export interface AgentReply {
  say: string;
  language: string;
  ui_actions: UiAction[];
  effects: Effect[];
  /** Which brain answered: the safety floor, a basic command, or the AI. */
  handled_by: "safety" | "sos" | "checkin" | "navigator" | "basic";
  /**
   * false when the page itself speaks this reply from its live socket
   * (the SOS and check-in pages speak every assistant line, including ones
   * that come from the watch or from the escalation chain).
   */
  speak: boolean;
  notice?: string;
}

export const ROUTES: Record<string, string> = {
  "/": "Home / about Suraksha",
  "/checkin": "Today's health check-in form (medicines, symptoms, readings)",
  "/doctor": "Family & doctor dashboard: trends, adherence, alerts",
  "/sos": "Emergency: help button, fall detection, live talk",
  "/command": "Live emergency timeline for family",
  "/profile": "Her profile, medicines and family contacts",
};

export function sanitizeSurface(raw: unknown): Surface {
  const s = (raw ?? {}) as Partial<Surface>;
  const clip = (v: unknown, n: number) => String(v ?? "").slice(0, n);
  return {
    route: clip(s.route || "/", 80),
    title: clip(s.title, 120),
    summary: s.summary ? clip(s.summary, 2000) : undefined,
    fields: Array.isArray(s.fields)
      ? s.fields.slice(0, 60).map((f) => ({
          id: clip(f.id, 60),
          label: clip(f.label, 80),
          type: f.type === "number" || f.type === "text" ? f.type : "choice",
          options: Array.isArray(f.options) ? f.options.slice(0, 20).map((o) => clip(o, 40)) : undefined,
          min: typeof f.min === "number" ? f.min : undefined,
          max: typeof f.max === "number" ? f.max : undefined,
          value: typeof f.value === "number" || typeof f.value === "string" ? f.value : null,
        }))
      : [],
    actions: Array.isArray(s.actions)
      ? s.actions.slice(0, 30).map((a) => ({ id: clip(a.id, 60), label: clip(a.label, 80), hint: a.hint ? clip(a.hint, 120) : undefined }))
      : [],
  };
}

/** Drop any UI action that doesn't match the page or the known routes. */
export function validateUiAction(a: UiAction, surface: Surface): UiAction | null {
  if (a.type === "navigate") return ROUTES[a.route] ? a : null;
  if (a.type === "click") return surface.actions?.some((x) => x.id === a.id) ? a : null;
  const field = surface.fields?.find((f) => f.id === a.id);
  if (!field) return null;
  if (field.type === "choice") {
    const v = String(a.value);
    const hit = field.options?.find((o) => o.toLowerCase() === v.toLowerCase());
    return hit ? { type: "set_field", id: a.id, value: hit } : null;
  }
  if (field.type === "number") {
    const n = Number(a.value);
    if (!Number.isFinite(n)) return null;
    if (field.min !== undefined && n < field.min) return null;
    if (field.max !== undefined && n > field.max) return null;
    return { type: "set_field", id: a.id, value: n };
  }
  const text = String(a.value).trim();
  return text ? { type: "set_field", id: a.id, value: text.slice(0, 500) } : null;
}
