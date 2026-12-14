import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["mysql2"],
  // Hosts allowed to load the dev server besides localhost (add an ngrok host here to test Telegram Login).
  allowedDevOrigins: [],
  // The dev-tools badge sits bottom-left so it doesn't cover the support button (dev only).
  devIndicators: { position: "bottom-left" },
  async redirects() {
    return [
      { source: "/about", destination: "/", permanent: false }, // the About page was removed
    ];
  },
};

export default nextConfig;
