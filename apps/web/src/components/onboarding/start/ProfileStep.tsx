"use client";

import { useId, useRef, useState } from "react";
import { useBetAlerts } from "@/components/bets/use-bet-alerts";
import { level, pct, price as fmtPrice, usd, usdShort } from "@/lib/format";
import { useWallet } from "@/lib/wallet/WalletProvider";
import { Art } from "../../ui/Art";
import { Grain } from "../../ui/Grain";
import { RangeTrack } from "../../ui/BetCard";
import { ArrowLeft, Check, TextArrow } from "../../ui/icons";
import { EXAMPLE_STAKE, useLiveMarket } from "../data";
import { CircleCheck } from "../icons";
import { DASH, PendingValue, Switch, WalletChip } from "../parts";
import { PriceLine, priceRange, useBox } from "../PriceLine";
import {
  AVATAR_NOTES,
  AVATARS,
  HANDLE_RE,
  useProfile,
  type AvatarId,
} from "../profile-store";
import { AsideCaption, FormHead, GroupHead, StartShell } from "./StartShell";

/** The Blink preview card on the 03b panel: your @handle on a live SOL bet card. */
function BlinkPreview({
  handle,
  avatar,
}: {
  handle: string;
  avatar: AvatarId;
}) {
  const sol = useLiveMarket("SOL");
  const ref = useRef<HTMLDivElement>(null);
  const { w, h } = useBox(ref);
  const lv = sol.levels;
  const r = lv
    ? priceRange(sol.closes, [lv.upper, lv.lower], 0.12)
    : { lo: 0, hi: 1 };
  const yOf = (p: number) => ((r.hi - p) / (r.hi - r.lo)) * h;
  const ready =
    w > 0 && h > 0 && lv !== null && sol.mark !== undefined && sol.closes.length > 1;
  const uniforms: Record<string, number> =
    ready && lv
      ? { u_target: 1 - yOf(lv.upper) / h, u_floor: 1 - yOf(lv.lower) / h }
      : { u_target: -1, u_floor: -1 };
  const fill =
    AVATARS.find((a) => a.id === avatar)?.fill ?? "profileSetup.blinkAvatar";
  const q = sol.quote;
  return (
    <div
      className="flex w-[340px] max-w-full flex-col overflow-hidden rounded-card border border-line bg-card shadow-float"
      aria-label="Preview of a shared bet"
    >
      <div className="flex items-center gap-2.5 border-b border-line px-[18px] py-[14px]">
        <Grain fill={fill} radius={999} className="size-[30px] shrink-0" />
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-[14px] font-semibold leading-[17px] text-ink">
            @{handle || "you"}
          </span>
          <span className="text-[12px] font-medium leading-[15px] tracking-[0.01em] text-ink-3">
            Shared a bet
          </span>
        </span>
      </div>
      {/* isolate: the grain layer (z −1) must paint above the card's paper, not behind it. */}
      <div ref={ref} className="relative isolate h-[132px] border-b border-line">
        <Grain
          fill="profileSetup.blinkLevelField"
          layer
          radius={0}
          uniforms={uniforms}
        />
        {ready && lv && sol.mark !== undefined ? (
          <>
            {/* Crisp level rules (the field shader's lines are soft at this size). */}
            <span
              aria-hidden="true"
              className="absolute inset-x-0 h-px bg-up"
              style={{ top: Math.round(yOf(lv.upper)) }}
            />
            <span
              aria-hidden="true"
              className="absolute inset-x-0 h-px bg-down"
              style={{ top: Math.round(yOf(lv.lower)) }}
            />
            <PriceLine
              className="absolute inset-0"
              values={sol.closes}
              lo={r.lo}
              hi={r.hi}
              nowAt={0.8}
              width={w}
              height={h}
              lineWidth={1.25}
            />
            <span
              className="absolute right-[22px] font-mono text-[12px] font-medium leading-[14px] text-up-text"
              style={{ top: yOf(lv.upper) - 15 }}
            >
              {level(lv.upper)}
            </span>
            <span
              className="absolute right-[22px] font-mono text-[12px] font-medium leading-[14px] text-down-text"
              style={{ top: yOf(lv.lower) + 3 }}
            >
              {level(lv.lower)}
            </span>
          </>
        ) : (
          <span
            role="status"
            className="absolute inset-x-0 top-[38%] text-center text-[12px] leading-[15px] text-ink-3"
          >
            {sol.candlesFailed
              ? "Price history unavailable · retrying"
              : "Loading SOL prices…"}
          </span>
        )}
        <span className="absolute bottom-[7px] left-3 inline-flex items-center gap-1.5 rounded-[5px] border border-line bg-glass px-2 py-[3px] font-mono text-[11px] leading-[14px] text-ink">
          <span aria-hidden="true" className="size-[5px] rounded-full bg-up" />
          SOL{sol.mark !== undefined ? ` ${fmtPrice(sol.mark, sol.tick)}` : ""} ·
          live
        </span>
      </div>
      <div className="flex flex-col gap-3 px-[18px] pb-[18px] pt-4">
        <span className="text-[13px] leading-4 text-ink-3">Will SOL hit</span>
        <span className="font-display text-[28px] leading-none tracking-[-0.8px]">
          <span className="num text-up">{lv ? level(lv.upper) : DASH}</span>{" "}
          <span className="before-word">before</span>{" "}
          <span className="text-down">
            <span className="num">{lv ? level(lv.lower) : DASH}</span>?
          </span>
        </span>
        {lv && sol.mark !== undefined ? (
          <RangeTrack floor={lv.lower} target={lv.upper} now={sol.mark} />
        ) : (
          <span className="h-3.5" />
        )}
        <div className="flex items-center justify-between gap-3">
          <span className="text-[12px] !leading-[15px] text-ink-2">
            {q ? (
              <>
                <span className="num">{pct(q.chance)}</span> · <span className="num">{usdShort(EXAMPLE_STAKE)}</span> <TextArrow />
                <span className="sr-only">pays</span> <span className="num">{usd(q.outcomes.getBackIfTarget)}</span>
              </>
            ) : sol.quoteStatus === "retrying" ? (
              "Live quote unavailable · retrying"
            ) : (
              <PendingValue status={sol.quoteStatus} width={110} />
            )}
          </span>
          <span
            aria-hidden="true"
            className="rounded-full bg-ink px-[14px] py-[7px] text-[12px] font-medium leading-[15px] text-on-ink"
          >
            Join bet
          </span>
        </div>
      </div>
    </div>
  );
}

/**
 * 03b Profile (pFEhd / sz7ft): username, display name, one of six generative avatars and the
 * public-feed switch, previewed live on a shared-bet card over the two-tides panel. Optional
 * (user fix #3): "Skip" moves on without saving anything. Before has no
 * profile server yet: the profile is saved in this browser for this wallet (profile-store.ts).
 * "Price near my level" is the real in-browser alert used on My bets (use-bet-alerts).
 */
export function ProfileStep({
  onBack,
  onDone,
}: {
  onBack: () => void;
  onDone: () => void;
}) {
  const wallet = useWallet();
  const address = wallet.account?.address ?? null;
  const { profile, save } = useProfile(address);
  const alerts = useBetAlerts([]);
  const [handle, setHandle] = useState(profile?.handle ?? "");
  const [displayName, setDisplayName] = useState(profile?.displayName ?? "");
  const [avatar, setAvatar] = useState<AvatarId>(
    profile?.avatar ?? "level-field",
  );
  const [publicFeed, setPublicFeed] = useState(profile?.publicFeed ?? true);
  const [focused, setFocused] = useState(false);
  const [touched, setTouched] = useState(false);
  const handleId = useId();
  const nameId = useId();
  const valid = HANDLE_RE.test(handle);
  const showError = touched && !valid;

  function submit() {
    setTouched(true);
    if (!valid) return;
    save({ handle, displayName: displayName.trim(), avatar, publicFeed });
    onDone();
  }

  const selected = AVATARS.find((a) => a.id === avatar) ?? AVATARS[1];

  const form = (
    <form
      className="flex flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <FormHead
        title="Make it yours"
        sub="Optional: this is how you appear on shared bets. You can skip it and add it later."
      />

      <div className="flex flex-col gap-2">
        <GroupHead
          label="Username"
          meta="Public · Shown on shared bets"
          htmlFor={handleId}
        />
        <div
          className={`rounded-[15px] p-[3px] transition-colors ${focused ? "bg-ink-a1" : ""}`}
        >
          <div
            className={`flex h-12 items-center gap-0.5 rounded-btn bg-card px-4 ${
              showError
                ? "shadow-[inset_0_0_0_1.5px_var(--c-down)]"
                : focused
                  ? "shadow-[inset_0_0_0_1.5px_var(--c-ink)]"
                  : "shadow-[inset_0_0_0_1px_var(--c-line-2)]"
            }`}
          >
            <span
              aria-hidden="true"
              className="text-[16px] leading-[19px] text-ink-3"
            >
              @
            </span>
            <input
              id={handleId}
              value={handle}
              onChange={(e) =>
                setHandle(e.target.value.replace(/^@/, "").slice(0, 20))
              }
              onFocus={() => setFocused(true)}
              onBlur={() => {
                setFocused(false);
                setTouched(true);
              }}
              autoComplete="username"
              spellCheck={false}
              maxLength={20}
              placeholder="yourname"
              aria-invalid={showError}
              aria-describedby={`${handleId}-help`}
              className="min-w-0 flex-1 bg-transparent text-[16px] leading-[19px] text-ink outline-none placeholder:text-ink-3"
            />
            {valid ? (
              <span className="flex items-center gap-1.5 text-[13px] leading-4 text-up-text">
                <Check size={14} /> Valid
              </span>
            ) : null}
          </div>
        </div>
        <div
          id={`${handleId}-help`}
          className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[13px] leading-4"
        >
          {valid ? (
            <span className="flex items-center gap-1.5 text-up-text">
              <CircleCheck size={13} /> @{handle} looks good
            </span>
          ) : showError ? (
            <span className="text-down-text">
              {handle.length < 3
                ? "At least 3 characters."
                : "Only letters, numbers and underscores."}
            </span>
          ) : (
            <span className="text-ink-3">Saved on this device for now.</span>
          )}
          <span className="text-ink-3">
            Letters, numbers, underscores · {handle.length} / 20
          </span>
        </div>
      </div>

      <div className="flex flex-col gap-2.5">
        <GroupHead label="Display name" meta="Optional" htmlFor={nameId} />
        <input
          id={nameId}
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value.slice(0, 40))}
          placeholder="How friends know you"
          autoComplete="nickname"
          className="h-12 rounded-btn border border-line-2 bg-card px-4 text-[16px] leading-[19px] text-ink outline-none transition-colors placeholder:text-ink-3 focus:border-ink"
        />
      </div>

      <fieldset className="flex flex-col gap-2.5">
        <legend className="contents">
          <GroupHead
            label="Avatar"
            meta={`${AVATARS.length} GENERATIVE · ALWAYS MOVING`}
          />
        </legend>
        <div
          className="flex items-center justify-between gap-1"
          role="radiogroup"
          aria-label="Avatar"
        >
          {AVATARS.map((a) => {
            const on = a.id === avatar;
            return (
              <button
                key={a.id}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={a.label}
                onClick={() => setAvatar(a.id)}
                className={`relative size-[52px] shrink-0 rounded-full p-1 transition-shadow sm:size-[62px] ${on ? "shadow-[inset_0_0_0_2px_var(--c-ink)]" : "hover:shadow-[inset_0_0_0_1px_var(--c-line-2)]"}`}
              >
                <Grain
                  fill={a.fill}
                  className="size-full rounded-full border border-line"
                  // The dot matrix's cell size is in device pixels: at 1× it draws design.pen's
                  // ~11 cells across with the path, rows and ringed now dot readable.
                  {...(a.id === "dot-matrix" ? { maxDpr: 1 } : {})}
                />
                {on ? (
                  <span
                    aria-hidden="true"
                    className="absolute -right-0.5 -top-0.5 inline-flex size-5 items-center justify-center rounded-full border-2 border-canvas bg-ink text-on-ink"
                  >
                    <Check size={11} strokeWidth={2.5} />
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
        <p className="text-[13px] leading-4 text-ink-3">
          Selected: {selected.label} — {AVATAR_NOTES[selected.id]}.
        </p>
      </fieldset>

      <div className="flex flex-col gap-2.5">
        <GroupHead label="Visibility" meta="Change anytime" />
        <div className="flex items-center gap-4 rounded-btn border border-line bg-card px-4 py-[14px]">
          <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
            <span className="text-[15px] font-medium leading-[18px] text-ink">
              Show my bets in the public feed
            </span>
            <span className="text-[13px] leading-4 text-ink-3">
              Others see your levels and result — never your balance.
            </span>
          </span>
          <Switch
            checked={publicFeed}
            onChange={setPublicFeed}
            label="Show my bets in the public feed"
          />
        </div>
      </div>

      <div className="flex items-center justify-between pt-1.5">
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-1.5 rounded-sm text-[15px] font-medium leading-[18px] text-ink-2 hover:text-ink"
        >
          <ArrowLeft size={15} /> Back
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onDone}
            className="inline-flex h-11 items-center rounded-full px-4 text-[15px] font-medium leading-[18px] text-ink-2 hover:text-ink"
          >
            Skip
          </button>
          <button
            type="submit"
            className="btn btn-primary px-10 py-[14px] text-[15px] leading-[18px]"
          >
            Continue
          </button>
        </div>
      </div>
    </form>
  );

  const aside = (
    <>
      <div className="h-[240px] w-full overflow-hidden rounded-float border border-line">
        <Art name="keys" alt="" className="size-full" />
      </div>
      <AsideCaption
        kicker="Public profile · Private keys"
        text="Your name is public. Your keys never are — your wallet address stays hidden unless you share it."
      />
      <div className="flex flex-col gap-2.5">
        <GroupHead label="Alerts" meta="While Before is open" />
        <div className="flex flex-col rounded-btn border border-line bg-card">
          <div className="flex items-center gap-4 px-4 py-[14px]">
            <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
              <span className="text-[14px] font-medium leading-[17px] text-ink">
                Price near my level
              </span>
              <span className="text-[13px] leading-4 text-ink-3">
                SOL within <span className="num">2%</span> of your target or floor
              </span>
            </span>
            <Switch
              checked={alerts.near}
              onChange={alerts.setNear}
              label="Alert me when the price is near my level"
            />
          </div>
          <div className="flex items-center gap-4 border-t border-line px-4 py-[14px]">
            <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
              <span className="flex items-center gap-2 text-[14px] font-medium leading-[17px] text-ink">
                Bet settled
                <span className="rounded-full bg-ink-a1 px-[7px] py-px text-[12px] font-medium leading-[15px] text-ink-2">
                  Soon
                </span>
              </span>
              <span className="text-[13px] leading-4 text-ink-3">
                The moment a bet touches a level
              </span>
            </span>
            <Switch
              checked={false}
              onChange={() => undefined}
              label="Alert me when a bet settles (coming soon)"
              disabled
            />
          </div>
        </div>
      </div>
    </>
  );

  return (
    <StartShell
      step={1}
      fill="profileSetup.twoTidesPanel"
      mobileFill="profileSetup.twoTidesPanel"
      caption={{
        text: "Your name travels with every bet you share.",
        meta: "Fig. 2 — Two tides · Generative, live",
      }}
      panelExtra={
        <div className="absolute inset-x-0 top-[28.8%] flex justify-center px-6">
          <BlinkPreview handle={handle} avatar={avatar} />
        </div>
      }
      mobileExtra={
        <div className="absolute inset-0 flex items-center justify-center px-5">
          <div
            className="flex w-full max-w-[300px] items-center gap-3 rounded-card border border-line bg-card px-4 py-3.5 shadow-float"
            aria-label="How you appear on shared bets"
          >
            <Grain fill={selected.fill} radius={999} className="size-10 shrink-0" />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="truncate text-[15px] font-semibold leading-[18px] text-ink">
                @{handle || "yourname"}
              </span>
              <span className="truncate text-[12px] leading-[15px] text-ink-3">
                {displayName.trim() || "Shared a bet"}
              </span>
            </span>
          </div>
        </div>
      }
      topRight={address ? <WalletChip address={address} /> : null}
      onBack={onBack}
      form={form}
      aside={aside}
    />
  );
}
