/**
 * Fonts for the OG share card (next/og, Satori: ttf/otf/woff only). Newsreader (the site's serif)
 * is fetched once per server instance from Google Fonts as TTF; any failure falls back to the
 * default font bundled with next/og, so the image always renders. No user data is sent.
 */

export interface OgFont {
  name: string;
  data: ArrayBuffer;
  weight: 300 | 400 | 500;
  style: "normal" | "italic";
}

// Newsreader is requested as the static opsz 24 instance: its widths match design.pen 16 / 16b
// ("SOL touched $70" at 64 px ≈ 431 px; the default opsz 16 instance set the headlines ~5 % wider).
const SPECS = [
  { css: "https://fonts.googleapis.com/css2?family=Newsreader:opsz,wght@24,400", style: "normal" },
  { css: "https://fonts.googleapis.com/css2?family=Newsreader:ital,opsz,wght@1,24,400", style: "italic" },
  // Mockup 16/16b: wordmark 500, "before" light italic, mono figures, sans tagline.
  { css: "https://fonts.googleapis.com/css2?family=Newsreader:opsz,wght@24,500", style: "normal", weight: 500 },
  { css: "https://fonts.googleapis.com/css2?family=Newsreader:ital,opsz,wght@1,24,300", style: "italic", weight: 300 },
  { css: "https://fonts.googleapis.com/css2?family=Geist+Mono:wght@400", style: "normal", name: "Geist Mono" },
  { css: "https://fonts.googleapis.com/css2?family=Inter:wght@400", style: "normal", weight: 400, name: "Inter" },
  { css: "https://fonts.googleapis.com/css2?family=Inter:wght@500", style: "normal", weight: 500, name: "Inter" },
] as const satisfies readonly { css: string; style: "normal" | "italic"; weight?: 300 | 400 | 500; name?: string }[];

let cached: Promise<OgFont[]> | null = null;

/** First font file URL in a Google Fonts stylesheet (TTF when the user agent is not a browser). */
export function fontUrlFromCss(css: string): string | null {
  const m = /src:\s*url\((https:\/\/[^)]+)\)\s*format\('(?:truetype|opentype|woff)'\)/.exec(css);
  return m?.[1] ?? null;
}

async function fetchFont(cssUrl: string, timeoutMs: number): Promise<ArrayBuffer | null> {
  try {
    const css = await fetch(cssUrl, { signal: AbortSignal.timeout(timeoutMs) }).then((r) => (r.ok ? r.text() : ""));
    const url = fontUrlFromCss(css);
    if (!url) return null;
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    return res.ok ? await res.arrayBuffer() : null;
  } catch {
    return null;
  }
}

/** Serif fonts for the card, or [] (default font) when they can't be loaded. */
export function ogFonts(timeoutMs = 2500): Promise<OgFont[]> {
  cached ??= Promise.all(SPECS.map((s) => fetchFont(s.css, timeoutMs))).then((files) => {
    const fonts: OgFont[] = [];
    files.forEach((data, i) => {
      const spec: { style: "normal" | "italic"; weight?: 300 | 400 | 500; name?: string } = SPECS[i]!;
      if (data) fonts.push({ name: spec.name ?? "Newsreader", data, weight: spec.weight ?? 400, style: spec.style });
    });
    // Retry on a later request if nothing loaded (e.g. offline dev).
    if (fonts.length === 0) cached = null;
    return fonts;
  });
  return cached;
}
