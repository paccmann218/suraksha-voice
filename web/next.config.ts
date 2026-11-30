import type { NextConfig } from "next";

/**
 * Docker (default): a small standalone server (`node server.js`).
 * Amplify Hosting: NEXT_OUTPUT=export builds plain static files into out/ —
 * every page is client-rendered and talks to the API at NEXT_PUBLIC_API_ORIGIN.
 */
const exportStatic = process.env.NEXT_OUTPUT === "export";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  output: exportStatic ? "export" : "standalone",
  ...(exportStatic ? { trailingSlash: true, images: { unoptimized: true } } : {}),
  experimental: {
    optimizePackageImports: ["framer-motion"],
  },
};

export default nextConfig;
