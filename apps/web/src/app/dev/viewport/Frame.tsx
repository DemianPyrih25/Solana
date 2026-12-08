"use client";

import { useEffect, useRef } from "react";

/** The framed route. Hides the frame's scrollbar (phones have overlay scrollbars) on every load. */
export function Frame({ path, w, h }: { path: string; w: number; h: number }) {
  const ref = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const frame = ref.current;
    if (!frame) return;
    const hide = () => {
      try {
        const doc = frame.contentDocument;
        if (doc?.documentElement) doc.documentElement.style.scrollbarWidth = "none";
      } catch {
        // Cross-origin (should not happen): leave the scrollbar.
      }
    };
    hide();
    frame.addEventListener("load", hide);
    return () => frame.removeEventListener("load", hide);
  }, []);
  return (
    <iframe
      ref={ref}
      title={`${path} at ${w}×${h}`}
      src={path}
      width={w}
      height={h}
      className="block shrink-0 border-0 bg-white"
      style={{ width: w, height: h }}
    />
  );
}
