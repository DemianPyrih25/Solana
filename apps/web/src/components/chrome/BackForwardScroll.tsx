"use client";

import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef } from "react";

/** Scroll to the top, or to the URL's #anchor when it has one (e.g. "/#how-it-works"). */
function toStart() {
  const id = decodeURIComponent(window.location.hash.slice(1));
  const el = id ? document.getElementById(id) : null;
  if (el) el.scrollIntoView();
  else window.scrollTo({ top: 0, left: 0, behavior: "instant" });
}

/**
 * Back / Forward opens a page at its top (user request): the browser would otherwise put you back
 * where you were, e.g. at the footer of the home page you left from. Normal link navigation already
 * starts at the top (Next.js). Scroll restoration is set to manual so the browser doesn't override it.
 */
export function BackForwardScroll() {
  const pathname = usePathname();
  const pending = useRef(false);

  useEffect(() => {
    const prev = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    let clear: number | undefined;
    const onPop = () => {
      pending.current = true;
      toStart();
      window.clearTimeout(clear);
      // Same-path history steps (a query or #hash change) render no new route: stop waiting for one.
      clear = window.setTimeout(() => {
        if (pending.current) toStart();
        pending.current = false;
      }, 400);
    };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.clearTimeout(clear);
      window.history.scrollRestoration = prev;
    };
  }, []);

  // The new route has rendered: start it at the top too (its height may have changed since popstate).
  useLayoutEffect(() => {
    if (!pending.current) return;
    toStart();
    const raf = window.requestAnimationFrame(toStart);
    return () => window.cancelAnimationFrame(raf);
  }, [pathname]);

  return null;
}
