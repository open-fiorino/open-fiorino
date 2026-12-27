# Bank Pekao

Checked on real files of both kinds. Files are CSV with `;`, UTF-8, days as `DD.MM.YYYY`, amounts with spaces and a decimal comma, the newest first.

The bank's guide to Pekao24 says the history of accounts and loans can be saved as PDF, TXT or CSV, and that one download holds a limited number of operations. The guide could not be opened to check the names in the menu, so the steps below name none.

## History of an account (`account`)

1. Sign in to Pekao24 and open the history of the account.
2. Pick the period. When the bank cuts a long one, download it in parts: nothing is saved twice.
3. Save it as CSV.

- Layout: `Data księgowania;Data waluty;Nadawca / Odbiorca;Adres nadawcy / odbiorcy;Rachunek źródłowy;Rachunek docelowy;Tytułem;Kwota operacji;Waluta;Numer referencyjny;Typ operacji`.
- Numbers of accounts and references start with an apostrophe.
- The own account is the source of money going out and the target of money coming in.
- The title of a card payment is only the masked number of the card (`516931******1234` or `*********1234`), so it is left out and the shop in `Nadawca / Odbiorca` names the payment. Earlier versions saved such a payment under its kind or the number; `formerly` keeps that, so a file uploaded again still finds them.
- `SPŁATA KREDYTU` has the day and the amount of an installment in the history of the loan. The app links the two.
- A `Kategoria` column, when a file has one, is a hint for transactions the app does not know itself (`categories.ts`). The files checked had none, so its layout is not confirmed.
- Not used: the address and the value date. The file has no balance.

## History of a loan (`loan`)

1. Sign in to Pekao24 and open the history of the loan.
2. Pick the whole period since the loan was paid out.
3. Save it as CSV.

- Layout: `Data księgowania;Typ operacji;Wartość;Kapitał do spłaty`; the amount ends with `PLN`.
- `WYPŁATA KREDYTU` is a tranche (`payout`), `SPŁATA RATY` an installment, `SPŁATA PROWIZJI/UBEZPIECZENIA` a fee the bank added to the principal (`fee`, with no money moved).
- What is left to repay after each row goes to `balances`, in the order of the operations. The app counts principal and interest from it.
- The file does not say which loan it is: the app asks.
