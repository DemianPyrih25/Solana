"use client";

import { Grain } from "@/components/ui/Grain";
import { GRAIN_FILLS, type GrainFillName } from "@/lib/grain-fills";

export function GrainGallery() {
  const names = Object.keys(GRAIN_FILLS) as GrainFillName[];
  return (
    <main className="page flex flex-wrap items-start gap-6 py-10">
      {names.map((n) => {
        const f = GRAIN_FILLS[n];
        const scale = Math.min(1, 440 / f.size[0]);
        return (
          <figure key={n} className="flex flex-col gap-2">
            <Grain fill={n} style={{ width: f.size[0] * scale, height: Math.max(8, f.size[1] * scale) }} />
            <figcaption className="t-mono-xs text-ink-2">
              {n} · {f.shader} · {f.size[0]}×{f.size[1]} · {f.nodes.join("/")}
            </figcaption>
          </figure>
        );
      })}
    </main>
  );
}
