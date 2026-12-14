import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const bricolage = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-bricolage", weight: ["500", "600", "700", "800"] });
const geist = Geist({ subsets: ["latin"], variable: "--font-geist" });
const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono" });

export const metadata: Metadata = {
  title: { default: "The Trader Circle · Trade Bitcoin & Gold with Yash Gupta", template: "%s · The Trader Circle" },
  description:
    "The Trader Circle by Yash Gupta, who has traded Bitcoin and Gold for 12+ years: the 5X Traders community, MTF indicators, exclusive videos, cashback and partner broker benefits.",
  icons: { icon: "/icon.svg" },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#ffffff" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${bricolage.variable} ${geist.variable} ${geistMono.variable}`}>
      {/* Extensions such as Grammarly add attributes to <body> before React loads; this ignores them on this tag only. */}
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
