/**
 * Reserves the header's height at the top of the hero. The real header (<Header overlay />,
 * rendered by app/page.tsx) is sticky and floats over the hero's background, so the hero's
 * field runs edge to edge behind it.
 */
export function SiteHeader() {
  return <div aria-hidden="true" style={{ height: "var(--header-h)" }} />;
}
