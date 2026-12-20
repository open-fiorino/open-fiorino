# Alior Bank

Layout confirmed on a real file with 144 operations by [saldo](https://github.com/Silvanion/saldo), September 2026, and by [ff-iii-toolkit](https://github.com/wini83/ff-iii-toolkit), November 2026. Not checked by us. The bank does not describe the export for private clients.

- CSV `;`, UTF-8, days `DD-MM-YYYY`, a line with the criteria above the header.
- The amount is `Kwota w walucie rachunku`, not the amount of the operation in its own currency.
- The own number is the sender's for money out and the receiver's for money in. A card payment has none; with one number in the file it is taken for that account.
- Quotes inside a name are not doubled.
- No balance.
