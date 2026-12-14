# Do You Really? — Project Plan

A free browser extension. It makes online shoppers wait before they buy. Users who decline a purchase earn credits. Credits buy items for Bandit, a raccoon, and his den.

- License: MIT. Open source. No server. No analytics. No data collection.
- Funding: Optional donations through Ko-fi. The gate stays free.
- Status: desktop release candidate for the first public listings. M3 is complete locally. M4 and M5 are not complete.

## 1. Product principles

1. The user owns the tool. The publisher does not receive user data. See [PRIVACY.md](./PRIVACY.md) for browser sync details.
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
- Approval after a reflection, a wait, or a confirmed pass unlocks the exact hostname for the configured window. The default is 10 minutes. Later checkout steps do not extend the window or spend another pass.
- Close stale prompts on that hostname without replaying their actions. Dismissal and decline must not unlock checkout.
- Wait end: notification + toolbar badge + on-page banner ask "Still want it?".
- **Paused carts** shows open waits and carts that are ready for a decision. Show the domain, saved total, and pause times.
- Keep one wait per store domain. Open a known public cart path or the store homepage. Do not store product lists, queries, or checkout IDs.
- Essentials pass: 3 per week, non-accumulating. Each use logs site and amount. Allowlisted domains (groceries, pharmacy, utilities) pass without spending a pass. The default allowlist ships empty. Each user adds their own domains.
- Sale-event windows (Black Friday, Prime Day) can auto-extend waits. Off by default.
- Strict mode: changing thresholds or cooldowns requires a sentence the user wrote plus a 10-second hold. PIN optional.
- If detection fails or misfires, the purchase passes. A blocked real purchase is the worst failure.
- "Money kept" counts explicit decisions only. An expired unlock window is logged as "expired", not "resisted".
- The total is re-read at unlock, because carts change during a wait.

### Savings handoff

- After an explicit decline, offer a shortcut to the savings section in Settings. Do not open a bank automatically.
- Suggest a small amount the user can afford. Do not suggest the cart total or treat it as money transferred.
- Ship a curated list of public bank homepages. Use HTTPS and exclude listed hosts and their subdomains from the checkout script.
- Send no cart amount, merchant name, or referrer to the bank. Do not accept custom bank URLs or use sign-in links.
- Store only the bank choice or manual-app preference. Keep it device-local and out of backups and sync.
- If a bank is missing, ask the user to open their usual app or bookmark. Do not collect account details or move money.
- Before adding a bank, check that the address is its public homepage. Verify any redirects and use the correct country entry.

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
| `storage.sync` | 100 KB total, 8 KB per item | checkout settings only |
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
| Firefox Android, Edge Android, Vivaldi 8.2+ | planned | Test real devices and confirm store availability before listing support. |
| Samsung Internet | not v1 | its own catalog only |
| Chrome Android, Brave Android, Opera Android | not possible | no extension support |
| Safari iOS/macOS | v1.5 | Apple Developer Program $99/yr + container app. Verify Orion browser as a shortcut. |

## 7. Compliance and policy checklist

- CWS: one-time $5 registration. No affiliate links (post-Honey policy, March 2025). Privacy policy is required even with no collection.
- Trader verification (EU DSA): the publisher must confirm the correct status in the store dashboards. Do not infer status from free distribution.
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

Before public submission, review checkout behavior on real merchants without submitting orders. Recheck bank destinations after a change to the directory.
Complete the accessibility review, including keyboard use, screen readers, zoom, color contrast, and reduced motion. Do not claim WCAG AA compliance before the review.
Limit the debut to desktop and documented checkout behavior. Defer mobile support and merchant exceptions.

### Desktop debut checks (0.1.2)

- Both store ZIPs contain packaged code and artwork. The package declares no production npm dependencies. The shipped scripts contain no analytics SDK or network transport calls. CI checks the permissions, Firefox data declaration, and transport calls in both builds.
- The extension page policy blocks network connections and remote resources. It does not prevent a user from following an external link. Browser settings sync is separate from publisher data collection.
- The bank recheck covered all 23 previously inconclusive links. Nine returned HTTP 200 directly. A second service returned the public pages for 13 more, including BMO Canada. [ING Belgium identifies its official domain](https://assets.ing.com/m/6244185bf9528a54/original/Terms-of-use-ING-site-EN.pdf); the direct homepage request timed out. The UBS entry now opens the Swiss homepage.
- In qikfox at 200% zoom, the checkout dialog fit without horizontal overflow. With Windows Narrator running, the dialog, amount, and decision controls exposed their names. Tab reached the actions. Enter opened pass confirmation. Dismissal returned focus to the order button. This was not a full spoken-output or WCAG audit.

### Romanian release check (0.5.0)

- Apply the [checkout and package checks below](#chrome-release-check-041) to the new ZIP.
- Verify the bundled Romanian catalog and its substitutions. Test Romanian order labels with another interface language.
- Check a RON decline in FakeMart. It can earn credits but cannot increase USD or CAD savings.
- Check a total marked only *lei*. Keep the amount and ask for the currency unless the receipt identifies RON or MDL.
- The fixtures do not certify a live Romanian merchant or native browser language selection.

### Chrome release check (0.4.1)

- Test the Chrome upload ZIP, not an unpacked development directory. CI checks permissions, top-frame scope, bank and payment exclusions, bundled locales, and local-only connections.
- At checkout, an elapsed wait keeps its original deadline. The decision uses the current receipt. Missing data requires input. The reminder can decline the labeled saved cart but cannot unlock a purchase.
- The background processes approvals and failed-wait recovery under the existing state lock. Only the requesting tab can replay its held action. A stale receipt or disabled control leaves the wait intact.
- The FakeMart DOM and storage tests cover failures, lost replies, concurrency, manual corrections, zero totals, CAD, and untracked purchases. They do not certify live merchants.
- Before submitting, verify the public policy and use the [current listing copy](./README.md#store-listing-copy).

### Chrome release check (0.4.0)

**Do not upload 0.4.0.** Its ZIP was reproducible, but the review found these blockers:

- A footnote can change the price: the parser reads `USD 19¹` as USD 191. A signed button price can lose its minus sign.
- Checkout uses the saved wait instead of checking the current receipt. A changed cart can show the old amount and currency before approval.
- A failed wait write closes the dialog. A user with no passes can reach the same failure on every attempt.

The exact Downloads ZIP passed the package privacy checks. Node.js 22.19.0 reproduced it byte-for-byte from the reviewer source archive. TypeScript and 297 tests passed. These checks do not cover the blockers above.

Version 0.4.1 supersedes this candidate. The original ZIP does not contain the fixes.

### Multilingual purchase guard (0.3.0)

- Isolated FakeMart replay in qikfox reproduced two 0.2.0 misses: a Portuguese button and an English button on a BRL cart.
- The 0.3.0 Chromium package paused both clicks and form submissions on a Portuguese control named by `aria-labelledby`.
- **Comprar agora → Finalizar pedido** spent one pass for one test order. Declining a BRL cart earned credits without changing either savings balance.
- The FakeMart check used packaged code and isolated data. It did not place a live order.
- The owner separately confirmed that the guard worked on Amazon.com.br in the checkout they tested. Other Amazon flows remain unverified.

### Canadian checkout pilot (0.2.0)

- The desktop packages include English, Canadian French and Brazilian Portuguese. Portuguese changes the interface only.
- English and French order buttons use the same gate. A bare dollar sign requires a currency choice. Savings stay separate for USD and CAD.
- The packaged Chromium checkout ran in qikfox against FakeMart with isolated storage and a simulated browser language. The test used the bundled catalogs.
- Tests covered explicit CAD and USD, a bare dollar sign, two-step approval, two competing tabs, and gate widths of 280 and 320 pixels.
- Native browser-language selection, the translated toolbar popups, and 200% zoom on the translated pages still need visual review. This is not evidence of coverage at Canadian merchants.

### Desktop merchant checks (US, English, USD)

The public cart check covered 39 retailers. Twenty-seven returned HTML, nine returned HTTP 403, and three timed out. None of these cart responses proved final checkout coverage.

| Evidence | Result |
|---|---|
| Populated guest checkout HTML | [Nalgene](https://nalgene.com/checkout/) uses **Place order securely**. [JOCO](https://www.jococups.com/usa/checkout/) uses **Place order**. Both pages contained an order form and a USD total. The suggested amount matched the displayed order total in both samples. |
| Final labels from merchant instructions | [Amazon](https://www.amazon.com/gp/help/customer/display.html?nodeId=TM0z2tvxdI4nu36ypt) and [Costco](https://customerservice.costco.com/app/answers/detail/a_id/762/) specify **Place your order**. [Etsy](https://help.etsy.com/hc/en-us/articles/360026831353-What-Payment-Methods-Can-I-Use-to-Check-Out-on-Etsy) and [Walgreens](https://www.walgreens.com/topic/help/shophelp/checkout_help.jsp) specify **Submit order**. |
| Previously missed labels from merchant instructions | [Apple](https://www.apple.com/shop/help/shopping_experience) specifies **Place Order Now**. [eBay](https://www.ebay.com/help/buying/paying-items/checkout?id=4036) specifies **Confirm and pay**. [Target](https://www.target.com/help/articles/orders-purchases/create-an-order) specifies **Place my order**. |
| Open checkout risks | [SHEIN](https://m.shein.com/us/How-to-order-a-276.html) describes **Place Order** before a separate **Purchase** step. Amazon describes **Buy Now** as a path to order review. Button text alone cannot identify the final step in either flow. |
| Hosted checkout | MVMT, Ridge, and ColourPop sent anonymous carts to Shop Pay. The check stopped at that boundary. Do not count the handoff as a successful pause. |

The label tests are in `utils/gate.test.ts`. A local qikfox replay used the packaged checkout script and isolated storage. It paused clicks and form submissions for nine merchant examples. It left 13 navigation and other controls alone. No test submitted a live order.

A local replay does not prove that a merchant delivers its order event to the top frame.
Track merchant-specific exceptions in [issue #1](https://github.com/Dauie/do-you-really/issues/1). An early pause alone does not need an exception.
Test blocked stores with merchant test accounts or checkouts that cannot charge a payment method. Do not click a live order button to test interception.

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
