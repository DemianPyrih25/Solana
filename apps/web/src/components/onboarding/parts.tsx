"use client";

import type { CSSProperties, ReactNode } from "react";
import { shortAddress } from "@/lib/format";
import { Nums } from "../ui/Nums";
import { ArrowLeft } from "../ui/icons";
import s from "./onboarding.module.css";

/**
 * Small pieces the onboarding screens share, each as design.pen draws it (02a–03d, M2).
 */

/** Level pill on a chart: paper pill, pill shadow, 6 px dot, label 12/500 ink, mono 11 value. */
export function LevelPill({
  dot,
  label,
  value,
  valueTone = "ink-3",
  valueFont = "mono",
  className = "",
  style,
}: {
  dot?: "up" | "down" | null;
  label: ReactNode;
  value?: ReactNode;
  valueTone?: "up" | "down" | "ink-3";
  /** mono = Geist Mono 11 (chart deltas); sans = Inter 12 ("max win $21.33" on 02c). */
  valueFont?: "mono" | "sans";
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <span
      className={`inline-flex items-center gap-2 whitespace-nowrap rounded-full bg-card px-3 py-[7px] shadow-pill ${className}`}
      style={style}
    >
      {dot ? (
        <span
          aria-hidden="true"
          className={`size-1.5 shrink-0 rounded-full ${dot === "up" ? "bg-up" : "bg-down"}`}
        />
      ) : null}
      <span className="text-[12px] font-medium leading-[15px] text-ink">
        {label}
      </span>
      {value !== undefined ? (
        <span
          className={`${valueFont === "mono" ? "font-mono text-[11px] leading-[14px]" : "num-copy text-[12px] !leading-[15px]"} ${valueTone === "up" ? "text-up-text" : valueTone === "down" ? "text-down-text" : "text-ink-3"}`}
        >
          {valueFont === "mono" ? value : <Nums>{value}</Nums>}
        </span>
      ) : null}
    </span>
  );
}

export type GlossaryTerm = "target" | "floor" | "settles";

/**
 * Glossary tooltip (02a/b/c): 268 px ink box (night-3 + hairline in dark), 12 px radius, tabs
 * "Glossary · Target · Floor · Settles" (Inter 12) that switch the definition, an Inter 12/500 footnote and a 14 × 7
 * caret (`caret` = side and x offset of its centre in px from the box's left edge).
 */
export function Glossary({
  term,
  onTerm,
  defs,
  caret,
  dotted = false,
  className = "",
  style,
}: {
  term: GlossaryTerm;
  onTerm: (t: GlossaryTerm) => void;
  defs: Record<GlossaryTerm, { text: ReactNode; foot: ReactNode }>;
  caret: { side: "top" | "bottom"; x: number };
  dotted?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  const def = defs[term];
  const terms: [GlossaryTerm, string][] = [
    ["target", "Target"],
    ["floor", "Floor"],
    ["settles", "Settles"],
  ];
  return (
    <div
      className={`${s.tooltip} absolute flex w-[268px] flex-col gap-2.5 rounded-btn px-4 py-[14px] ${className}`}
      style={style}
    >
      <svg
        aria-hidden="true"
        width="14"
        height="7"
        viewBox="0 0 14 7"
        className={`${s.caret} absolute`}
        style={
          caret.side === "top"
            ? { top: -7, left: caret.x - 7 }
            : { bottom: -7, left: caret.x - 7, transform: "rotate(180deg)" }
        }
      >
        <path d="M0 7 7 0l7 7z" />
      </svg>
      <div
        className="flex items-center gap-[14px]"
        role="tablist"
        aria-label="Glossary"
      >
        <span
          className={`${s.tipMuted} text-[12px] font-medium leading-[15px] tracking-[0.01em]`}
        >
          Glossary
        </span>
        {terms.map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={term === k}
            onClick={() => onTerm(k)}
            className={`${s.term} ${dotted ? s.termDotted : ""} text-[12px] leading-[15px] focus-visible:outline-current`}
          >
            {label}
          </button>
        ))}
      </div>
      <p role="tabpanel" className="text-[13px] leading-[1.45]">
        {def.text}
      </p>
      <p
        className={`${s.tipMuted} num-copy text-[12px] font-medium !leading-[15px] tracking-[0.01em]`}
      >
        <Nums>{def.foot}</Nums>
      </p>
    </div>
  );
}

/** "▬ • •  1 / 3  · Two prices": the intro step indicator (done dots ink-2, upcoming line-2). */
export function StepDots({
  step,
  total,
  name,
}: {
  step: number;
  total: number;
  name: string;
}) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="flex items-center gap-1.5" aria-hidden="true">
        {Array.from({ length: total }, (_, i) => (
          <span
            key={i}
            className={`h-1.5 rounded-full transition-all duration-300 ${i === step ? "w-5 bg-ink" : i < step ? "w-1.5 bg-ink-2" : "w-1.5 bg-line-2"}`}
          />
        ))}
      </span>
      <span className="text-[12px] leading-4 text-ink tabular-nums">
        {step + 1} / {total}
      </span>
      <span className="text-[13px] leading-4 text-ink-3">· {name}</span>
    </div>
  );
}

export function Keycap({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <kbd className={`${s.keycap} text-ink-2 ${className}`}>{children}</kbd>
  );
}

/** Short 10 px arrow for the ← / → keycaps (the mono font's arrows draw long and heavy). */
function KeyArrow({ dir }: { dir: "left" | "right" }) {
  return (
    <svg
      aria-hidden="true"
      width="10"
      height="10"
      viewBox="0 0 10 10"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={dir === "right" ? { transform: "scaleX(-1)" } : undefined}
    >
      <path d="M8.5 5h-7M4.5 2 1.5 5l3 3" />
    </svg>
  );
}

/** "← → navigate | esc skip" (desktop only): 22 px square keycaps as design.pen draws them. */
export function KeyHint() {
  return (
    <p
      className="hidden shrink-0 items-center gap-1.5 text-[12px] leading-[15px] text-ink-3 lg:flex"
      aria-label="Keyboard: left and right arrows navigate, escape skips"
    >
      <Keycap>
        <KeyArrow dir="left" />
      </Keycap>
      <Keycap>
        <KeyArrow dir="right" />
      </Keycap>
      <span>navigate</span>
      <span aria-hidden="true" className="mx-0.5 h-3 w-px bg-line-2" />
      <Keycap>esc</Keycap>
      <span>skip</span>
    </p>
  );
}

/**
 * Stand-in for a live amount that isn't here yet: a soft skeleton bar that always fits its column
 * (pulsing while the first quote loads, still once a request has failed — the card's one
 * QuoteNotice line says what is happening), never a bare dash or a word that overflows.
 */
export function PendingValue({
  status,
  width = 64,
  className = "",
}: {
  status: "loading" | "retrying" | "ok" | "idle";
  width?: number;
  className?: string;
}) {
  const retrying = status === "retrying";
  return (
    <span
      role="img"
      aria-label={retrying ? "Retrying" : "Loading"}
      className={`inline-block h-[0.8em] max-w-full rounded-full align-middle ${
        retrying
          ? "bg-ink-a1 opacity-60"
          : "animate-pulse bg-ink-a1 motion-reduce:animate-none"
      } ${className}`}
      style={{ width }}
    />
  );
}

/** One quiet status line when the quote endpoint is failing: says what is happening, not "—". */
export function QuoteNotice({
  status,
  className = "",
}: {
  status: "loading" | "retrying" | "ok" | "idle";
  className?: string;
}) {
  if (status !== "retrying") return null;
  return (
    <p
      role="status"
      className={`flex items-center gap-2 text-[12px] leading-[15px] text-ink-3 ${className}`}
    >
      <span
        aria-hidden="true"
        className="size-1.5 shrink-0 animate-pulse rounded-full bg-down motion-reduce:animate-none"
      />
      Live quote unavailable right now · retrying every few seconds
    </p>
  );
}

/** Figure caption on a panel: display 18/1.3 line, 17 from md (Inter 500; was serif 18 → 20) + Inter 12/500 meta (ink-2 on 02, ink-3 on 03); `glass` wraps it in the 03 glass box. */
export function FigureCaption({
  text,
  meta,
  glass = false,
  className = "",
}: {
  text: ReactNode;
  meta: ReactNode;
  glass?: boolean;
  className?: string;
}) {
  return (
    <figcaption
      className={`flex flex-col gap-2 ${glass ? "rounded-field border border-line bg-glass px-[18px] py-4 backdrop-blur-md" : ""} ${className}`}
    >
      <span className="font-display text-[18px] leading-[1.3] tracking-[-0.3px] text-ink md:text-[17px] md:tracking-[-0.5px]">
        {text}
      </span>
      <span
        className={`text-[12px] font-medium leading-[15px] tracking-[0.01em] ${glass ? "text-ink-3" : "text-ink-2"}`}
      >
        {meta}
      </span>
    </figcaption>
  );
}

/** Connected wallet chip (03b/03c top right): sage dot + mono 12 address in a line-2 pill. */
export function WalletChip({
  address,
  className = "",
}: {
  address: string;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-2 rounded-full border border-line-2 px-3 py-[6px] ${className}`}
      title={address}
    >
      <span aria-hidden="true" className="size-1.5 rounded-full bg-up" />
      <span className="font-mono text-[12px] leading-4 text-ink-2">
        <span className="sr-only">Connected wallet </span>
        {shortAddress(address, 4, 4)}
      </span>
    </span>
  );
}

/** 46 px round back button with a line-2 ring (02b/02c bottom bar, M2 nav at 40 px). */
export function BackCircle({
  onClick,
  label = "Back",
  size = 46,
}: {
  onClick: () => void;
  label?: string;
  size?: number;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="inline-flex shrink-0 items-center justify-center rounded-full border border-line-2 text-ink transition-colors hover:bg-ink-a1"
      style={{ width: size, height: size }}
    >
      <ArrowLeft size={18} />
    </button>
  );
}

/** Wallet initials tile (30 px, 8 px radius, night with the serif initial). */
export function WalletMark({ name }: { name: string }) {
  return (
    <span
      aria-hidden="true"
      className={`${s.walletMark} inline-flex size-[30px] shrink-0 items-center justify-center rounded-md font-display text-[15px]`}
    >
      {name.slice(0, 1)}
    </span>
  );
}

/** Toggle switch (38 × 22) with a real checkbox role. */
export function Switch({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={s.switch}
    />
  );
}

/** Mono "— " placeholder while live numbers load. */
export const DASH = "—";
