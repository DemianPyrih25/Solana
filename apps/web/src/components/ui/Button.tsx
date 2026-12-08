import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";

export type ButtonVariant = "primary" | "secondary" | "glass" | "paper" | "ghost";
export type ButtonSize = "sm" | "md" | "lg" | "xl";

interface Common {
  readonly variant?: ButtonVariant;
  /** sm 13 px · md 14 px / 39 px tall (header) · lg 15 px / 48 px (page CTAs) · xl 17 px / 56 px (mobile). */
  readonly size?: ButtonSize;
  /** Full-width card button: 12 px radius, 46 px tall, 15 px ("Bet $10 on $70 first"). */
  readonly block?: boolean;
  readonly className?: string;
  readonly children: ReactNode;
}

type ButtonProps = Common &
  (
    | ({ readonly href: string; readonly external?: boolean } & { readonly onClick?: () => void })
    | ({ readonly href?: undefined } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "children">)
  );

/** The class string for a button look, for elements that can't use <Button> (e.g. <summary>). */
export function buttonClass({ variant = "primary", size = "md", block = false, className = "" }: Omit<Common, "children">): string {
  return [
    "btn",
    `btn-${variant}`,
    size === "md" || block ? "" : `btn-${size}`,
    block ? "btn-block" : "",
    block && size === "xl" ? "btn-xl" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * Button (design.pen kSiwr "Button / Primary" and the variants the screens use):
 *  - primary: ink pill, on-ink label (14/500, 11 × 20 padding).
 *  - secondary: transparent with a line-2 hairline ("Browse 60+ markets →").
 *  - glass: glass-2 fill with an ink border, for use over grain ("Open in Solflare").
 *  - paper: card fill + hairline ("Cash out", "I have an account").
 *  - ghost: plain 15 px ink text link ("How it works").
 * Renders a next/link when `href` is given.
 */
export function Button(props: ButtonProps) {
  const { variant, size, block, className, children } = props;
  const cls = buttonClass({ variant, size, block, className });
  if (props.href !== undefined) {
    const { href, external, onClick } = props;
    if (external) {
      return (
        <a href={href} className={cls} target="_blank" rel="noreferrer" onClick={onClick}>
          {children}
        </a>
      );
    }
    return (
      <Link href={href} className={cls} onClick={onClick}>
        {children}
      </Link>
    );
  }
  const rest: Record<string, unknown> = { ...props };
  for (const k of ["variant", "size", "block", "className", "children", "href"]) delete rest[k];
  return (
    <button type="button" {...(rest as ButtonHTMLAttributes<HTMLButtonElement>)} className={cls}>
      {children}
    </button>
  );
}
