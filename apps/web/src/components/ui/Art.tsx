/* eslint-disable @next/next/no-img-element -- static, pre-optimized WebP from public/art (lib/art.ts) */
import { ART, type ArtName } from "@/lib/art";

/**
 * One of the mockup's grain artworks (lib/art.ts), `object-fit: cover` like pen.dev's "cover" image
 * fills; 85 % opacity in dark mode (as the dark mockup). Picks the half-size file for small slots.
 * Decorative by default (alt=""); pass `alt` when the picture carries meaning.
 */
export function Art({
  name,
  alt = "",
  small = false,
  className = "",
  priority = false,
}: {
  name: ArtName;
  alt?: string;
  /** Slot narrower than ~360 CSS px: use the half-size file. */
  small?: boolean;
  className?: string;
  priority?: boolean;
}) {
  const a = ART[name];
  return (
    <img
      src={small ? a.sm : a.src}
      srcSet={small ? undefined : `${a.sm} ${Math.round(a.width / 2)}w, ${a.src} ${a.width}w`}
      sizes={small ? undefined : "(min-width: 768px) 50vw, 100vw"}
      width={a.width}
      height={a.height}
      alt={alt}
      loading={priority ? "eager" : "lazy"}
      decoding="async"
      className={`art-img ${className}`}
    />
  );
}
