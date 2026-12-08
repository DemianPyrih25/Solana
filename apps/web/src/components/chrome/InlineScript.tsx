"use client";

/**
 * An inline script that runs once during HTML parsing (hard loads) and is inert when React renders it
 * on the client, per next/dist/docs/app/guides/preventing-flash-before-hydration.md. Without this,
 * any client render of the root layout (e.g. the /b/[code] not-found boundary) logs React's dev error
 * "Encountered a script tag while rendering React component". suppressHydrationWarning covers the
 * server/client `type` mismatch (and extensions that rewrite inline head scripts).
 */
export function InlineScript({ html }: { html: string }) {
  return <script type={typeof window === "undefined" ? "text/javascript" : "text/plain"} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: html }} />;
}
