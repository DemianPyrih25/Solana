import { level } from "@/lib/format";

interface QuestionProps {
  readonly upper: number;
  readonly lower: number;
  /** "up": the target is the upper price (asked first). */
  readonly direction?: "up" | "down";
  /** Color the prices sage (target) / clay (floor). */
  readonly tinted?: boolean;
  readonly question?: boolean;
  readonly className?: string;
}

/** "$70 before $58?" — the product's sentence. The first price is the one the bet wins on. */
export function Question({ upper, lower, direction = "up", tinted = false, question = true, className }: QuestionProps) {
  const first = direction === "up" ? upper : lower;
  const second = direction === "up" ? lower : upper;
  return (
    <span className={className}>
      <span className={tinted ? "text-up" : undefined}>{level(first)}</span>{" "}
      <span className="before-word">before</span>{" "}
      <span className={tinted ? "text-down" : undefined}>
        {level(second)}
        {question ? "?" : ""}
      </span>
    </span>
  );
}
