import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { config } from "../config.js";
import type { JsonRequest, LlmProvider } from "./types.js";

/** Gemini provider: JSON mode with the zod schema as responseJsonSchema, validated with zod. */
export class GeminiProvider implements LlmProvider {
  readonly name = "gemini" as const;
  readonly model = config.geminiModel;
  private ai: GoogleGenAI;

  constructor(apiKey: string) {
    this.ai = new GoogleGenAI({ apiKey });
  }

  async generateJson<T>(req: JsonRequest<T>): Promise<T> {
    const { $schema: _ignored, ...jsonSchema } = z.toJSONSchema(req.schema) as Record<string, unknown>;
    const response = await this.ai.models.generateContent({
      model: this.model,
      contents: req.messages.map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      })),
      config: {
        systemInstruction: req.system,
        responseMimeType: "application/json",
        responseJsonSchema: jsonSchema,
        temperature: 0.4,
        thinkingConfig: { thinkingBudget: 0 },
      },
    });
    const text = response.text ?? "";
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error(`Gemini returned non-JSON for ${req.label}: ${text.slice(0, 120)}`);
    }
    return req.schema.parse(json);
  }
}
