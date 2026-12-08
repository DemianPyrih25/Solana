"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { GrainFillName } from "@/lib/grain-fills";

/**
 * The onboarding profile (03b "Make it yours"): username, display name, generative avatar and
 * public-feed choice. Before has no profile server yet, so it is kept in this browser, per wallet
 * (localStorage "before-profile"). Other screens (e.g. /profile) can read it with useProfile().
 */
export interface Profile {
  readonly handle: string;
  readonly displayName: string;
  readonly avatar: AvatarId;
  readonly publicFeed: boolean;
  readonly savedAt: string;
}

export const AVATARS = [
  { id: "contour", label: "Contour", fill: "profileSetup.avatarContour" },
  {
    id: "level-field",
    label: "Level Field",
    fill: "profileSetup.avatarLevelField",
  },
  { id: "two-tides", label: "Two Tides", fill: "profileSetup.avatarTwoTides" },
  {
    id: "dot-matrix",
    label: "Dot Matrix",
    fill: "profileSetup.avatarDotMatrix",
  },
  {
    id: "contour-sage",
    label: "Contour Sage",
    fill: "profileSetup.avatarContourSage",
  },
  {
    id: "tides-clay",
    label: "Tides Clay",
    fill: "profileSetup.avatarTidesClay",
  },
] as const satisfies readonly {
  id: string;
  label: string;
  fill: GrainFillName;
}[];

export type AvatarId = (typeof AVATARS)[number]["id"];

export const AVATAR_NOTES: Record<AvatarId, string> = {
  contour: "a slow contour map, never the same twice",
  "level-field": "redraws with SOL’s live price",
  "two-tides": "two tides, sage and clay",
  "dot-matrix": "a dot grid that tracks the price",
  "contour-sage": "contour lines in sage",
  "tides-clay": "a clay tide",
};

const KEY = "before-profile";
const EVENT = "before:profile";
type Store = Record<string, Profile>;

let cache: { raw: string | null; value: Store } = { raw: null, value: {} };
function read(): Store {
  if (typeof window === "undefined") return {};
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(KEY);
  } catch {
    return cache.value;
  }
  if (raw === cache.raw) return cache.value;
  let value: Store = {};
  try {
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    if (parsed && typeof parsed === "object") value = parsed as Store;
  } catch {
    value = {};
  }
  cache = { raw, value };
  return value;
}
function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}
const EMPTY: Store = {};

/** Username rule (03b helper): letters, numbers, underscores, 3–20. */
export const HANDLE_RE = /^[A-Za-z0-9_]{3,20}$/;

export function useProfile(wallet: string | null): {
  profile: Profile | null;
  save: (p: Omit<Profile, "savedAt">) => void;
} {
  const store = useSyncExternalStore(subscribe, read, () => EMPTY);
  const save = useCallback(
    (p: Omit<Profile, "savedAt">) => {
      if (!wallet) return;
      const next = {
        ...read(),
        [wallet]: { ...p, savedAt: new Date().toISOString() },
      };
      try {
        window.localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        /* private mode: keep going without saving */
      }
      window.dispatchEvent(new Event(EVENT));
    },
    [wallet],
  );
  return { profile: wallet ? (store[wallet] ?? null) : null, save };
}
