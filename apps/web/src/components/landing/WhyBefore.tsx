import { Check, CircleQuestion, Minus, Timer } from "./icons";
import { RevealSection, Rv } from "./motion";

const ROWS: readonly (readonly [string, string, string])[] = [
  ["When can I bet?", "Fixed 5 & 15-minute windows ¹", "Any moment, no timer: price decides"],
  ["What can I bet on?", "Up or down from the window’s opening price", "Any two prices you pick, on SOL, ETH or BTC ²"],
  ["Who sets the odds?", "Thin books; bots take the spread", "The geometry of your two prices"],
  ["How is it settled?", "An oracle reading at window close", "First touch of the Phoenix mark price"],
  ["Can I leave early?", "Sell into a thin book", "Cash out at the live value"],
  ["What does it cost?", "Fees up to 1.56% per trade ¹", "Shown up front, itemised ³"],
];

const NOTES: readonly (readonly [string, string])[] = [
  ["¹", "Fixed-window crypto up/down markets on leading prediction venues; fee peak per their public fee schedules, Dec 2026."],
  ["²", "The Phoenix perp markets Before supports today; prices read live from the Phoenix perp API."],
  ["³", "Phoenix taker fee and the Before fee appear as separate lines on the ticket before you confirm."],
];

/**
 * 01 Home — Why Before (v0QiZ / dark DdEBP): paper band, 128 × 56, copy (440) beside the ledger
 * (792): "The question · Time-slot markets · Before", the Before column on a sage-soft highlight.
 */
export function WhyBefore() {
  return (
    <RevealSection id="why-before" aria-labelledby="why-title" className="band-paper scroll-mt-16">
      <div className="page flex flex-col gap-12 py-[72px] md:py-[128px] lg:flex-row lg:gap-24">
        <div className="flex flex-col gap-7 lg:w-[440px] lg:shrink-0">
          <Rv i={0} as="p" className="text-[14px] leading-[17px] text-ink-3">
            Why Before
          </Rv>
          <Rv i={1} as="h2" id="why-title" className="t-h2 text-ink">
            <span className="block lg:whitespace-nowrap">The five-minute bet,</span>
            <span className="block italic text-ink-2">without the limits.</span>
          </Rv>
          <Rv i={2} as="p" className="text-[17px] leading-[27px] text-ink-2">
            Short up-or-down markets are the fastest-growing bet in prediction markets. We kept what people love about them and removed what holds them back.
          </Rv>
        </div>

        <Rv i={3} className="min-w-0 flex-1">
          <ul className="flex flex-col border-t border-line-2 md:hidden">
            {ROWS.map(([q, them, us]) => (
              <li key={q} className="flex flex-col gap-2.5 border-b border-line py-4">
                <span className="text-[15px] font-medium leading-[18px] text-ink">{q}</span>
                <span className="flex items-start gap-2 text-[14px] leading-[18px] text-ink-3">
                  <Minus size={14} className="mt-0.5 shrink-0" />
                  <span>
                    <span className="sr-only">Time-slot markets: </span>
                    {them}
                  </span>
                </span>
                <span className="flex items-start gap-2 rounded-[8px] bg-up-soft px-2.5 py-2 text-[14px] font-medium leading-[18px] text-ink">
                  <Check size={15} className="mt-px shrink-0 text-up" />
                  <span>
                    <span className="sr-only">Before: </span>
                    {us}
                  </span>
                </span>
              </li>
            ))}
          </ul>
          <div className="max-md:hidden">
            <div className="relative">
              <span aria-hidden="true" className="absolute inset-y-0 left-[65.66%] right-0 rounded-[12px] border border-line bg-up-soft" />
              <table className="relative w-full border-collapse text-left">
                <caption className="sr-only">Before compared with time-slot prediction markets</caption>
                <thead>
                  <tr className="border-b border-line-2">
                    <th scope="col" className="w-[30.3%] py-4 font-normal">
                      <span className="flex items-center gap-2 text-[13px] leading-4 text-ink-3">
                        <CircleQuestion size={15} /> The question
                      </span>
                    </th>
                    <th scope="col" className="w-[35.4%] py-4 font-normal">
                      <span className="flex items-center gap-2 text-[13px] leading-4 text-ink-3">
                        <Timer size={15} /> Time-slot markets
                      </span>
                    </th>
                    <th scope="col" className="px-5 py-4 font-normal">
                      <span className="flex items-center gap-2.5">
                        <span aria-hidden="true" className="flex gap-[3px]">
                          <span className="size-2 rounded-full bg-up" />
                          <span className="size-2 rounded-full bg-down" />
                        </span>
                        <span className="font-serif text-[22px] leading-[21px] text-ink">Before</span>
                      </span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {ROWS.map(([q, them, us]) => (
                    <tr key={q} className="border-b border-line">
                      <th scope="row" className="py-5 pr-4 text-[15px] font-medium leading-[18px] text-ink">
                        {q}
                      </th>
                      <td className="py-5 pr-4">
                        <span className="flex items-center gap-2 text-[15px] leading-[18px] text-ink-3">
                          <Minus size={14} className="shrink-0" />
                          {them}
                        </span>
                      </td>
                      <td className="px-5 py-5">
                        <span className="flex items-center gap-2.5 text-[15px] font-medium leading-[18px] text-ink">
                          <Check size={15} className="shrink-0 text-up" />
                          {us}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="flex flex-col gap-1 pt-5">
            <p className="text-[12px] leading-[15px] text-ink-3">Sources</p>
            {NOTES.map(([mark, text]) => (
              <p key={mark} className="flex gap-2">
                <span className="text-[12px] leading-[17px] text-ink-3">{mark}</span>
                <span className="text-[12px] leading-[17px] text-ink-3">{text}</span>
              </p>
            ))}
          </div>
        </Rv>
      </div>
    </RevealSection>
  );
}
