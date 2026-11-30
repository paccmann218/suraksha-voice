import type { z } from "zod";

export interface LlmMessage {
  role: "user" | "assistant";
  content: string;
}

export interface JsonRequest<T> {
  schema: z.ZodType<T>;
  system: string;
  messages: LlmMessage[];
  /** Short label for logs, e.g. "navigator". */
  label: string;
}

export interface LlmProvider {
  readonly name: "gemini" | "anthropic";
  readonly model: string;
  generateJson<T>(req: JsonRequest<T>): Promise<T>;
}

export class LlmNotConfigured extends Error {
  readonly code = "llm_key_not_set";
  constructor() {
    super("AI key not set (GEMINI_API_KEY or ANTHROPIC_API_KEY).");
  }
}

export class LlmRefusal extends Error {
  readonly code = "llm_refused";
}
