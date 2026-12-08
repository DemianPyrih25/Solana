/**
 * GET /api/og/:code[?theme=dark]: the 1200×630 share card for /b/:code (PLAN §5.2 F10, D11), drawn
 * from design.pen 16 "Share — OG / Blink card" (t8gRRR, dark l5Y7Gn) while the bet is live and 16b
 * "OG won card" (OJD4w, dark F3YZR) once it settled at a level. The painting (16) and the touch
 * fields (16b) are pre-rendered stills in public/art/og; the touch fields come from
 * scripts/render-og-touch.py (a port of the mockup's before-touch shader), one per touched line
 * (target / floor) × direction (target above / below the floor) × theme, so the path always ends
 * on the line the headline names, sage for the target and clay for the floor. Live figures replace the mockup's sample
 * ones; next to "back if right" the card also states "back if wrong" (allowed deviation 1).
 * Unknown codes get the generic Before card (still 200, so link previews never break).
 * Satori has no CSS variables, so the palette is spelled out here (light + dark tokens).
 *
 * Cost control: a card is ~700 KB and ~150 ms of CPU to draw, so nothing is drawn twice in a row.
 * The generic card (any code that is not a share code, or no such bet; always in dbMode "off") is
 * drawn once per theme and host and kept for the process; real cards sit in a small LRU (≤ 100,
 * for as long as their cache-control allows). Per-IP rate limited; CDN-cacheable (s-maxage).
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import type { ShareResponse } from "@/lib/api-types";
import { level, pct, usd, usdSigned } from "@/lib/format";
import { getDeps } from "@/server/deps";
import { requireRateLimit } from "@/server/guards";
import { handle } from "@/server/http";
import { ogFonts } from "@/server/og-fonts";
import { loadShare, SHARE_CODE_RE } from "@/server/share";
import { sampleShare } from "./sample";

const PALETTE = {
  light: {
    ink: "#161615",
    ink2: "#5E5D58",
    ink3: "#6B6A64",
    up: "#4E7A5D",
    down: "#B5654A",
    upSoft: "rgba(78,122,93,0.12)",
    downSoft: "rgba(181,101,74,0.12)",
    chip: "rgba(251,251,249,0.8)",
    /** The stake panel when the path runs under its numbers (floor-hit cards): near-solid so the figures stay clean. */
    panelSolid: "rgba(251,251,249,0.95)",
    pill: "rgba(251,251,249,0.9)",
    line: "rgba(22,22,21,0.09)",
    markBg: "#161615",
    markUp: "#8DB89A",
    markDown: "#E0937A",
    solid: "#161615",
    onSolid: "#F4F3EF",
    veil: "linear-gradient(90deg, rgba(236,235,231,0.9) 0%, rgba(236,235,231,0.7) 45%, rgba(236,235,231,0) 80%)",
    paper: "#ECEBE7",
  },
  dark: {
    ink: "#EDECE8",
    ink2: "#A6A49D",
    ink3: "#9A9892",
    up: "#8DB89A",
    down: "#E0937A",
    upSoft: "rgba(141,184,154,0.14)",
    downSoft: "rgba(224,147,122,0.14)",
    chip: "rgba(28,28,26,0.8)",
    panelSolid: "rgba(28,28,26,0.95)",
    pill: "rgba(28,28,26,0.9)",
    line: "rgba(237,236,232,0.1)",
    markBg: "#EDECE8",
    markUp: "#4E7A5D",
    markDown: "#B5654A",
    solid: "#EDECE8",
    onSolid: "#161615",
    veil: "linear-gradient(90deg, rgba(18,18,17,0.94) 0%, rgba(18,18,17,0.9) 62%, rgba(18,18,17,0.5) 82%, rgba(18,18,17,0) 100%)",
    paper: "#121211",
  },
} as const;
type Pal = (typeof PALETTE)["light"] | (typeof PALETTE)["dark"];

const SIZE = { width: 1200, height: 630 };

interface Faces {
  serif?: string;
  mono?: string;
  sans?: string;
  /** Newsreader light italic loaded (the mockup's "before"). */
  light: boolean;
}

/** Satori rejects undefined style values: only set a family that loaded. */
const ff = (family: string | undefined) => (family ? { fontFamily: family } : {});

const bgCache = new Map<string, Promise<string | null>>();
function background(name: string): Promise<string | null> {
  let p = bgCache.get(name);
  if (!p) {
    p = readFile(join(process.cwd(), "public/art/og", name))
      .then((b) => `data:image/jpeg;base64,${b.toString("base64")}`)
      .catch(() => null);
    bgCache.set(name, p);
  }
  return p;
}

/** Rendered cards: PNG bytes and how long they stay fresh (ms since epoch). */
interface Rendered {
  readonly png: ArrayBuffer;
  readonly cacheControl: string;
  readonly expiresAt: number;
}

/** Real share cards, newest last (LRU, at most CARD_CACHE_MAX). */
const CARD_CACHE_MAX = 100;
const cards = new Map<string, Rendered>();
/** The generic card per theme × host (a handful: the host comes from NEXT_PUBLIC_SITE_URL in production). */
const GENERIC_CACHE_MAX = 8;
const generic = new Map<string, Promise<ArrayBuffer>>();

const LIVE_CACHE = "public, max-age=60, s-maxage=300";
const SETTLED_CACHE = "public, max-age=3600, s-maxage=86400";
const GENERIC_CACHE = "public, max-age=3600, s-maxage=86400";

const png = (body: ArrayBuffer, cacheControl: string) =>
  new Response(body, { status: 200, headers: { "content-type": "image/png", "cache-control": cacheControl } });

export const GET = handle(async (request: Request, ctx: { params: Promise<{ code: string }> }) => {
  const deps = getDeps();
  requireRateLimit(request, deps.readLimiter, "og");
  const { code: rawCode } = await ctx.params;
  const url = new URL(request.url);
  const theme = url.searchParams.get("theme") === "dark" ? "dark" : "light";
  const host = siteHost(url);
  const code = rawCode.trim().toLowerCase();

  let share: ShareResponse | null = sampleShare(rawCode);
  if (!share && SHARE_CODE_RE.test(code) && deps.dbMode !== "off") {
    const key = `${code}|${theme}|${host}`;
    const hit = cards.get(key);
    if (hit && hit.expiresAt > deps.now()) return png(hit.png, hit.cacheControl);
    try {
      share = await loadShare(deps, code);
    } catch {
      share = null;
    }
    if (share) {
      const cacheControl = share.settled ? SETTLED_CACHE : LIVE_CACHE;
      const body = await draw(share, theme, host);
      cards.delete(key);
      cards.set(key, { png: body, cacheControl, expiresAt: deps.now() + (share.settled ? 3_600_000 : 60_000) });
      while (cards.size > CARD_CACHE_MAX) cards.delete(cards.keys().next().value!);
      return png(body, cacheControl);
    }
  }
  if (share) return png(await draw(share, theme, host), "no-store"); // dev sample cards: never cached

  // Anything else: the generic card, drawn once per theme and host.
  const gkey = `${theme}|${host}`;
  let g = generic.get(gkey);
  if (!g) {
    g = draw(null, theme, host);
    g.catch(() => generic.delete(gkey));
    generic.set(gkey, g);
    while (generic.size > GENERIC_CACHE_MAX) generic.delete(generic.keys().next().value!);
  }
  return png(await g, GENERIC_CACHE);
});

/** Draws one card (null: the generic Before card) to PNG bytes. */
async function draw(share: ShareResponse | null, theme: "light" | "dark", host: string): Promise<ArrayBuffer> {
  const c: Pal = PALETTE[theme];
  const fonts = await ogFonts();
  const names = new Set(fonts.map((f) => f.name));
  const faces: Faces = {
    ...(names.has("Newsreader") ? { serif: "Newsreader" } : {}),
    ...(names.has("Geist Mono") ? { mono: "Geist Mono" } : {}),
    ...(names.has("Inter") ? { sans: "Inter" } : {}),
    light: fonts.some((f) => f.name === "Newsreader" && f.weight === 300),
  };
  const touched = share?.settled ? touchedLevel(share) : null;
  const field = share && touched ? `touch-${touched === "target" ? "target" : "floor"}-${share.target >= share.stop ? "up" : "down"}-${theme}.jpg` : null;
  const bg = await background(field ?? `share-${theme}.jpg`);
  const card = !share ? (
    <GenericCard c={c} f={faces} host={host} />
  ) : share.settled ? (
    <SettledCard s={share} c={c} f={faces} host={host} touched={touched} />
  ) : (
    <LiveCard s={share} c={c} f={faces} host={host} />
  );
  const res = new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", background: c.paper, color: c.ink }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- Satori renders plain <img> */}
        {bg ? <img src={bg} width={1200} height={630} alt="" style={{ position: "absolute", left: 0, top: 0, width: 1200, height: 630, objectFit: "cover" }} /> : null}
        {/* The touch field (16b) carries its own light; the painting (16) gets the text veil. */}
        {field ? null : <div style={{ position: "absolute", left: 0, top: 0, width: 1200, height: 630, display: "flex", backgroundImage: c.veil }} />}
        {card}
      </div>
    ),
    {
      ...SIZE,
      // An empty list would replace next/og's bundled default font; omit it instead.
      ...(fonts.length > 0 ? { fonts } : {}),
    },
  );
  return res.arrayBuffer();
}

function siteHost(reqUrl: URL): string {
  const env = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (env) {
    try {
      return new URL(env).host;
    } catch {
      /* fall through */
    }
  }
  return reqUrl.host;
}

/** Which level settled the bet, when it settled at one. */
function touchedLevel(s: ShareResponse): "target" | "stop" | null {
  if (s.status === "WON") return "target";
  if (s.status === "LOST_STOP") return "stop";
  return null;
}

/** "$10" for whole dollars (as in the mockup), "$31.33" otherwise. */
const money = (v: number) => (Number.isInteger(v) ? `$${v.toLocaleString("en-US")}` : usd(v));

const utc = (iso: string | null, opts: Intl.DateTimeFormatOptions) => (iso ? new Date(iso).toLocaleString("en-US", { timeZone: "UTC", ...opts }) : null);

// ------------------------------------------------------------------------------- pieces

type Box = Omit<React.CSSProperties, "right"> & { right?: number };

function Abs({ children, style }: { children: React.ReactNode; style: Box }) {
  // Satori drops right-anchored boxes: express `right` as a full-width row aligned to the end.
  const { right, ...rest } = style;
  if (right === undefined) return <div style={{ position: "absolute", display: "flex", ...rest }}>{children}</div>;
  const { top, ...inner } = rest;
  return (
    <div style={{ position: "absolute", left: 0, top, width: 1200 - right, display: "flex", justifyContent: "flex-end" }}>
      <div style={{ display: "flex", ...inner }}>{children}</div>
    </div>
  );
}

/** "OG Logo": 22 px ink disc with the target / floor hairlines, "Before" serif 27/500. */
function Logo({ c, f }: { c: Pal; f: Faces }) {
  return (
    <Abs style={{ left: 64, top: 52, alignItems: "center", gap: 9 }}>
      <div style={{ width: 22, height: 22, borderRadius: 11, background: c.markBg, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 4 }}>
        <div style={{ width: 10, height: 1.5, background: c.markUp, display: "flex" }} />
        <div style={{ width: 10, height: 1.5, background: c.markDown, display: "flex" }} />
      </div>
      <div style={{ ...ff(f.serif), fontSize: 26.4, fontWeight: 500, letterSpacing: -0.6, color: c.ink, lineHeight: 1 }}>Before</div>
    </Abs>
  );
}

/** Rounded chip with an optional coloured dot (live chip, level tags: Inter; URL pill: `mono`). */
function Chip({ c, f, dot, text, size = 13, bg, color, pad = "5px 11px", mono = false, style }: { c: Pal; f: Faces; dot?: string; text: string; size?: number; bg?: string; color?: string; pad?: string; mono?: boolean; style: Box }) {
  return (
    <Abs style={{ alignItems: "center", gap: 7, padding: pad, borderRadius: 999, background: bg ?? c.pill, border: `1px solid ${c.line}`, ...style }}>
      {dot ? <div style={{ width: 7, height: 7, borderRadius: 4, background: dot, display: "flex" }} /> : null}
      <div style={{ ...ff(mono ? f.mono : f.sans), fontSize: size, color: color ?? c.ink, lineHeight: 1.3 }}>{text}</div>
    </Abs>
  );
}

/**
 * The mockup's thin serif "→" between stake and payout (16b). Newsreader has no arrow glyph, so
 * Satori would fall back to a heavy sans one; draw it instead, with the word spaces around it.
 */
function SerifArrow({ color }: { color: string }) {
  return (
    <div style={{ display: "flex", padding: "6px 22px 0 22px" }}>
      <svg width="52" height="26" viewBox="0 0 52 26" fill="none" stroke={color} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M2 13h47M38.5 3 49 13 38.5 23" />
      </svg>
    </div>
  );
}

/** "before" in the question: Newsreader italic 400, ink-2 (daily-use pass; was light italic ink-3). */
const beforeStyle = (c: Pal): React.CSSProperties => ({ fontStyle: "italic", fontWeight: 400, color: c.ink2 });

// ------------------------------------------------------------------------------- 16 live

function LiveCard({ s, c, f, host }: { s: ShareResponse; c: Pal; f: Faces; host: string }) {
  const target = s.target;
  const stop = s.stop;
  const chance = s.live && s.liveChance !== null ? s.liveChance : s.chanceAtEntry;
  const long = `Will ${s.symbol} hit ${level(target)} before ${level(stop)}?`.length > 30;
  // 59, not 60: Satori sets Newsreader ~1.5 % wider than the pen renderer; this lands the "?" at x≈722 as on t8gRRR.
  const qSize = long ? 51 : 59;
  return (
    <>
      <Logo c={c} f={f} />
      <Chip
        c={c}
        f={f}
        dot={s.live ? c.up : c.ink3}
        bg={c.chip}
        color={c.ink2}
        pad="7px 14px"
        text={s.mark !== null ? `${s.symbol} ${usd(s.mark)} · live price` : `${s.symbol} · ${s.statusLabel}`}
        style={{ right: 119, top: 54 }}
      />
      <Abs style={{ left: 64, top: 122, width: 860, flexWrap: "wrap", alignItems: "flex-end", columnGap: 14, ...ff(f.serif), fontSize: qSize, lineHeight: 1.05, letterSpacing: -2 }}>
        <span style={{ color: c.ink }}>{`Will ${s.symbol} hit`}</span>
        <span style={{ color: c.up }}>{level(target)}</span>
        <span style={beforeStyle(c)}>before</span>
        <span style={{ color: c.down }}>{`${level(stop)}?`}</span>
      </Abs>
      <Chip c={c} f={f} dot={c.up} text={`${level(target)} target`} style={{ right: 60, top: 212 }} />
      <Chip c={c} f={f} dot={c.down} text={`${level(stop)} floor`} style={{ right: 61, top: 394 }} />
      <Abs style={{ left: 64, top: 430, alignItems: "flex-end", gap: 56 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ ...ff(f.sans), fontSize: 14, color: c.ink2 }}>{`Chance ${s.symbol} hits ${level(target)} first`}</div>
          <div style={{ ...ff(f.serif), fontSize: 84, lineHeight: 1, letterSpacing: -3, color: c.ink }}>{chance !== null ? pct(chance) : "—"}</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 10, paddingBottom: 8 }}>
          <div style={{ ...ff(f.sans), fontSize: 14, color: c.ink2 }}>Stake → back if right</div>
          <div style={{ ...ff(f.sans), fontSize: 36, letterSpacing: -0.5, color: c.ink, lineHeight: 1.2 }}>
            {`${money(s.stake)} → ${s.getBackIfTarget !== null ? usd(s.getBackIfTarget) : "—"}`}
          </div>
          {s.getBackIfStop !== null ? <div style={{ ...ff(f.sans), fontSize: 14, color: c.ink2 }}>{`back if wrong ${usd(s.getBackIfStop)}`}</div> : null}
        </div>
      </Abs>
      <Abs style={{ left: 64, top: 566, ...ff(f.sans), fontSize: 18, fontWeight: 500, color: c.ink }}>Bet in one tap · Phoenix on Solana</Abs>
      <Chip c={c} f={f} mono text={`${host}/b/${s.code}`} style={{ right: 64, top: 563 }} />
    </>
  );
}

// ------------------------------------------------------------------------------- 16b settled

function SettledCard({ s, c, f, host, touched }: { s: ShareResponse; c: Pal; f: Faces; host: string; touched: "target" | "stop" | null }) {
  const hit = touched === "target" ? s.target : touched === "stop" ? s.stop : null;
  const other = touched === "target" ? s.stop : s.target;
  const paid = s.returned ?? 0;
  const result = s.result ?? paid - s.stake;
  const good = result >= 0;
  const when = utc(s.settledAt, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
  const at = utc(s.settledAt, { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
  const chip = touched === "target" ? "Settled · target hit" : touched === "stop" ? "Settled · floor hit" : `Settled · ${s.statusLabel.toLowerCase()}`;
  const facts = [s.chanceAtEntry !== null ? `Called at ${pct(s.chanceAtEntry)}` : null, `Phoenix ${s.symbol} mark`, when ? `${when} UTC` : null].filter(Boolean).join(" · ");
  return (
    <>
      <Logo c={c} f={f} />
      <Abs style={{ right: 108, top: 52, alignItems: "center", gap: 8, padding: "7px 14px", borderRadius: 999, background: c.solid }}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={c.onSolid} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20 6 9 17l-5-5" />
        </svg>
        <div style={{ ...ff(f.sans), fontSize: 14, color: c.onSolid, lineHeight: 1.3 }}>{chip}</div>
      </Abs>
      <Abs style={{ left: 64, top: 112, width: 760, flexDirection: "column", ...ff(f.serif), fontSize: 63, lineHeight: 1.04, letterSpacing: -2, color: c.ink }}>
        <div style={{ display: "flex" }}>{hit !== null ? `${s.symbol} touched ${level(hit)}` : `${s.symbol}: cashed out`}</div>
        <div style={{ display: "flex", gap: 16 }}>
          <span style={beforeStyle(c)}>before</span>
          <span>{hit !== null ? `${level(other)}.` : `${level(s.target)} or ${level(s.stop)}.`}</span>
        </div>
      </Abs>
      {hit !== null ? (
        <Chip c={c} f={f} dot={touched === "target" ? c.up : c.down} size={14} text={`touched ${usd(hit)}${at ? ` · ${at}` : ""}`}
          // Above the touch ring of the 16b field: the top line sits at y 283.5, the bottom at 541.8.
          style={{ left: 820, top: (hit >= other ? 283.5 : 541.8) - 65.5 }}
        />
      ) : null}
      {/* On a floor hit the falling path crosses the panel's row of figures: a near-solid panel keeps them clean (16b only shows a rising path, behind the empty top-left). */}
      <Abs style={{ left: 64, top: 330, width: 583, flexDirection: "column", gap: 14, padding: "22px 26px", borderRadius: 16, background: touched === "stop" ? c.panelSolid : c.chip, border: `1px solid ${c.line}` }}>
        <div style={{ ...ff(f.sans), fontSize: 16, color: c.ink2 }}>Stake → paid out</div>
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <div style={{ display: "flex", alignItems: "center", ...ff(f.serif), fontSize: 72, lineHeight: 1, letterSpacing: -2.4, color: c.ink }}>
            <span>{money(s.stake)}</span>
            <SerifArrow color={c.ink} />
            <span>{usd(paid)}</span>
          </div>
          <div style={{ display: "flex", flexShrink: 0, whiteSpace: "nowrap", padding: "7px 14px", borderRadius: 999, background: good ? c.upSoft : c.downSoft, ...ff(f.sans), fontSize: 20, color: good ? c.up : c.down }}>
            {usdSigned(result)}
          </div>
        </div>
        <div style={{ ...ff(f.sans), fontSize: 15, color: c.ink2 }}>{facts}</div>
      </Abs>
      <Abs style={{ left: 64, top: 572, ...ff(f.sans), fontSize: 18, fontWeight: 500, color: c.ink }}>Make your own call · Phoenix on Solana</Abs>
      {/* Floor hits put the touch ring at y≈542, right above this chip: drop it to the bottom margin so the ring breathes. */}
      <Chip c={c} f={f} mono size={15} pad="6px 13px" text={`${host}/b/${s.code}`} style={{ right: 30, top: touched === "stop" ? 584 : 566 }} />
    </>
  );
}

// ------------------------------------------------------------------------------- generic

function GenericCard({ c, f, host }: { c: Pal; f: Faces; host: string }) {
  return (
    <>
      <Logo c={c} f={f} />
      <Abs style={{ left: 64, top: 122, width: 760, flexWrap: "wrap", columnGap: 14, ...ff(f.serif), fontSize: 60, lineHeight: 1.05, letterSpacing: -2, color: c.ink }}>
        <span>Which price comes</span>
        <span style={beforeStyle(c)}>first?</span>
      </Abs>
      <Abs style={{ left: 64, top: 440, width: 620, ...ff(f.sans), fontSize: 24, lineHeight: 1.4, color: c.ink2 }}>
        Pick a target and a floor. See the chance and what you get back either way, before you bet.
      </Abs>
      <Abs style={{ left: 64, top: 566, ...ff(f.sans), fontSize: 18, fontWeight: 500, color: c.ink }}>Bet in one tap · Phoenix on Solana</Abs>
      <Chip c={c} f={f} mono text={host} style={{ right: 64, top: 563 }} />
    </>
  );
}
