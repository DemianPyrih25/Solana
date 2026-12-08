import type { CSSProperties } from "react";

/**
 * Leaderboard-only poster stills at 2× the mockup node (public/art/posters/<fill>.2x-<theme>.webp,
 * rendered from the real shaders at the pool's first-frame time, t = 6 s). The shared /dev/posters
 * set skips these small fills and renders the dot matrix at half size, where its 9 px cells turn
 * into coarse 18 px dots; with these under the canvas, avatars, mark thumbnails and the podium
 * dot matrix show their art at once instead of blank paper, and the first live frame matches.
 * Pass the result as a <Grain> `style`: it overrides the fill's own poster variables.
 */
export function posterVars(fill: string): CSSProperties {
  return {
    "--grain-pl": `url("/art/posters/${fill}.2x-light.webp")`,
    "--grain-pd": `url("/art/posters/${fill}.2x-dark.webp")`,
  } as CSSProperties;
}
