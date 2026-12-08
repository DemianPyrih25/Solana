/**
 * The mockup's generated grain artworks (design.pen image fills), optimized into public/art/.
 * Every image is used with `object-fit: cover` (pen.dev "cover" mode). In dark mode the mockup
 * shows the same artwork at 85 % opacity on the dark surface: use the `.art-img` class (globals.css),
 * which does that automatically, or <Art> (components/ui/Art.tsx).
 *
 * `src` is the full-size file (≈1400 px wide), `sm` the half-size one (≈700 px) for slots under
 * ~360 CSS px. `used` lists the design.pen nodes (screen id → node id/name) that show it.
 */
export interface ArtEntry {
  readonly src: string;
  readonly sm: string;
  readonly width: number;
  readonly height: number;
  /** What the picture shows (also the alt text when the image carries meaning). */
  readonly alt: string;
  readonly used: readonly string[];
}

export const ART = {
  empty: {
    src: "/art/empty.webp",
    sm: "/art/empty-sm.webp",
    width: 1408,
    height: 768,
    alt: "A small sphere resting on a thin line",
    used: ["08 My Bets APVZW › b50DMp Empty Image 300×200", "14 Empty My Bets yhjCG › n2r0mM Empty Art 700×470", "M10 Empty xzpTQ › TdjtK 350×200"],
  },
  placed: {
    src: "/art/placed.webp",
    sm: "/art/placed-sm.webp",
    width: 1408,
    height: 768,
    alt: "An ink line touching a sage level",
    used: ["01 Home yEqFK › cirij Panel Image 654×356 (Journey: Placed, with both exits attached)", "07 Bet Placed p3r0d6 › z2FL2E Levels Live Image 300×178 (dark uses a touch shader instead)", "M6 Bet placed OoIKe › hl5gg 180×120"],
  },
  connect: {
    src: "/art/connect.webp",
    sm: "/art/connect-sm.webp",
    width: 1408,
    height: 768,
    alt: "Two overlapping discs, sage and clay",
    used: ["01 Home yEqFK › WZVbI Panel Image 654×356 (Journey: Connect a Solana wallet)", "03a Sign up I83Se › conat Connect Illustration 324×300"],
  },
  badge: {
    src: "/art/badge.webp",
    sm: "/art/badge-sm.webp",
    width: 1408,
    height: 768,
    alt: "A halftone dial of sage and clay dots",
    used: ["01 Home yEqFK › CIYAh Achievements Image 700×520", "10 Leaderboard VHh9f › ARaZV 48×48, n9aoU/GIyug/LiNCz Badge Art 108×108", "11 Profile vqvKC › IDudd Badge Dial 76×76"],
  },
  share: {
    src: "/art/share.webp",
    sm: "/art/share-sm.webp",
    width: 1584,
    height: 672,
    alt: "A wide grain field with two levels",
    used: ["01 Home yEqFK › VpLu4 Share Card (OG) 820×500", "07 Bet Placed p3r0d6 › T3s9L OG Share Card 404×196", "12 Bet Won X1pZRS › naKGM Blink Image 340×150", "16 Share OG t8gRRR (whole 1200×630 card)", "M6 OoIKe › T8KFSA 96×64", "M9 y1f2M › X7s8H 96×64"],
  },
  keys: {
    src: "/art/keys.webp",
    sm: "/art/keys-sm.webp",
    width: 1408,
    height: 768,
    alt: "A key resting on paper",
    used: ["03b Profile pFEhd › jSq5m Keys Image 324×240"],
  },
  stake: {
    src: "/art/stake.webp",
    sm: "/art/stake-sm.webp",
    width: 1408,
    height: 768,
    alt: "A single coin",
    used: ["03c Add funds fFRAp › KUYP0 Stake Image 324×200 (dark: 100 % opacity)"],
  },
  ladder: {
    src: "/art/ladder.webp",
    sm: "/art/ladder-sm.webp",
    width: 1408,
    height: 768,
    alt: "Two rungs of a ladder",
    used: ["04 Markets xiIGo › J0Gg8k Ladder Image 320×176"],
  },
  horizonLetter: {
    src: "/art/horizon-letter.webp",
    sm: "/art/horizon-letter-sm.webp",
    width: 1018,
    height: 682,
    alt: "A horizon band with a small dot",
    used: ["15 Email i4rwgC › LwnLQ Horizon Band 592×184 (dark uses the before-horizon shader)"],
  },
} as const satisfies Record<string, ArtEntry>;

export type ArtName = keyof typeof ART;
