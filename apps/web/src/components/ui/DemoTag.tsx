/**
 * Small "Demo" pill (user fix #5) for headings and cards that show demo-money figures: the clay
 * dot of the demo banner + "Demo" (or a longer label). Never on real data.
 */
export function DemoTag({ label = "Demo", className = "" }: { label?: string; className?: string }) {
  return (
    <span className={`inline-flex w-fit shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-ink-a1 px-2.5 py-[3px] font-sans text-[12px] font-medium leading-[15px] tracking-normal text-ink-2 ${className}`}>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-down" />
      {label}
    </span>
  );
}
