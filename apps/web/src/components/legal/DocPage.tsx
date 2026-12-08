import Link from "next/link";
import type { ReactNode } from "react";
import { Header } from "../chrome/Header";
import { SiteFooter } from "../chrome/SiteFooter";
import { SupportLink } from "../support/SupportLink";
import { Info } from "../ui/icons";
import { PageBand } from "../ui/PageBand";

export interface DocSection {
  readonly id: string;
  readonly title: string;
  readonly body: ReactNode;
}

/** The FAQ / Terms / Privacy / Risk pages: one editorial layout with a contents list. */
export function DocPage({
  eyebrow,
  title,
  intro,
  sections,
  draft = true,
  updated = "2026-12-07",
}: {
  eyebrow: string;
  title: ReactNode;
  intro: ReactNode;
  sections: readonly DocSection[];
  draft?: boolean;
  updated?: string;
}) {
  return (
    <>
      <Header />
      <main id="main">
        <PageBand eyebrow={eyebrow} title={title} intro={intro} />
        <div className="page pb-24 pt-12">
        {draft ? (
          <p role="note" className="flex max-w-[760px] items-start gap-2 rounded-field border border-dashed border-line-2 px-4 py-3 text-[13px] leading-relaxed text-ink-2">
            <Info size={14} className="mt-0.5 shrink-0" />
            <span>
              <strong className="font-medium text-ink">Draft, pre-counsel.</strong> Written for the hackathon build and not yet reviewed by a lawyer. It
              describes how Before works today; the final version may change. Last updated {updated}.
            </span>
          </p>
        ) : null}
        <div className="mt-12 grid grid-cols-1 gap-12 lg:grid-cols-[220px_1fr]">
          <nav aria-label="On this page" className="lg:sticky lg:top-24 lg:self-start">
            <p className="eyebrow">On this page</p>
            <ol className="mt-3 space-y-2 text-sm">
              {sections.map((s) => (
                <li key={s.id}>
                  <a href={`#${s.id}`} className="text-ink-2 hover:text-ink">
                    {s.title}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
          <div className="flex max-w-[720px] flex-col gap-10">
            {sections.map((s) => (
              <section key={s.id} id={s.id} aria-labelledby={`${s.id}-h`} className="scroll-mt-24">
                <h2 id={`${s.id}-h`} className="font-display text-[22px] leading-tight tracking-[-0.01em] md:text-[26px]">
                  {s.title}
                </h2>
                <div className="doc-body mt-3 flex flex-col gap-3 text-[15px] leading-relaxed text-ink-2">{s.body}</div>
              </section>
            ))}
            <p className="border-t border-line pt-6 text-sm text-ink-3">
              More: <Link href="/faq" className="underline underline-offset-4">FAQ</Link> · <Link href="/risk" className="underline underline-offset-4">Risks</Link> ·{" "}
              <Link href="/terms" className="underline underline-offset-4">Terms</Link> · <Link href="/privacy" className="underline underline-offset-4">Privacy</Link> ·{" "}
              <SupportLink where="docs">Contact support</SupportLink>
            </p>
          </div>
        </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
