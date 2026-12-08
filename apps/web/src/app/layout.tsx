import type { Metadata, Viewport } from "next";
import { Geist_Mono, Inter, Newsreader } from "next/font/google";
import type { ReactNode } from "react";
import { AppProviders } from "@/components/chrome/AppProviders";
import { InlineScript } from "@/components/chrome/InlineScript";
import { SimulationBanner } from "@/components/chrome/SimulationBanner";
import { DemoBanner } from "@/components/session/DemoBanner";
import { THEME_BOOT_SCRIPT } from "@/lib/theme-boot";
import "./globals.css";

const newsreader = Newsreader({
  subsets: ["latin"],
  style: ["normal", "italic"],
  axes: ["opsz"],
  variable: "--font-newsreader",
  display: "swap",
});

/* UI sans (design.pen f-sans): Inter since the daily-use typography pass (was Inter Tight). */
const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "Before — Which comes first?", template: "%s · Before" },
  description:
    "Bet on which of two prices a coin hits first. See the chance and exactly what you get back either way before you bet. Built on Phoenix perps; try it in demo mode on live prices.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ECEBE7" },
    { media: "(prefers-color-scheme: dark)", color: "#121211" },
  ],
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${newsreader.variable} ${inter.variable} ${geistMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        {/* Applies a stored light/dark choice before first paint (no theme flash). */}
        {/* suppressHydrationWarning: browser extensions (e.g. popup blockers) rewrite inline head scripts. */}
        <InlineScript html={THEME_BOOT_SCRIPT} />
      </head>
      <body className="min-h-dvh bg-canvas text-ink">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-ink focus:px-4 focus:py-2 focus:text-on-ink"
        >
          Skip to content
        </a>
        <AppProviders>
          <SimulationBanner />
          <DemoBanner />
          {children}
        </AppProviders>
      </body>
    </html>
  );
}
