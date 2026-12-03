# Do You Really? — Project Plan

A free browser extension. It makes online shoppers wait before they buy. Users who decline a purchase earn credits. Credits buy items for Bandit, a raccoon, and his den.

- License: MIT. Open source. No server. No analytics. No data collection.
- Funding: donations only (GitHub Sponsors, Ko-fi). The gate is never paywalled.
- Status: M3 complete. Bandit, his shop, and the den are live. Store launch is milestone M5.

## 1. Product principles

1. The user owns the tool. All data stays in the browser.
2. Fail open. Never break a real purchase.
3. The game rewards good decisions. It never punishes the user.
4. No affiliate links. No price tracking. No sponsorships.
5. Honesty first: this is a commitment device, not a vault.

## 2. Purchase gate (v1)

Default model: amount ladder, fires at checkout only. All values are configurable.

| Cart total | Behavior | Credits if declined |
|---|---|---|
| Under $25 | 10-second reflection, then unlock | 0 |
| $25 – $249.99 | 24 h wait, order locked | +25 |
| $250 and up | 72 h wait, order locked | +25 |
| Any amount | "I don't need it" button is always available | +10 |

Rules:

- The 10-second reflection shows Bandit. Research (Mandolfo 2022) lists distraction as a working nudge.
- "Yes, still want it" at the re-ask costs no credits. The game stays purely positive.
- The unlock after "Yes, still want it" lasts 10 minutes. Then the gate re-arms.
- Wait end: notification + toolbar badge + on-page banner ask "Still want it?".
- Essentials pass: 3 per week, non-accumulating. Each use logs site and amount. Allowlisted domains (groceries, pharmacy, utilities) pass without spending a pass. The default allowlist ships empty. Each user adds their own domains.
- Sale-event windows (Black Friday, Prime Day) can auto-extend waits. Off by default.
- Strict mode: changing thresholds or cooldowns requires a sentence the user wrote plus a 10-second hold. PIN optional.
- If detection fails or misfires, the purchase passes. A blocked real purchase is the worst failure.
- "Money kept" counts explicit decisions only. An expired unlock window is logged as "expired", not "resisted".
- The total is re-read at unlock, because carts change during a wait.

## 3. Credits and Bandit

- +10 per instant "I don't need it". +25 per wait that ends in "No".
- Streak: +10% per day with at least one resisted decision, cap ×2. Day boundary: local midnight.
- Daily cap: the first 3 rewarded decisions pay full credits. Later ones pay 1 token.
- Same site within 24 h: the second reward pays half.
- Rewards are flat. They never scale with price.
- Bandit never dies and never guilt-trips. He grows with good decisions.
- Lore: Bandit hoards the shiny things you did not buy. Milestone trophies appear in the den as the money-kept total grows.
- Shop: snacks, toys, den furniture, den expansions, weather themes, shiny trinkets. SVG + CSS only.
- Approved Bandit: Tracker on four paws, with a tapered muzzle, a split mask, and one small shoulder tuft. His full, low tail has two tufts.
- `assets/hollow.svg` contains the canonical figure and its animation pivots. `assets/icon.svg` uses the same face for the toolbar and checkout.
- Badges: "Resisted a sale", "30-day streak", "$500 kept", and more.
- Tuning target: 2 decisions per day buys a small item every few days. A den expansion takes weeks.
- Badges: "Resisted a sale", "30-day streak", "$500 kept". The best streak is tracked as an accumulator.
- v1 keeps all game state device-local. `storage.sync` carries settings only, so the 8 KB per-item limit holds with a wide margin.

## 4. Detection and enforcement

Three layers:

1. Generic heuristics: URL patterns (`/checkout`, `/cart`, `/payment`), order-button text, payment form fields, iframe detection.
2. Curated site pack: per-merchant button selectors and price selectors. It ships inside the build and updates with releases. It holds data only. It never holds executable code.
3. Backstop: `declarativeNetRequest` session rules block known order-submit endpoints while a site is locked. Rules are removed at unlock.

Safety:

- Payment-provider pages and iframes (Stripe, PayPal, Adyen, Braintree, checkout.com) are excluded. The extension never touches payment fields.
- Misblock feedback: the user marks a false positive. That element is excluded next time.
- Price fallback: if the cart total cannot be read, the interstitial asks the user for the amount.

## 5. Storage and API budget (verified)

| Resource | Limit | Use |
|---|---|---|
| `storage.local` | 10 MB | ledger, Bandit state, site pack |
| `storage.sync` | 100 KB total, 8 KB per item | settings, thresholds, credit total. No art here. |
| DNR session rules | thousands available | 1–5 rules per locked site |
| `alarms` | 500 active (Chrome 117+) | one per pending wait, removed on fire |

- Timers are timestamps in storage, not in-memory clocks. They survive restarts.
- The MV3 service worker stays idle. Alarms wake it.
- Alarm hygiene: remove each alarm when it fires.

## 6. Platform matrix

| Platform | Status | Notes |
|---|---|---|
| Chrome, Edge, Brave, Arc (desktop) | v1 | MV3, Chrome Web Store ($5 once) |
| Firefox desktop | v1 | MV3. Declare `data_collection_permissions: { required: ["none"] }` (rule from 2025-11-03). WXT defaults Firefox to MV2; our scripts force `--mv3`. AMO free. |
| Firefox Android, Edge Android, Vivaldi 8.2+ | v1, same build | mobile QA pass; responsive interstitial |
| Samsung Internet | not v1 | its own catalog only |
| Chrome Android, Brave Android, Opera Android | not possible | no extension support |
| Safari iOS/macOS | v1.5 | Apple Developer Program $99/yr + container app. Verify Orion browser as a shortcut. |

## 7. Compliance and policy checklist

- CWS: one-time $5 registration. No affiliate links (post-Honey policy, March 2025). Privacy policy is required even with no collection.
- Trader verification (EU DSA): donations may classify the publisher as a trader. Plan A: submit as non-trader, keep donate links off the store listing (GitHub and README only). Plan B: complete trader verification if Google requires it. Decide at submission.
- AMO: free. Declare no data collection. Justify broad host access in review notes.
- Edge Add-ons: free.
- Legal pages: privacy policy, terms, donation disclosure. Add "not medical advice" plus links to support resources for problem spending.

## 8. Roadmap

| Milestone | Delivers | Acceptance |
|---|---|---|
| M0 Scaffold | WXT + TypeScript repo, MIT, README, popup shell, CI | `wxt build` passes for Chrome and Firefox |
| M1 Gate | interstitial, ladder, wait storage, alarms, unlock window, essentials pass, strict mode | waits survive restart; fail-open test passes on a fake checkout fixture |
| M2 Ledger | decision log, credits, streaks, stats page, JSON export/import, strict-mode sentence | credit rules covered by unit tests |
| M3 Bandit | pet screen, shop, one den, placeholder SVG art, reduced-motion mode | no `storage.sync` item above 8 KB |
| M4 Site pack | ~20 merchants, price selectors, DNR backstop, misblock feedback | no payment-provider page touched; rules removed at unlock |
| M5 Launch | store listings, landing page (GitHub Pages), donate links, onboarding wizard, WCAG AA pass, mobile QA, launch checklist | approved on CWS, AMO and Edge Add-ons |

Launch checklist targets: No Buy communities, r/Frugal, Product Hunt, deinfluencing creators, New Year resolution season.

## 9. Known limitations (document in README)

- Incognito windows: the extension does not run there unless the user allows it.
- Uninstall always works. The tool is friction, not a vault.
- `storage.sync` does not sync on Firefox Android. That device is local-only.
- Data is per browser profile. No cross-browser sync in v1.
- Auto-renewed subscriptions and in-app purchases are out of reach, by design.
- Site pack entries rot as merchants change their pages.

## 10. Risks

| Risk | Level | Mitigation |
|---|---|---|
| False positive blocks a real purchase | high impact | fail-open policy, essentials pass, misblock feedback |
| Credit farming | low harm (credits have no real value) | flat rewards, daily cap, decay |
| Site pack rot | certain over time | community PRs, generic heuristics, misblock feedback |
| Store review delays fixes | medium | pack ships in build, biweekly releases |
| EU trader verification demand | medium | Plan A/B in section 7 |
| Shopping-extension distrust (post-Honey) | medium | local-only, no affiliates, open source, honest copy |
| Annoyance leads to uninstall | the main risk | onboarding presets, essentials pass, light defaults |

## 11. Open questions

- Show the work-hours framing in the interstitial? CartFreeze uses it; test in M1 copy.
- Multi-currency parsing rules. English first, i18n structure from M1.
- Orion on iOS as a no-Apple-account distribution path. Verify at v1.5.
- Sync of active timers across devices. Needs an opt-in account. Decide in v2.
- Success metrics without telemetry: store reviews and download counts only. Accept for v1.

## 12. Glossary

- Gate: the interception at checkout.
- Wait: the locked period before the re-ask.
- Decision: an explicit "I don't need it" or a "No" at the re-ask. Only decisions earn credits.
- Essentials pass: a weekly bypass for needs.
- Site pack: the per-merchant selector data shipped with the build.
- Bandit: the raccoon pet.
- Den: Bandit's environment. It grows with credits.
