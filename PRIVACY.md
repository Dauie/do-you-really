# Do You Really? privacy policy

**The publisher does not collect, receive, sell, or share your checkout data.** Do You Really? has no account or publisher server. The extension and its bundled libraries do not send analytics, crash reports, advertising identifiers, or usage reports.

## What happens at checkout

The extension needs access to store pages to recognize order buttons on different websites. It checks the button you select or the form you submit. It works in the top-level page, not in payment frames. It excludes known payment providers and the banks in its directory.

When the pause opens, the extension looks for a likely cart total in page text. You can correct the amount. You can select USD, CAD, or Other. Other currencies use the same pause without adding to either savings total. When a wait ends, the extension reads the current receipt at checkout, and you review any change before you decide. At checkout, a decline records the amount and currency you confirm. Declining a saved cart from its reminder uses the displayed saved total. A missing amount or currency requires your input before you can continue. The extension does not request exchange rates or send text for translation. It does not request card numbers, passwords, bank balances, or a list of products. It does not keep your browsing history.

## What your browser keeps

| Data | Where it goes |
|---|---|
| Checkout decisions, passes, and totals | Your browser profile stores the store hostname, amount, decision, and time. It keeps up to 500 recent decisions and retains lifetime totals. Version 0.3.0 marks each new record as USD, CAD, or Other. Only USD and CAD have savings totals. |
| Paused carts | Your profile stores the store address, amount, currency (from version 0.2.0), pause times, and sometimes a common cart path. It does not save checkout IDs, URL queries, or fragments. |
| Bandit, credits, bank choice, appearance, motion, and Strict mode sentence | These stay in your browser profile. The publisher cannot see them. |
| Checkout preferences, including your list of exempt stores | The extension uses browser settings sync. If you enable sync, your browser provider can copy these preferences to your other devices. It does not sync your decisions, paused carts, or bank choice. |

The extension uses browser alarms for waits. A browser notification can show the store hostname when a wait ends.

## Files and links you choose to open

- **Backup:** Export creates a local JSON file. It contains checkout preferences, recent decisions, and totals, including your credit balance. It excludes active waits, the pass log, den inventory, bank choice, appearance, and Strict mode sentence. Import reads the file you select. Neither action uploads it.
- **Bank:** The savings shortcut opens Settings first. Only a separate action opens a bank website. The extension sends no checkout amount, store name, or referring page to the bank. It cannot connect to an account or move money.
- **Donations and support:** Ko-fi handles optional donations. GitHub hosts the source, this policy, and public support issues. If you visit an external site, it receives a normal browser request and applies its own privacy policy. The extension does not attach your checkout records to that request.

## Removal and contact

Uninstall the extension to remove its local data from that browser profile. Delete any backup files separately. Use your browser provider’s sync controls to manage synchronized preferences.

For a privacy question, use the [project issue tracker](https://github.com/Dauie/do-you-really/issues). Issues are public. Do not post checkout records, account details, or backup files.

Last updated: December 11, 2026.
