import type { Metadata, Viewport } from "next";
import { DM_Sans, Manrope } from "next/font/google";
import "./globals.css";
import { IconSprite } from "./icons";

const dmSans = DM_Sans({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-dm-sans", display: "swap" });
const manrope = Manrope({ subsets: ["latin"], weight: ["400", "500", "600", "700", "800"], variable: "--font-manrope", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(process.env.APP_URL ?? "http://localhost:3000"),
  title: "Dodoo — a little more love in every day",
  description: "Thoughtful care for every good dog, curious cat, and beloved companion.",
  applicationName: "Dodoo",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Dodoo", statusBarStyle: "default" }
};

export const viewport: Viewport = {
  themeColor: "#f2f7e7",
  width: "device-width",
  initialScale: 1
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" className={`${dmSans.variable} ${manrope.variable}`}><body><IconSprite />{children}</body></html>;
}
