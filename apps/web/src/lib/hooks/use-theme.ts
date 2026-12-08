"use client";

import { useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import type { ThemeName } from "../theme";
import { THEME_STORAGE_KEY } from "../theme-boot";

/**
 * Theme store. `<html data-theme>` is the single source of truth (the boot script sets it before
 * paint); localStorage holds an explicit choice, and without one the OS setting is followed live.
 *
 * Consumers: `useResolvedTheme()` in React (charts, shaders), or the `before:themechange` window
 * event (detail: { theme }) for anything outside React. Both fire synchronously inside the
 * view-transition update, so canvases repaint in the new theme while the wave is still spreading.
 */
export type ThemePreference = ThemeName | "system";
export const THEME_CHANGE_EVENT = "before:themechange";

const DARK_QUERY = "(prefers-color-scheme: dark)";
const listeners = new Set<() => void>();
let systemBound = false;

function systemTheme(): ThemeName {
  return window.matchMedia(DARK_QUERY).matches ? "dark" : "light";
}

function storedTheme(): ThemeName | null {
  try {
    const v = localStorage.getItem(THEME_STORAGE_KEY);
    return v === "light" || v === "dark" ? v : null;
  } catch {
    return null;
  }
}

function readResolved(): ThemeName {
  const t = document.documentElement.dataset["theme"];
  return t === "light" || t === "dark" ? t : systemTheme();
}

function readPreference(): ThemePreference {
  return storedTheme() ?? "system";
}

/** Applies a theme to the document and tells every subscriber, synchronously. */
function commit(theme: ThemeName, persist: boolean) {
  document.documentElement.dataset["theme"] = theme;
  if (persist) {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Private mode: the choice lasts for this page only.
    }
  }
  flushSync(() => {
    for (const l of listeners) l();
  });
  window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: { theme } }));
}

/** Follow OS changes while there is no explicit choice, and keep other tabs in sync. */
function bindSystem() {
  if (systemBound) return;
  systemBound = true;
  window.matchMedia(DARK_QUERY).addEventListener("change", () => {
    if (!storedTheme()) commit(systemTheme(), false);
  });
  window.addEventListener("storage", (e) => {
    if (e.key === THEME_STORAGE_KEY) commit(storedTheme() ?? systemTheme(), false);
  });
}

function subscribe(cb: () => void) {
  bindSystem();
  // The boot script does not run when React renders the root layout on the client (a not-found
  // boundary, e.g. /b/<unknown code>), which leaves <html> without data-theme: restore it here.
  const el = document.documentElement;
  if (el.dataset["theme"] !== "light" && el.dataset["theme"] !== "dark") el.dataset["theme"] = storedTheme() ?? systemTheme();
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export interface WaveOrigin {
  readonly x: number;
  readonly y: number;
}

const WAVE_MS = 900;
const WAVE_EASING = "cubic-bezier(0.65, 0, 0.35, 1)";
const WAVE_SOFT_PX = 120;
/** The latest wave; an older one finishing (skipped by a quick second click) must not clean up after it. */
let waveSeq = 0;

/** Registered custom properties can be animated on the view-transition pseudo (soft-edged wave). */
function canSoftWave(): boolean {
  return typeof CSS !== "undefined" && typeof CSS.registerProperty === "function" && CSS.supports("mask-image", "radial-gradient(circle, #000, transparent)");
}

/**
 * Switches theme and saves the choice. With an origin (the toggle's centre), the new theme is
 * revealed by a wave growing from that point to the farthest corner (View Transitions API): a
 * feathered radial mask where supported, else a hard clip-path circle.
 * No API support or prefers-reduced-motion: an instant switch.
 */
export function setTheme(next: ThemeName, origin?: WaveOrigin) {
  const root = document.documentElement;
  if (readResolved() === next) {
    commit(next, true);
    return;
  }
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!origin || reduce || typeof document.startViewTransition !== "function") {
    commit(next, true);
    return;
  }

  const { x, y } = origin;
  const r = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  const soft = canSoftWave();
  root.classList.add("theme-wave");
  if (soft) {
    root.classList.add("theme-wave-soft");
    root.style.setProperty("--wave-x", `${x}px`);
    root.style.setProperty("--wave-y", `${y}px`);
    root.style.setProperty("--wave-soft", `${WAVE_SOFT_PX}px`);
  }
  const seq = ++waveSeq;
  let wave: Animation | undefined;
  const vt = document.startViewTransition(() => commit(next, true));
  vt.ready
    .then(() => {
      const opts: KeyframeAnimationOptions = { duration: WAVE_MS, easing: WAVE_EASING, fill: "forwards", pseudoElement: "::view-transition-new(root)" };
      wave = soft
        ? root.animate({ "--wave-r": ["0px", `${Math.ceil(r + WAVE_SOFT_PX)}px`] }, opts)
        : root.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] }, opts);
    })
    .catch(() => {
      // Transition skipped (e.g. tab hidden): the theme is already applied.
    });
  void vt.finished.finally(() => {
    // fill: forwards holds the last frame until teardown; drop it so it can't leak into the next one.
    wave?.cancel();
    if (seq !== waveSeq) return;
    root.classList.remove("theme-wave", "theme-wave-soft");
    for (const p of ["--wave-x", "--wave-y", "--wave-soft"]) root.style.removeProperty(p);
  });
}

/** The stored choice ("system" when none). */
export function useThemePreference(): [ThemePreference, (next: ThemePreference, origin?: WaveOrigin) => void] {
  const pref = useSyncExternalStore(subscribe, readPreference, () => "system" as const);
  return [pref, setPreference];
}

function setPreference(next: ThemePreference, origin?: WaveOrigin) {
  if (next !== "system") {
    setTheme(next, origin);
    return;
  }
  try {
    localStorage.removeItem(THEME_STORAGE_KEY);
  } catch {
    // ignore
  }
  commit(systemTheme(), false);
}

/** The theme actually showing. "light" during SSR and hydration, then the real value. */
export function useResolvedTheme(): ThemeName {
  return useSyncExternalStore(subscribe, readResolved, () => "light" as const);
}
