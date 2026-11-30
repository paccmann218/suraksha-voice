import { config, env, type LlmProviderName } from "../config.js";
import { AnthropicProvider } from "./anthropic.js";
import { GeminiProvider } from "./gemini.js";
import { type JsonRequest, type LlmProvider, LlmNotConfigured } from "./types.js";

export * from "./types.js";

function key(name: LlmProviderName): string {
  return env(name === "gemini" ? "GEMINI_API_KEY" : "ANTHROPIC_API_KEY");
}

function pickProvider(): LlmProviderName | null {
  if (config.llmProvider === "gemini" || config.llmProvider === "anthropic") {
    return key(config.llmProvider) ? config.llmProvider : null;
  }
  if (key("anthropic")) return "anthropic";
  if (key("gemini")) return "gemini";
  return null;
}

let cached: LlmProvider | null | undefined;

export function getLlm(): LlmProvider | null {
  if (cached !== undefined) return cached;
  const name = pickProvider();
  cached = name === "anthropic" ? new AnthropicProvider(key(name)) : name === "gemini" ? new GeminiProvider(key(name)) : null;
  if (cached) console.log(`[llm] provider=${cached.name} model=${cached.model}`);
  else console.warn("[llm] no GEMINI_API_KEY / ANTHROPIC_API_KEY — AI turns disabled (basic commands only)");
  return cached;
}

export function llmStatus(): { configured: boolean; provider: LlmProviderName | null; model: string | null } {
  const llm = getLlm();
  return { configured: Boolean(llm), provider: llm?.name ?? null, model: llm?.model ?? null };
}

/** One structured JSON turn with a single retry on a malformed/failed reply. */
export async function generateJson<T>(req: JsonRequest<T>): Promise<T> {
  const llm = getLlm();
  if (!llm) throw new LlmNotConfigured();
  const started = Date.now();
  try {
    const out = await llm.generateJson(req);
    console.log(`[llm] ${req.label} ok in ${Date.now() - started}ms`);
    return out;
  } catch (err) {
    if ((err as { code?: string }).code === "llm_refused") throw err;
    console.warn(`[llm] ${req.label} failed once (${(err as Error).message}) — retrying`);
    return llm.generateJson(req);
  }
}

/** For tests. */
export function resetLlmCache(): void {
  cached = undefined;
}
