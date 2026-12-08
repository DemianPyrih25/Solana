/** Lucide icons used by the market and bet-flow screens (design.pen icon nodes, library "lucide"). */
import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement> & { size?: number };

const base = ({ size = 16, ...p }: P): SVGProps<SVGSVGElement> => ({
  width: size,
  height: size,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.75,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
  focusable: false,
  ...p,
});

export const MoveVertical = (p: P) => (
  <svg {...base(p)}>
    <path d="M12 2v20M8 18l4 4 4-4M8 6l4-4 4 4" />
  </svg>
);
export const ShieldCheck = (p: P) => (
  <svg {...base(p)}>
    <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
    <path d="m9 12 2 2 4-4" />
  </svg>
);
export const Lock = (p: P) => (
  <svg {...base(p)}>
    <rect x="3" y="11" width="18" height="11" rx="2" />
    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
  </svg>
);
export const LinkIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
  </svg>
);
export const CopyIcon = (p: P) => (
  <svg {...base(p)}>
    <rect x="8" y="8" width="14" height="14" rx="2" />
    <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
  </svg>
);
export const Download = (p: P) => (
  <svg {...base(p)}>
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" />
  </svg>
);
export const ShareIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M16 6l-4-4-4 4M12 2v13" />
  </svg>
);
export const RotateCcw = (p: P) => (
  <svg {...base(p)}>
    <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
    <path d="M3 3v5h5" />
  </svg>
);
export const SlidersHorizontal = (p: P) => (
  <svg {...base(p)}>
    <path d="M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4" />
  </svg>
);
export const ChevronUp = (p: P) => (
  <svg {...base(p)}>
    <path d="m18 15-6-6-6 6" />
  </svg>
);
export const ExternalArrow = (p: P) => (
  <svg {...base(p)}>
    <path d="M7 17 17 7M7 7h10v10" />
  </svg>
);
/** Small ring spinner (06 "Spinner Track" + "Spinner Arc"). */
export const RingSpinner = ({ size = 18, className = "" }: { size?: number; className?: string }) => (
  <svg width={size} height={size} viewBox="0 0 18 18" aria-hidden="true" className={`motion-safe:animate-spin ${className}`}>
    <circle cx="9" cy="9" r="7.6" fill="none" stroke="currentColor" strokeOpacity="0.18" strokeWidth="1.8" />
    <path d="M9 1.4A7.6 7.6 0 0 1 16.6 9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

/**
 * The short "→" of the mockup's Inter. next/font's Inter "latin" subset has no U+2192, so a typed
 * arrow falls back to a system font (a long, thin "⟶"). Inline, sized and coloured by the text.
 */
export const Arrow = ({ className = "", spoken = "to" }: { className?: string; spoken?: string }) => (
  <>
  <svg
    viewBox="0 0 16 12"
    width="0.86em"
    height="0.64em"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.5}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
    className={`inline-block align-[-0.02em] ${className}`}
  >
    <path d="M1.5 6h12.5M9.5 1.5 14 6l-4.5 4.5" />
  </svg>
  {spoken ? <span className="sr-only">{spoken}</span> : null}
  </>
);
