import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["mysql2"],
  // Hosts allowed to load the dev server besides localhost (add an ngrok host here to test Telegram Login).
  allowedDevOrigins: [],
  // The dev-tools badge sits bottom-left so it doesn't cover the support button (dev only).
  devIndicators: { position: "bottom-left" },
  // Mentorship lives on Swing Trading Lab now; old links to /mentorship (and /mentorship#…) go there.
  async redirects() {
    return [
      { source: "/mentorship", destination: "https://swingtradinglab.com/", permanent: false },
      { source: "/about", destination: "/", permanent: false }, // the About page was removed
    ];
  },
};

export default nextConfig;
