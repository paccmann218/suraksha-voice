import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { config } from "../config.js";
import { type JsonRequest, type LlmProvider, LlmRefusal } from "./types.js";

/**
 * Claude provider. Structured outputs (zod schema) so every reply parses;
 * low effort because these are short, latency-sensitive voice turns.
 * Server-side refusal fallback is enabled so a declined turn is re-run instead
 * of leaving the patient without an answer.
 */
export class AnthropicProvider implements LlmProvider {
  readonly name = "anthropic" as const;
  readonly model = config.anthropicModel;
  private client: Anthropic;

  constructor(apiKey: string) {
    this.client = new Anthropic({ apiKey, maxRetries: 2, timeout: 45_000 });
  }

  async generateJson<T>(req: JsonRequest<T>): Promise<T> {
    const message = await this.client.beta.messages.parse({
      model: this.model,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: req.system,
      messages: req.messages.map((m) => ({ role: m.role, content: m.content })),
      output_config: { format: betaZodOutputFormat(req.schema), effort: config.anthropicEffort },
    });

    if (message.stop_reason === "refusal") {
      throw new LlmRefusal(`Claude declined the ${req.label} turn`);
    }
    const parsed = message.parsed_output;
    if (parsed === null || parsed === undefined) {
      throw new Error(`Claude returned no parseable JSON for ${req.label} (stop_reason=${message.stop_reason})`);
    }
    return parsed as T;
  }
}
