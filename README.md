# Do You Really? 🦝

A free browser extension that makes you wait before you buy.

Click "Place order" and Do You Really? asks: do you need this, really?
Wait it out, then decide again. Decline a purchase, and Bandit the raccoon
earns trinkets for his den.

- Free forever. MIT license. No server, no analytics, no data collection.
- The purchase gate is never paywalled.
- The publisher does not receive your data. Read the [privacy policy](./PRIVACY.md) for storage and browser sync details.

Status: desktop release candidate for the first public store listings. The listings are not live. See [PLAN.md](./PLAN.md) for the launch checklist.

## Version 0.2.0 — Canadian pilot (review candidate)

Version 0.2.0 is the desktop release candidate for the Canadian pilot. The rest of this README describes version 0.1.2 and stays valid until 0.2.0 ships. The items below are new in 0.2.0.

### What changes in 0.2.0

- The gate recognizes French order buttons, for example **Passer la commande** and **Confirmer la commande**, next to the English labels.
- A total can state USD or CAD, for example `USD $189.00` or `CA$ 189,00`.
- A total with a bare `$` and no currency code, for example `$189.00`, is ambiguous. The gate asks the user: **Select USD or CAD**. The extension never infers the currency from the store name or the UI language.
- Declines add to separate USD and CAD savings totals. Both currencies earn the same credits for Bandit.
- The pause thresholds stay one set of numbers. They apply to USD and CAD separately, and the extension converts nothing.
- A total in another currency is outside the pilot. The gate does not parse it, and it does not suggest a market. The extension makes no claim about markets outside the United States and Canada.
- The interface follows the browser language: English (`en`), Canadian French (`fr`), or Brazilian Portuguese (`pt_BR`). English is the default. Brazilian Portuguese changes the interface only. It does not add BRL or Portuguese order buttons.
- Desktop is the only target. There is no mobile claim for this pilot.

### Store listing copy (0.2.0)

**English:** Do You Really? gives you a moment to think before you buy. Choose a short pause for small carts or a longer wait for larger ones. Return to a paused cart when you are ready. If you let it go, earn credits for Bandit the raccoon's den. The extension recognizes common English and French order buttons on desktop websites. It reads totals in USD and CAD. With a bare `$` total, it asks you to choose USD or CAD. Totals stay separate per currency, and the pause thresholds never convert amounts. The interface offers English, Canadian French, and Brazilian Portuguese; that choice is independent of the cart currency. Other currencies, other markets, and mobile checkout are not covered. No account, ads, or analytics. The publisher does not receive your checkout data.

**Canadian French :** Do You Really? vous fait patienter avant d'acheter. Choisissez une pause courte pour un petit panier ou une attente plus longue pour un panier plus grand. Revenez à un panier en pause quand vous êtes prêt. Si vous y renoncez, Bandit le raton laveur gagne des crédits pour sa tanière. L'extension reconnaît les boutons de commande courants en anglais et en français sur les sites de bureau. Elle lit les totaux en USD et en CAD. Devant un total en « $ » sans code de devise, elle vous demande de choisir USD ou CAD. Les totaux restent séparés par devise, et les seuils n'effectuent aucune conversion. L’interface est offerte en anglais, en français canadien et en portugais du Brésil; ce choix est indépendant de la devise du panier. Les autres devises, les autres marchés et le mobile ne sont pas couverts. Aucun compte, aucune publicité, aucune analyse. L'éditeur ne reçoit pas vos données de paiement.

### Manual currency tests (0.2.0)

Use FakeMart's **Test other checkout controls → Two-step checkout → Cart currency display** select:

1. Keep **USD $189.00 (explicit)**. Select **Buy now**. Check that the gate shows USD and does not ask for the currency.
2. Choose **$189.00 (bare $)**. Select **Buy now**. Check that the gate asks **Select USD or CAD** before the pause starts. Choose each value once.
3. Choose **CA$ 189,00 (fr-CA format, CAD)**. Check that the buttons read **Acheter maintenant** and **Passer la commande**. Select the button. Check that the gate reads CAD, and that a declined cart records its award under CAD, separate from USD.
4. In Settings, check **Cart amounts and unlock time**. The same numeral thresholds apply to USD and CAD. No conversion happens.
5. Check that the interface language follows the browser language in every page. Choosing CAD must not switch the UI, and a French UI must not imply CAD.

## Install (development)

```sh
npm ci
npm run dev          # loads the extension in a Chromium development profile
npm run dev:firefox  # loads the extension in Firefox
```

## Build the review packages

Give each changed review candidate a new version before packaging it. For fixes, use `npm version patch --no-git-tag-version`. For new features, use `npm version minor --no-git-tag-version`. Keep the same version when rebuilding the same candidate for another browser.

Use Node.js 22 LTS and npm. Run these commands from the source folder:

```sh
npm ci
npm run typecheck
npm test
npm run zip
npm run zip:firefox
NO_UPDATE_NOTIFIER=1 npx --no-install web-ext lint --source-dir .output/firefox-mv3 --warnings-as-errors
```

In PowerShell, set `$env:NO_UPDATE_NOTIFIER = '1'` before running the lint command without the shell prefix. This disables the developer tool’s update check. npm still contacts its registry to install dependencies.

WXT bundles the extension from source. It does not need credentials or a server. The ZIP files are in `.output/`.

| Package | Use |
|---|---|
| `do-you-really-<version>-chrome.zip` | Chrome Web Store and Microsoft Edge Add-ons |
| `do-you-really-<version>-firefox.zip` | Firefox Add-ons (AMO) |
| `do-you-really-<version>-sources.zip` | Source for AMO review. Extract it and run `npm ci` and `npm run zip:firefox` to rebuild. |

### Test before submission

- Chrome or Edge: extract the Chromium ZIP. Open `chrome://extensions` or `edge://extensions`. Turn on **Developer mode**. Select **Load unpacked** and choose the folder that contains `manifest.json`.
- Firefox 140 or later: open `about:debugging#/runtime/this-firefox`. Select **Load Temporary Add-on** and choose the Firefox ZIP. To test across browser restarts, use an AMO-signed review build.
- Use a new browser profile. Run FakeMart and follow the checklists below. No real purchase or bank account is necessary.
- Use the [issue tracker](https://github.com/Dauie/do-you-really/issues) for review notes. Include the browser version and steps. Do not attach private checkout data or a backup.

### Submit to the stores

1. Push the approved source and [privacy policy](./PRIVACY.md) to the public repository. Use the public policy URL in the store listing.
2. Prepare a store icon and screenshots that use FakeMart and test data. Do not use live checkout or bank details.
3. Upload the Chromium ZIP to the [Chrome Developer Dashboard](https://developer.chrome.com/docs/webstore/publish). First-time registration has a one-time fee. Choose public visibility for the debut.
4. Upload the same Chromium ZIP to [Microsoft Partner Center](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/publish-extension). Choose public visibility for the debut.
5. Submit the Firefox ZIP to [AMO](https://extensionworkshop.com/documentation/publish/submitting-an-add-on/) with the source ZIP. Choose a listed desktop release. Do not select Android for this debut.
6. Complete publisher and applicable trader verification in each dashboard. Wait for approval. Test the signed store installs before you announce them.

**Listing description (0.1.2, unchanged):** Do You Really? gives you a moment to think before you buy. Choose a short pause for small carts or a longer wait for larger ones. Return to a paused cart when you are ready. If you let it go, earn credits for Bandit the raccoon’s den. The extension recognizes common English order buttons on desktop websites and uses USD totals. Some stores and payment methods are not covered. No account, ads, or analytics. The publisher does not receive your checkout data.

**Privacy policy URL:** https://github.com/Dauie/do-you-really/blob/main/PRIVACY.md

**Reviewer test:** No account or payment method is necessary. Run `npm run fixture` from the source. Open `http://localhost:8099/checkout.html`. Under **Test other checkout controls → Two-step checkout**, select **Buy now**. Confirm a pass, then select **Place order**. FakeMart shows one test order. The extension must not ask for a second pass.

**Permission notes for reviewers:** The checkout script needs HTTP and HTTPS access because independent shops do not share one domain. It runs only in the top frame and excludes known payment and bank domains. Storage holds settings, waits, and local progress. Alarms end waits. Notifications tell the user when a wait ends. The extension does not send user data to the publisher or load remote code.

### Limits of the review build

- The gate recognizes common English order labels. It does not cover every merchant or checkout method. Cart amounts use USD. The 0.2.0 pilot adds CAD and French labels; see [Version 0.2.0](#version-020--canadian-pilot-review-candidate) above.
- The gate does not run in payment frames or on excluded payment domains. It cannot pause subscriptions that renew automatically or purchases made inside other apps.
- The browser must allow the extension in private windows before it can run there. Game progress does not sync between browser profiles.
- Desktop is the review target. Mobile store availability and device tests are not complete.
- This extension offers a reminder. It does not give medical or financial advice.

## Project layout

- `entrypoints/popup/` — toolbar summary and den link
- `entrypoints/den/` — Bandit, the shop, and the illustrated den
- `entrypoints/background/` — checkout decisions, wait alarms, badge, and notifications
- `assets/icon.svg` — base icon; all sizes are generated by `@wxt-dev/auto-icons`
- `PLAN.md` — product plan, milestones, and acceptance criteria

## Support the project

Select **Donate** in the popup or Bandit’s den. In Settings, select **Donate with Ko-fi**. You can also visit [Marching Bear Labs on Ko-fi](https://ko-fi.com/marchingbear) directly. Donations do not change features or credits.

## Manual test checklist (M1)

Run the fake store and the dev browser in two terminals:

```sh
npm run fixture   # FakeMart at http://localhost:8099
# Load the review package as described above, or run npm run dev.
```

1. Open http://localhost:8099. Check that **Continue to checkout**, **Apply coupon**, and **Sign in** do not open the gate. Click **Place order**. The gate opens and reads the cart as USD $189.00 (0.2.0) or $189.00 (0.1.2). Select **Wait 24 h**. The cart pauses for 24 hours, and the toolbar badge appears.
2. Restart the browser. Use a signed add-on for this step on Firefox. Select **Place order** to check that the wait continues.
3. Click "Buy now", type 19.99 in the gate. The 10-second reflection runs, then the checkout unlocks and the click goes through.
4. Check the count on **Use a pass** before confirming. With no passes left, check that **0 passes left** is disabled. You can still wait or decline.
5. In Settings, turn on strict mode. Try to lower the large threshold — the guard sentence and the 10-second hold are required.
6. Export a backup. Change a threshold. Import the backup. Strict mode must request the same sentence and hold.
7. Run `npm test`. A storage failure must not block an approved purchase. A decline must never submit an order.
8. Open the same expired wait in two tabs. Decline in one tab. Check for one reward and no remaining reminder.
9. Set three weekly passes in a test profile. Open the same store's pass confirmation in two tabs. Confirm in one tab. The other prompt must close without submitting. Check that only one pass was used.
10. In FakeMart, expand **Test other checkout controls**. Under **Two-step checkout**, select **Buy now**. Approve the pause. Select **Place order** during the unlock window. Check for one test order, no second pause, and no second pass charge.
11. Run the [manual currency tests (0.2.0)](#manual-currency-tests-020) in the same two-step section.

In **Settings → Checkout pauses**, choose **1 minute** for the standard pause to test the reminder. Choose **Custom…** to enter days, hours, and minutes separately. **Cart amounts and unlock time** contains the thresholds and checkout window.

## Check paused carts

1. Open [FakeMart checkout](http://localhost:8099/checkout.html). Select **Place order**, then **Wait 24 h**.
2. Expand **Paused carts** in the toolbar popup. Check the store, saved total, and countdown. Select **Open full list** to see all pause times.
3. Select **Return to cart**. Check that FakeMart opens and does not place an order.
4. When the wait ends, check for **Ready**. Return to checkout to make your choice.
5. Check that the cart leaves the list after your decision. A resting Bandit appears when no carts are paused.

The list shows one pause per store domain. If no public cart path is available, **Open store** opens the homepage. The store controls what stays in the cart.

## Check the savings handoff

1. Decline the FakeMart cart. Select **Set some aside** in the confirmation.
2. Confirm that Settings opens with **Set some aside** and the bank controls in view. Confirm that no bank opens yet.
3. Select a country and bank. Select **Remember bank**. Check the displayed domain before opening the bank homepage.
4. Close Settings. Decline a new cart and select **Set some aside**. Check that the extension remembers the bank.
5. Select **Change savings preference**, then **Use my bank app instead**. Reopen Settings and check that there is no bank link.

## Check appearance

1. Install the built Chromium extension. Open **Settings → Appearance** and select **Ember**.
2. Check the popup, den, and FakeMart pause. They use Ember. The den sky does not change.
3. Select **Rosewood**. Check that the open extension pages switch to Rosewood.
4. Reopen Settings and the den from the toolbar. Check that each splash uses the selected theme from the first frame.
5. Select **System**. Check that the device light setting uses Day Shift. Check that the dark setting uses Ember.

## Check section navigation

Open the den and Settings from the popup. Check that the Bandit splash holds for 450 ms, then fades over 150 ms.
Open Settings from the popup again without closing the first tab. Check that the new tab shows the splash.
Switch between the den and Settings. Check that the splash does not appear.

1. Open each section link in Settings. Check that focus moves to the section and its heading is visible.
2. Scroll away from a section. Select its link again. Use Back and Forward to check previous section links.
3. Repeat with a narrow viewport. Test **Open full list** in the popup after you save more than one cart.
4. Set the long pause below the standard pause. Select **Save changes**. Check that Settings focuses the long pause field without saving.
5. In Strict mode, try **Hold to confirm** with a wrong sentence. Check that Settings reports the error before the timer starts.
6. Open the den. Select **Shop** next to the credit balance. Buy an item. Select **See in den** or **Open pantry**. Check that the destination and its focused control are visible.

## Check the den (M3)

1. Let a cart go at FakeMart.
2. Open **Bandit’s den** from the popup. Check the balance against the checkout receipt.
3. Leave the clearing still. Watch Bandit pace and sniff the mushrooms.
   If he has a ball, watch him bat it with his forepaw.
   Drag the ball across the clearing. It rolls past the furniture and bounces off the raised fixtures.
   Pick up the ball while it rolls. Pet Bandit during a walk to stop him where he stands.
   Between walks he can rest with open eyes or tuck his chin into his tail for a nap.
   Select **Let him rest** to see the resting pose. Select **Let him nap** to see the sleeping pose.
   Pet him, tap his nose, or offer a hand while he lies down. He stays in place.
   Select **Wake Bandit** to get him up. Both poses also work with motion off.
   The popup uses a static doorway illustration for the den button.
   Stroke Bandit’s head with the pointer. While he stands, scratch his back until he rolls onto his side.
   Buy the bouncy ball before you try fetch. Pick it up and flick it across the clearing.
   Hold still in front of his paw to offer your hand. Tap his nose for a twitch or sneeze.
   Use the buttons below the clearing to play without a pointer gesture.
4. Open the empty pantry. Check the resting Bandit and select **Browse snacks** to focus the shop.
   Buy a snack. Open the pantry and feed Bandit. Check that you can share the recipe again on the next local day.
   Try the puzzle box, lamp, or loft. Use the item in the clearing or select its action in the shop.
   Check the happiness meter after care. Repeat the same care action that day. Happiness must not drop or increase again.
5. Buy a weather theme. Check the sky. Apply **Starry night** to return to the original sky.
6. Turn off **Motion** above the illustration. Reload the den and check that it stays still.
7. Enable reduced motion on the device. Check that the play controls and shop feedback still work without animation.
8. Open two den tabs in a test profile. Buy different items at the same time.
   Check that both items appear in both tabs. Check that the balance decreased by the sum of the two prices.

## License

MIT — see [LICENSE](./LICENSE).
