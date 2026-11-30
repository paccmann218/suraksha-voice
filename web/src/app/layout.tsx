import "@fontsource/instrument-sans/400.css";
import "@fontsource/instrument-sans/500.css";
import "@fontsource/instrument-sans/600.css";
import "@fontsource/instrument-sans/700.css";
import "@fontsource/syne/700.css";
import "@fontsource/syne/800.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "@fontsource/noto-sans-devanagari/400.css";
import "@fontsource/noto-sans-devanagari/600.css";
import type { Metadata, Viewport } from "next";
import { VoiceDock } from "@/components/voice/VoiceDock";
import { VoiceProvider } from "@/components/voice/VoiceProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "Suraksha — health check-ins and help, by voice",
  description:
    "A voice agent for elders living alone: she speaks, it fills the daily health form, calls family, and gets help when something is wrong. Speech by Wispr Flow.",
  applicationName: "Suraksha",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#f7f3ea",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="has-dock">
        <VoiceProvider>
          {children}
          <VoiceDock />
        </VoiceProvider>
      </body>
    </html>
  );
}
