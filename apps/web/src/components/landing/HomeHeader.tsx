"use client";

import { useEffect, useRef, useState } from "react";
import { Header } from "../chrome/Header";
import s from "./landing.module.css";

/**
 * The shared marketing header laid over the hero (01 Home). On phones the M1 Cover has its own
 * top bar (logo + live pill), so the header stays hidden until the cover has scrolled away, then
 * slides in as the usual sticky bar with the menu (a product need: navigation below the cover).
 *
 * The mockup only draws the header over the hero, so once the page is scrolled the sticky bar
 * tucks away while reading down (sections keep their full top) and comes back on any scroll up.
 */
export function HomeHeader() {
  const [past, setPast] = useState(false);
  const [tucked, setTucked] = useState(false);
  const lastY = useRef(0);
  useEffect(() => {
    const on = () => {
      const y = window.scrollY;
      setPast(y > window.innerHeight * 0.8);
      const dy = y - lastY.current;
      if (y < 160) setTucked(false);
      else if (dy > 4) setTucked(true);
      else if (dy < -4) setTucked(false);
      lastY.current = y;
    };
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return (
    <div
      className={`${past ? "contents" : "max-md:hidden md:contents"} ${s.navIn} ${s.tuck}`}
      data-tucked={tucked || undefined}
      onFocusCapture={() => setTucked(false)}
    >
      <Header overlay />
    </div>
  );
}
