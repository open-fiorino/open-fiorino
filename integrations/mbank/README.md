# mBank

Layouts confirmed by other open projects on real files: the list on files of September and October 2026 ([household-treasurer](https://github.com/sebastian-kostecki/household-treasurer)), the statement on a file of August 2026 ([MyFinances](https://github.com/michLukaszewicz/MyFinances)). Not checked by us.

Where to get them: [mBank's help](https://www.mbank.pl/indywidualny/aplikacja-i-serwis/pytania-i-odpowiedzi-serwis/historia-w-serwisie-transakcyjnym/).

## Statement of operations (`summary`)

- CSV `;`, Windows-1250, days `YYYY-MM-DD`, amounts with spaces and a decimal comma. About 37 lines stand above the header, their number varies.
- The number and the currency of the account stand under `#Numer rachunku` and `#Waluta`.
- `DATA TRANSAKCJI: …` at the end of a card payment's title is left out: the day of the operation says the same.
- A blockade has no amount and is left out. The last line, `#Saldo końcowe`, is not an operation.

## List of operations (`operations`)

- CSV `;`, UTF-8, amounts with their currency: `-1 500,00 PLN`. Several accounts in one file, each saved on its own.
- Numbers are covered: `eKonto 1111 ... 0001`. The app finds the account whose number has the same ends.
- No title and no other side apart: both stand in the description. The number of the other account may end it.
- The category of the bank is a hint for transactions the app does not know itself: `categories.ts` says what each means and where its name comes from. mBank's statement has none.
- An operation from both files comes with other words, so the app marks it as a possible duplicate instead of dropping it.
