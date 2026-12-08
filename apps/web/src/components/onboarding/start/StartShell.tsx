"use client";

import type { ReactNode } from "react";
import type { GrainFillName } from "@/lib/grain-fills";
import { Grain } from "../../ui/Grain";
import { LiveChip } from "../../ui/Chips";
import { Logo } from "../../ui/Logo";
import { ONBOARDING_STEPS, Stepper } from "../../ui/Stepper";
import { BackCircle, FigureCaption } from "../parts";
import s from "../onboarding.module.css";

/**
 * The frame of 03a / 03b / 03c (design.pen I83Se, pFEhd, fFRAp): a 480 × 868 grain panel on the
 * left (16 px inset, 8 px radius) with a live chip and a glass caption, then the content side
 * (22 × 56 padding): logo + top-right item, the stepper (28 px above), and the body (form 436 +
 * aside 324, 56 px gap, both centred vertically), with an optional strip at the bottom.
 *
 * From 1280 px the form and aside sit side by side (panel, gap and aside narrow fluidly to the
 * 1440 px mockup sizes), so laptops keep the reassurance column; 1024–1279 stacks them.
 *
 * Below lg it becomes M2 (ON4nE): a back / logo nav row, the four-bar stepper, a 168 px grain
 * header with the live chip, then the form; the aside follows the form.
 */
export function StartShell({
  step,
  fill,
  mobileFill,
  chip,
  caption,
  panelExtra,
  mobileExtra,
  topRight,
  onBack,
  form,
  aside,
  asideOnPhones = true,
  strip,
}: {
  step: number;
  fill: GrainFillName;
  mobileFill?: GrainFillName;
  chip?: ReactNode;
  caption: { text: ReactNode; meta: ReactNode };
  panelExtra?: ReactNode;
  /** Content over the phone's 168 px grain header (03b: your Blink identity). */
  mobileExtra?: ReactNode;
  topRight: ReactNode;
  onBack?: () => void;
  form: ReactNode;
  aside?: ReactNode;
  /** false: the aside is desktop-only (M2 has no illustration column). */
  asideOnPhones?: boolean;
  strip?: ReactNode;
}) {
  return (
    <div className="min-h-dvh bg-canvas lg:flex lg:p-4">
      {/* Desktop panel. */}
      <figure className="relative isolate hidden overflow-hidden rounded-md lg:sticky lg:top-4 lg:block lg:h-[calc(100dvh-32px)] lg:min-h-[720px] lg:w-[400px] lg:shrink-0 xl:w-[clamp(400px,calc(100vw-960px),480px)]">
        <Grain fill={fill} layer />
        {chip ? <div className="absolute left-7 top-7">{chip}</div> : null}
        {panelExtra}
        <FigureCaption
          glass
          className="absolute bottom-7 left-7 max-w-[376px]"
          text={caption.text}
          meta={caption.meta}
        />
      </figure>

      {/* Mobile M2 header. */}
      <div className="flex flex-col gap-7 px-5 pt-6 lg:hidden">
        <div className="flex h-10 items-center justify-between">
          {onBack ? (
            <BackCircle onClick={onBack} size={40} />
          ) : (
            <span className="size-10" />
          )}
          <Logo />
          <span className="size-10" aria-hidden="true" />
        </div>
        <MobileStepper current={step} />
        <Grain
          fill={mobileFill ?? "mSignup.contourHeader"}
          className="h-[168px] w-full rounded-md border border-line"
        >
          {chip ? <div className="absolute left-3 top-3">{chip}</div> : null}
          {mobileExtra}
        </Grain>
      </div>

      <div className="flex min-w-0 flex-1 flex-col px-5 pb-8 pt-7 lg:min-h-[calc(100dvh-32px)] lg:px-10 lg:py-[22px] xl:px-14">
        <div className="hidden items-center justify-between gap-4 lg:flex">
          <Logo />
          {topRight}
        </div>
        <div className="hidden pt-7 lg:block">
          <Stepper current={step} />
        </div>
        <div
          key={step}
          className={`flex flex-1 flex-col gap-10 lg:pt-[18px] xl:flex-row xl:gap-[clamp(40px,calc(100vw-1384px),56px)] ${s.stepIn}`}
        >
          <main
            id="main"
            className="flex min-w-0 flex-1 flex-col justify-center gap-[22px] lg:max-w-[560px] lg:py-3 xl:max-w-none"
          >
            {form}
          </main>
          {aside ? (
            <aside
              className={`${asideOnPhones ? "flex" : "hidden lg:flex"} w-full max-w-[436px] flex-col justify-center gap-[18px] xl:w-[clamp(260px,calc(100vw-1116px),324px)] xl:shrink-0`}
            >
              {aside}
            </aside>
          ) : null}
        </div>
        {strip}
      </div>
    </div>
  );
}

/** M2 stepper: four 3 px bars (ink up to the current step) over Inter 12 labels ("1 · Connect"). */
export function MobileStepper({ current }: { current: number }) {
  return (
    <ol className="flex gap-1.5" aria-label="Sign-up steps">
      {ONBOARDING_STEPS.map((label, i) => (
        <li
          key={label}
          className="flex flex-1 flex-col gap-2"
          aria-current={i === current ? "step" : undefined}
        >
          <span
            aria-hidden="true"
            className={`h-[3px] rounded-[2px] ${i <= current ? "bg-ink" : "bg-line-2"}`}
          />
          <span
            className={`text-[12px] leading-[15px] ${i === current ? "text-ink" : "text-ink-3"}`}
          >
            {i + 1} · {label}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Form head: serif 44/1.05 −1.4 px title + 15/1.55 ink-2 subtitle, 14 px apart. */
export function FormHead({ title, sub }: { title: ReactNode; sub: ReactNode }) {
  return (
    <div className="flex flex-col gap-[14px]">
      <h1 className="font-display text-[36px] leading-[1.05] tracking-[-1.1px] text-ink lg:text-[44px] lg:tracking-[-1.4px]">
        {title}
      </h1>
      <p className="t-body text-ink-2">{sub}</p>
    </div>
  );
}

/** Label row above a group: 13/500 ink label, Inter 12/500 ink-3 meta on the right. */
export function GroupHead({
  label,
  meta,
  htmlFor,
}: {
  label: ReactNode;
  meta?: ReactNode;
  htmlFor?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      {htmlFor ? (
        <label
          htmlFor={htmlFor}
          className="text-[13px] font-medium leading-4 text-ink"
        >
          {label}
        </label>
      ) : (
        <span className="text-[13px] font-medium leading-4 text-ink">
          {label}
        </span>
      )}
      {meta ? (
        <span className="text-right text-[12px] font-medium leading-[15px] tracking-[0.01em] text-ink-3">
          {meta}
        </span>
      ) : null}
    </div>
  );
}

/** Aside caption: Inter 12/500 label + serif 18/1.3 line (03a "Step 1 — Connect once"). */
export function AsideCaption({
  kicker,
  text,
}: {
  kicker: ReactNode;
  text: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-[12px] font-medium leading-[15px] tracking-[0.01em] text-ink-3">
        {kicker}
      </span>
      <p className="font-display text-[15px] leading-[1.3] text-ink md:text-[18px]">{text}</p>
    </div>
  );
}

export function PanelChip({ children }: { children: ReactNode }) {
  return <LiveChip>{children}</LiveChip>;
}
