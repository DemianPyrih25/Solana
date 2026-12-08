"use client";

import { useSyncExternalStore } from "react";
import { detectPlatform, type Platform } from "./deeplinks";

const noop = () => () => undefined;

/** "ios" | "android" | "desktop" on the client; "desktop" during server render. */
export function usePlatform(): Platform {
  return useSyncExternalStore(
    noop,
    () => detectPlatform(navigator.userAgent, navigator.maxTouchPoints ?? 0),
    () => "desktop",
  );
}

/** The page URL to open inside a wallet's in-app browser (client only). */
export function useCurrentUrl(): string | null {
  return useSyncExternalStore(
    noop,
    () => window.location.href,
    () => null,
  );
}
