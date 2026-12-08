# components/chrome — site chrome (exactly per design.pen)

| Component | File | Props | Mockup |
|---|---|---|---|
| `Header` | Header.tsx | `variant?` `"marketing"` \| `"app"` \| `"app-pills"` (default: by route), `overlay?` (marketing: float over the first section, `-mb-[76px] md:-mb-[97px]`) | marketing = 01 Home Nav `hopxH` (97 px); app = App Shell / Top Bar `nmG1W` (64 px, every app screen 04–14); `app-pills` is now an alias of app (UFWvJ retired) |
| `MobileTabBar` | MobileTabBar.tsx | — (rendered by `Header` for app variants, below md) | Tab Bar `A2JnT` (M3 M7 M8 M10) |
| `SiteFooter` | SiteFooter.tsx | — | 01 Home Footer `FBly7` |
| `ThemeToggle` | ThemeToggle.tsx | `bordered` (38 px paper circle), `className` | not in mockup; required (circular wave) |
| `ConnectButton` | ConnectButton.tsx | `label`, `look` primary\|paper\|link, `connectedAs` account\|none, `className` | "Sign in" / "Connect wallet" |
| `AccountMenu` (wallet/) | ../wallet/AccountMenu.tsx | `look` `"shell"` (avatar + sans balance + address + chevron, nmG1W Wallet Pill) \| `"pills"` (legacy; sage dot + Inter balance + address + night avatar) | wallet pills |
| `SimulationBanner`, `AppProviders` | — | unchanged | — |
| `SiteHeader`, `AppTopBar` | — | legacy shims | — |

Route → header variant (Header.tsx `variantFor`): `/markets`, `/m/*`, `/bets*`, `/leaderboard`, `/profile` → app (unified shell)
(pass `variant="app"` on the empty My Bets state, screen 14 uses the shell bar); everything else → marketing.
`/intro` and `/start` (02a–03d) render **no** global header: their screens carry their own logo (+ stepper).
Below md the app header is hidden and `MobileTabBar` floats at the bottom (body gets bottom padding automatically);
screens draw their own mobile page header (e.g. M3 "Good evening, calla / Markets" + balance pill).

**Nav & session (user fixes #2–#4):** every header and the phone tab bar read `nav.ts` (`NAV`: Markets · My bets ·
Leaderboard · Proof · Profile; `navActive`). The account slot is `SessionControl` ("Connect wallet" → the gate via
`useSession().connectWallet()`, the wallet pill, or the demo pill with reset/exit); it shows a placeholder until
`session.ready`. The marketing nav collapses into the menu sheet below lg; the app header hides the search below xl
and the alerts bell below lg. `ConnectButton` (raw wallet picker) stays for in-page "Sign in" links.
