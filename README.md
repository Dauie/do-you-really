# Do You Really? 🦝

A free browser extension that makes you wait before you buy.

Click "Place order" and Do You Really? asks: do you need this, really?
Wait it out, then decide again. Decline a purchase, and Bandit the raccoon
earns trinkets for his den.

- Free forever. MIT license. No server, no analytics, no data collection.
- The purchase gate is never paywalled.
- The publisher does not receive your data. Read the [privacy policy](./PRIVACY.md) for storage and browser sync details.

Desktop release candidate: **0.5.0**. Use the [Chrome release check](./PLAN.md#romanian-release-check-050) before submission. Do not upload the older 0.4.0 ZIP.

## Version 0.5.0 — Romanian

A Romanian browser interface selects the bundled Romanian catalog. The checkout guard recognizes actions such as **Plasează comanda** even with an English interface. An explicit RON or MDL total can start a pause, but neither currency adds to savings. An amount marked only **lei** needs a currency choice. The extension does not infer a currency from the language or domain.

## Version 0.4.1 — Checkout receipt

The checkout dialog shows the final amount and currency in one row. Select **Cart total** to edit either value. The fields open when the receipt lacks a reliable amount or currency. A missing value requires input before you can continue. The extension does not use the site address or browser language to infer currency.

When a wait ends, the gate reads the current receipt at checkout. If the merchant changed the amount or currency during the wait, you review the change before you decide. A decline records the confirmed current currency. A paused-cart banner shows the labeled saved cart. Its decline applies to that cart. The banner cannot authorize a purchase.

If the browser cannot save a new wait, the dialog stays open. Select **Retry** to save the wait. **Continue once without saving** permits only the selected checkout action. It does not use a pass, record savings, or unlock the store.

### Multilingual purchase guard

The guard checks purchase labels in every bundled language, regardless of the browser language. English, French, Brazilian Portuguese, and Romanian labels work on clicks and form submissions. The extension does not use a translation service.

If the cart uses another currency, the gate shows it as **Other (no savings total)**. The same numeric thresholds control the pause. A decline earns credits, but adds nothing to USD or CAD savings. A bare dollar sign requires a choice unless the same total identifies its currency. Version 3 backups preserve untracked decisions. Older USD and CAD backups still work.

To test locally, select the BRL example under FakeMart’s **Two-step checkout**. Select **Comprar agora**. The gate reads R$ 1.234,56 from the receipt and shows the currency as **Other**. Confirm a pass to open the review step. **Finalizar pedido** should place one test order without another prompt. This fixture does not certify Amazon’s live checkout.

To add a language, include literal purchase actions in the catalog’s `purchaseLabels` message. Separate variants with `|`. Do not include navigation, sign-in, coupon, or payment-method controls.

The interface follows the browser language. English is the default. Earlier versions had narrower checkout coverage: 0.1.2 supported English and USD, and 0.2.0 added French order labels and CAD.

### Store listing copy

Use the English screenshots for the global listing. Use the French and Portuguese screenshots for their respective listings. Leave the optional video fields blank. Upload the PNG files individually, not the image ZIP.

#### English

**Short description:** Pause before you buy. Let a cart go to earn credits for Bandit’s den.

**Full description:** Do you still want it, or are you just one click from buying it? Do You Really? gives you time to decide. Set a short pause for small carts and a longer wait for larger ones. Use a pass when a purchase cannot wait.

Come back to a paused cart when you’re ready. If you decide not to buy, earn credits for Bandit the raccoon. Choose a snack, a toy, or something for his den. Your record shows how much you chose not to spend. The extension never moves money.

On desktop, the extension recognizes common order buttons in English, French, Brazilian Portuguese, and Romanian. You can pause a purchase in any currency. Your record keeps separate USD and CAD savings totals. Purchases in other currencies do not add to either total. Some checkout buttons and payment methods are outside its coverage.

Use the interface in English, Canadian French, Brazilian Portuguese, or Romanian. Free forever, with no account, ads, or analytics. The publisher does not receive your checkout data.

#### Canadian French

**Short description:** Faites une pause avant d’acheter. Renoncez à un panier pour gagner des crédits pour la tanière de Bandit.

**Full description:** En avez-vous encore envie, ou êtes-vous simplement à un clic de l’achat? Do You Really? vous laisse le temps de décider. Choisissez une courte pause pour les petits montants et une attente plus longue pour les gros achats. Si un achat ne peut pas attendre, utilisez un laissez-passer.

Revenez à votre panier quand vous le voulez. Si vous renoncez à l’achat, vous gagnez des crédits pour Bandit le raton laveur. Offrez-lui une collation, un jouet ou un objet pour sa tanière. Votre historique indique les montants que vous avez choisi de ne pas dépenser. L’extension ne transfère jamais d’argent.

Sur ordinateur, l’extension reconnaît des boutons de commande courants en français, en anglais, en portugais du Brésil et en roumain. Vous pouvez faire une pause, quelle que soit la devise du panier. Votre historique sépare les économies en dollars canadiens (CAD) et américains (USD). Les achats dans d’autres devises ne s’ajoutent à aucun de ces totaux. L’extension ne reconnaît pas tous les boutons de commande.

L’interface est offerte en français canadien, en anglais, en portugais du Brésil et en roumain. L’extension restera gratuite, sans compte, sans publicité et sans suivi d’utilisation. L’éditeur ne reçoit pas vos données de commande.

#### Brazilian Portuguese

**Short description:** Faça uma pausa antes de comprar. Desista de uma compra para ganhar créditos para a toca do Bandit.

**Full description:** Você ainda quer fazer essa compra ou só falta clicar no botão? Do You Really? dá tempo para você decidir. Escolha uma pausa breve para compras de menor valor e uma espera maior para compras mais caras. Se a compra não puder esperar, use um passe.

Volte ao carrinho quando quiser. Se desistir da compra, você ganha créditos para Bandit, o guaxinim. Escolha um lanche, um brinquedo ou algo para a toca dele. Seu histórico mostra quanto você decidiu não gastar. A extensão não movimenta dinheiro.

A interface está disponível em português do Brasil, inglês, francês canadense e romeno. No computador, a extensão reconhece botões de compra comuns nos quatro idiomas. Você pode fazer uma pausa em compras em reais ou em qualquer outra moeda. O histórico mantém totais de economia separados para USD e CAD. Valores em reais e em outras moedas não entram nesses totais. A extensão não reconhece todos os botões de compra.

A extensão é gratuita e continuará assim. Não exige conta, não exibe anúncios e não monitora o uso. O editor não recebe os dados das suas compras.

#### Romanian

**Short description:** Ia o pauză înainte să cumperi. Renunță la un coș ca să câștigi credite pentru bârlogul lui Bandit.

**Full description:** Mai vrei să cumperi sau doar te desparte un clic de comandă? Do You Really? îți dă timp să decizi. Alege o pauză scurtă pentru cumpărături mici și una mai lungă pentru sume mai mari. Dacă o cumpărătură nu poate aștepta, folosește un permis.

Poți reveni la coș după pauză. Dacă renunți la cumpărătură, câștigi credite pentru Bandit, ratonul tău. Alege o gustare, o jucărie sau ceva pentru bârlogul lui.

Pe calculator, extensia recunoaște butoane de comandă în română, engleză, franceză și portugheză braziliană. Nu recunoaște toate butoanele. Poți lua o pauză pentru cumpărături în orice monedă. Economiile în USD și CAD rămân separate. Sumele în lei sau în alte monede nu se adaugă la aceste economii. Extensia nu transferă bani.

Interfața este disponibilă în română, engleză, franceză canadiană și portugheză braziliană. Extensia este și va rămâne gratuită, fără cont, reclame sau analiză a utilizării. Editorul nu primește date despre comenzile tale.

### Manual currency and receipt tests

Use FakeMart's **Test other checkout controls → Two-step checkout → Cart currency display** select:

1. Keep **USD $189.00 (explicit)**. Select **Buy now**. Check that the gate shows USD and does not ask for the currency.
2. Choose **$189.00 (bare $)**. Select **Buy now**. Check that the gate requires a currency choice. Test USD, CAD, and **Other** separately.
3. Choose **CA$ 189,00 (fr-CA format, CAD)**. Check that the buttons read **Acheter maintenant** and **Passer la commande**. Select the button. Check that the gate reads CAD, and that a declined cart records its award under CAD, separate from USD.

4. Choose **1.234,56 RON**. Select **Cumpără acum**. Check for RON. Decline the cart. Check that neither savings balance changes.
5. Choose **189,00 lei**. Select **Cumpără acum**. Check that the amount stays 189 and the dialog asks for the currency.

### Verify the 0.4.1 receipt behavior in FakeMart

1. Select a receipt while the cart is paused. Let the wait end. Check that the gate reads the current receipt at checkout.
2. Change the **Receipt display** during a wait. After the wait ends, check that the gate shows the changed total and asks you to review the change before you decide.
3. Decline a cart with a changed currency. Check that the record uses the confirmed current currency, separate from USD.
4. Choose **Missing total**. Check that the gate requires input for the total before you can continue.
5. Revisit the store after the wait ends. Check the saved total in the reminder. Close the reminder. Confirm that checkout still asks for a decision.
6. Run `npm test` for storage failure, lost reply, and stale receipt cases. These tests use FakeMart and isolated storage.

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

**Listing text:** Use the [store listing copy](#store-listing-copy) for the matching language.

**Privacy policy URL:** https://github.com/Dauie/do-you-really/blob/main/PRIVACY.md

**Reviewer test:** No account or payment method is necessary. Run `npm run fixture` from the source. Open `http://localhost:8099/checkout.html`. Under **Test other checkout controls → Two-step checkout**, select **Buy now**. Confirm a pass, then select **Place order**. FakeMart shows one test order. The extension must not ask for a second pass.

**Permission notes for reviewers:** The checkout script needs HTTP and HTTPS access because independent shops do not share one domain. It runs only in the top frame and excludes known payment and bank domains. Storage holds settings, waits, and local progress. Alarms end waits. Notifications tell the user when a wait ends. The extension does not send user data to the publisher or load remote code.

### Limits of the review build

- The gate recognizes listed purchase labels in English, French, Brazilian Portuguese, and Romanian. Other wording can pass without a pause. The extension does not guarantee coverage for a merchant.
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

1. Open http://localhost:8099. Check that **Continue to checkout**, **Apply coupon**, and **Sign in** do not open the gate. Click **Place order**. The gate opens with a total of USD 189.00. Select **Wait 24 h**. The cart pauses for 24 hours, and the toolbar badge appears.
2. Restart the browser. Use a signed add-on for this step on Firefox. Select **Place order** to check that the wait continues.
3. Click "Buy now", type 19.99 in the gate. The 10-second reflection runs, then the checkout unlocks and the click goes through.
4. Check the count on **Use a pass** before confirming. With no passes left, check that **0 passes left** is disabled. You can still wait or decline.
5. In Settings, turn on strict mode. Try to lower the large threshold — the guard sentence and the 10-second hold are required.
6. Export a backup. Change a threshold. Import the backup. Strict mode must request the same sentence and hold.
7. Run `npm test`. A storage failure must not block an approved purchase. A decline must never submit an order.
8. Open the same expired wait in two tabs. Decline in one tab. Check for one reward and no remaining reminder.
9. Set three weekly passes in a test profile. Open the same store's pass confirmation in two tabs. Confirm in one tab. The other prompt must close without submitting. Check that only one pass was used.
10. In FakeMart, expand **Test other checkout controls**. Under **Two-step checkout**, select **Buy now**. Approve the pause. Select **Place order** during the unlock window. Check for one test order, no second pause, and no second pass charge.
11. Run the [manual currency and receipt tests](#manual-currency-and-receipt-tests) in the same two-step section.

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
