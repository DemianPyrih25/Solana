import { level } from "@/lib/format";

/**
 * A call as the mockup sets it inline ("$46k before $43k?"): Newsreader levels with the word
 * "before" in Inter roman, ink-2, at the same size (daily-use pass; tone="night": the pale night
 * variant), gap 4–5 px, line-height 1.1.
 */
export function CallQ({
  target,
  stop,
  size = 16,
  question = true,
  tone = "ink",
  className = "",
}: {
  target: number;
  stop: number;
  size?: number;
  question?: boolean;
  tone?: "ink" | "night";
  className?: string;
}) {
  const before = tone === "night" ? "text-on-night-2" : "text-ink-2";
  return (
    <span className={`inline-flex items-baseline whitespace-nowrap font-serif leading-[1.1] ${className}`} style={{ fontSize: size, gap: size >= 17 ? 5 : 4 }}>
      <span className="tabular-nums">{level(target)}</span>
      <span className={`font-sans font-normal not-italic ${before}`}>before</span>
      <span className="tabular-nums">
        {level(stop)}
        {question ? "?" : ""}
      </span>
    </span>
  );
}
