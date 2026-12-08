import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Frame } from "./Frame";

export const metadata: Metadata = { title: "Viewport (dev)", robots: { index: false } };

function one(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

function clampInt(v: string | undefined, min: number, max: number, fallback: number): number {
  const n = Number.parseInt(v ?? "", 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

/**
 * Development only (404 in production): renders a route of this app in an iframe of a given size,
 * to check phone layouts against the 390 × 844 mockup frames.
 *
 *   /dev/viewport?path=/markets&w=390&h=844
 *
 * next.config.ts allows same-origin framing in development only.
 */
export default async function ViewportPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const sp = await searchParams;
  const raw = one(sp["path"]) ?? "/";
  // Same-origin paths only.
  const path = raw.startsWith("/") && !raw.startsWith("//") ? raw : "/";
  const w = clampInt(one(sp["w"]), 280, 2560, 390);
  const h = clampInt(one(sp["h"]), 400, 2000, 844);
  return (
    // The frame sits at the window's top-left corner (0, 0) so screenshots crop predictably.
    <div className="fixed inset-0 z-[100] flex items-start gap-4 overflow-auto bg-[#d6d4cd]">
      <Frame path={path} w={w} h={h} />
      <p className="pt-3 font-mono text-[12px] text-[#5e5d58]">
        {path} · {w}×{h}
      </p>
    </div>
  );
}
