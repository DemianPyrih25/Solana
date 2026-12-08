"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { sendEvent, SUPPORT_FALLBACK_HREF, SUPPORT_URL } from "@/lib/support";
import { ArrowUpRight } from "../ui/icons";

/**
 * "Get help" link for the footer and every error card (PLAN §5.4). Opens the operator's support
 * channel when NEXT_PUBLIC_SUPPORT_URL is set, else the FAQ's support section. Logs support_clicked.
 */
export function SupportLink({
  children = "Contact support",
  className = "",
  where,
  "aria-label": ariaLabel,
  bare = false,
}: {
  children?: ReactNode;
  className?: string;
  where?: string;
  "aria-label"?: string;
  /** No arrow icon or underline (icon buttons, footer links). */
  bare?: boolean;
}) {
  const onClick = () => sendEvent("support_clicked", where ? { where } : undefined);
  if (SUPPORT_URL) {
    return (
      <a
        href={SUPPORT_URL}
        target="_blank"
        rel="noopener noreferrer"
        onClick={onClick}
        aria-label={ariaLabel}
        className={bare ? className : `inline-flex items-center gap-1 underline-offset-4 hover:underline ${className}`}
      >
        {children}
        {bare ? null : <ArrowUpRight size={12} />}
        <span className="sr-only">(opens in a new tab)</span>
      </a>
    );
  }
  return (
    <Link href={SUPPORT_FALLBACK_HREF} onClick={onClick} aria-label={ariaLabel} className={bare ? className : `underline-offset-4 hover:underline ${className}`}>
      {children}
    </Link>
  );
}
