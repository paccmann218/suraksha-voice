import { afterEach, describe, expect, it, vi } from "vitest";
import { buildWisprContext, transcribe, WisprNotConfigured } from "../src/voice/wispr.js";

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.WISPR_API_KEY;
});

describe("Wispr Flow client", () => {
  it("refuses without a key", async () => {
    await expect(transcribe("UklGRg==")).rejects.toBeInstanceOf(WisprNotConfigured);
  });

  it("posts 16 kHz WAV with languages and page context", async () => {
    process.env.WISPR_API_KEY = "fl-test";
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ id: "1", text: "BP ki goli le li", detected_language: "hi", total_time: 412 }), { status: 200 })
    );
    vi.stubGlobal("fetch", fetchMock);
    const out = await transcribe("UklGRg==", { surfaceText: "Check-in form", dictionary: ["Amlodipine", "Rahul"], userFirstName: "Amma" });
    expect(out).toEqual({ text: "BP ki goli le li", detected_language: "hi", total_time_ms: 412 });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://platform-api.wisprflow.ai/api/v1/dash/api");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer fl-test");
    const body = JSON.parse(String(init.body));
    expect(body.audio).toBe("UklGRg==");
    expect(body.language).toEqual(["hi", "en"]);
    expect(body.context.dictionary_context).toEqual(["Amlodipine", "Rahul"]);
    expect(body.context.content_text).toBe("Check-in form");
    expect(body.context.app).toEqual({ name: "Suraksha", type: "ai" });
  });

  it("reports a bad key clearly", async () => {
    process.env.WISPR_API_KEY = "fl-bad";
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 401 })));
    await expect(transcribe("UklGRg==")).rejects.toMatchObject({ status: 401 });
  });

  it("keeps only the last six conversation turns", () => {
    const conversation = Array.from({ length: 10 }, (_, i) => ({ role: "user" as const, content: `t${i}` }));
    const ctx = buildWisprContext({ conversation }) as { conversation: { messages: unknown[] } };
    expect(ctx.conversation.messages).toHaveLength(6);
  });
});
