"use client";

import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import type { BetView } from "@/lib/api/types";
import { level } from "@/lib/format";
import { distancesOf } from "./bet-math";

/**
 * Price alerts for open bets (08 "Notify me at 2% from a level" + per-row bells), kept in this
 * browser: when a watched bet comes within 2% of its target or floor while Before is open, a
 * system notification fires once per level. Nothing is sent to a server.
 */
export const ALERT_DISTANCE = 0.02;
const KEY = "before-bet-alerts";
const EVENT = "before:bet-alerts";

interface AlertPrefs {
  readonly near: boolean;
  readonly armed: readonly string[];
}
const EMPTY: AlertPrefs = { near: false, armed: [] };

let cache: { raw: string | null; value: AlertPrefs } = { raw: null, value: EMPTY };
function read(): AlertPrefs {
  if (typeof window === "undefined") return EMPTY;
  const raw = window.localStorage.getItem(KEY);
  if (raw === cache.raw) return cache.value;
  let value = EMPTY;
  try {
    const p = raw ? (JSON.parse(raw) as Partial<AlertPrefs>) : null;
    if (p) value = { near: p.near === true, armed: Array.isArray(p.armed) ? p.armed.filter((x): x is string => typeof x === "string") : [] };
  } catch {
    value = EMPTY;
  }
  cache = { raw, value };
  return value;
}
function write(next: AlertPrefs) {
  window.localStorage.setItem(KEY, JSON.stringify(next));
  window.dispatchEvent(new Event(EVENT));
}
function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

function askPermission() {
  if (typeof Notification !== "undefined" && Notification.permission === "default") void Notification.requestPermission();
}

export function useBetAlerts(open: readonly BetView[]) {
  const prefs = useSyncExternalStore(subscribe, read, () => EMPTY);

  const setNear = useCallback((on: boolean) => {
    if (on) askPermission();
    write({ ...read(), near: on });
  }, []);
  const toggle = useCallback((betId: string) => {
    const cur = read();
    const armed = cur.armed.includes(betId) ? cur.armed.filter((x) => x !== betId) : [...cur.armed, betId];
    if (armed.length > cur.armed.length) askPermission();
    write({ ...cur, armed });
  }, []);
  const isArmed = useCallback((betId: string) => prefs.armed.includes(betId), [prefs.armed]);

  // Fire once per bet and level while the page is open.
  const fired = useRef(new Set<string>());
  useEffect(() => {
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    for (const b of open) {
      if (!prefs.near && !prefs.armed.includes(b.id)) continue;
      const d = distancesOf(b);
      if (!d) continue;
      const target = b.direction === "up" ? b.upper : b.lower;
      const floor = b.direction === "up" ? b.lower : b.upper;
      for (const [which, frac, lvl] of [
        ["target", d.targetFrac, target],
        ["floor", d.floorFrac, floor],
      ] as const) {
        const key = `${b.id}:${which}`;
        if (frac > ALERT_DISTANCE || fired.current.has(key)) continue;
        fired.current.add(key);
        new Notification(`${b.symbol} is ${(frac * 100).toFixed(1)}% from your ${which}`, {
          body: `${level(target)} before ${level(floor)}: ${which === "target" ? "close to winning" : "close to the floor"} (${level(lvl)}).`,
          tag: key,
        });
      }
    }
  }, [open, prefs]);

  return { near: prefs.near, armedCount: open.filter((b) => prefs.armed.includes(b.id)).length, setNear, toggle, isArmed };
}
