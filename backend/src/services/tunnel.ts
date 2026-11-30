import { config } from "../config.js";

/**
 * Optional ngrok tunnel (NGROK_AUTHTOKEN) so Twilio can reach the webhooks.
 * Loaded lazily and fails soft: the app never depends on it to start.
 */
export async function startTunnel(): Promise<string | null> {
  if (config.publicUrl) {
    console.log(`[tunnel] PUBLIC_URL=${config.publicUrl}`);
    return config.publicUrl;
  }
  if (!config.ngrokAuthtoken) return null;
  try {
    const ngrok = (await import("@ngrok/ngrok")).default;
    const listener = await ngrok.forward({ addr: config.port, authtoken: config.ngrokAuthtoken });
    const url = listener.url()?.replace(/\/$/, "");
    if (!url) return null;
    config.publicUrl = url;
    console.log(`[tunnel] ngrok up · ${url}`);
    return url;
  } catch (err) {
    console.error(`[tunnel] ngrok unavailable: ${(err as Error).message}`);
    return null;
  }
}
