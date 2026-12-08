"use client";

import { setTheme, useResolvedTheme } from "@/lib/hooks/use-theme";
import { Moon, Sun } from "../ui/icons";

/**
 * Light ⇄ dark. The icon shows where a click takes you (moon in light, sun in dark); the new
 * theme spreads from this button as a circular wave (see setTheme).
 */
export function ThemeToggle({ className = "", bordered = false }: { className?: string; /** 38 px paper circle with a hairline (app top bars). */ bordered?: boolean }) {
  const theme = useResolvedTheme();
  const next = theme === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setTheme(next, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
      }}
      className={`group relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full text-ink-2 transition-colors hover:text-ink ${
        bordered ? "size-[38px] border border-line bg-card hover:bg-raised" : "size-9 hover:bg-ink-a1"
      } ${className}`}
      aria-label={`Switch to ${next} theme`}
      title={`Switch to ${next} theme`}
    >
      <Moon
        size={16}
        className={`absolute transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.65,0,0.35,1)] ${
          theme === "dark" ? "-rotate-90 scale-50 opacity-0" : "rotate-0 scale-100 opacity-100"
        }`}
      />
      <Sun
        size={16}
        className={`absolute transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.65,0,0.35,1)] ${
          theme === "dark" ? "rotate-0 scale-100 opacity-100" : "rotate-90 scale-50 opacity-0"
        }`}
      />
    </button>
  );
}
