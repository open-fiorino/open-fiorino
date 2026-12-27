# PIT-38

The `/tax` screen counts PIT-38 (the Polish return on capital gains) for a chosen year from operations on regular brokerage accounts. IKE, IKZE, OKI and PPK stay outside. Code: `apps/api/src/tax/engine.ts`, rules and field numbers: `apps/api/src/tax/rules.ts`.

The dates of PIT-8C and of the yearly return stand on top. Limits of retirement accounts are with the accounts: [retirement-accounts.md](retirement-accounts.md).

Taxes are an add-on of Investing, switched by each person on the settings of Investing (`/investments/settings`, "Pokazuj podatki"). Switched off, the screen and the row "Podatek i firma" hide, and the values stay. The reminder of the yearly return is switched there too.

It is a helping calculation, not tax advice. Everyone in the home has their own PIT-38: only their own accounts count, without shared ones.

## What goes in

- Sales and dividends from regular accounts. Treasury bonds do not: the bank takes the tax on their interest. A listed bond counts when it is sold; its redemption and interest do not, as their tax is withheld.
- Revenue: the amount of the sale on the account. Cost: the amount of the purchase and commissions recorded apart on the same day for the same share.
- FIFO on each account; shares from before a split are counted in today's shares.
- An account in a foreign currency: every amount at the average NBP rate of the last table before the day of the trade. An account in PLN: amounts the broker settled in PLN.

## Result

- Income = revenue − costs. The base after losses is in full złoty, the 19% tax in grosze, the tax due in full złoty.
- The sum of the rows of the sales table equals the form fields to a grosz, because fields are sums of rounded rows.
- Foreign dividends: 19% of the amount before tax minus the tax withheld abroad, at most up to the treaty rate. The difference is in full złoty. Polish dividends are left out, because the payer took the tax.
- The country of a dividend comes from the end of the symbol (`KO.US`). The country is that of the market, so a company listed away from home, such as a Dutch one in Paris, needs a look at its certificate.
- Treaty rates are known for every market the app has prices of: 15% for most, 10% for Belgium, Italy and the United Kingdom, 5% for Czechia. Each comes from article 10 of the treaty on the [list of the Ministry of Finance](https://podatki.gov.pl/podatkowa-wspolpraca-miedzynarodowa/wykaz-umow-o-unikaniu-podwojnego-opodatkowania), read in December 2026 (`tax/rules.ts` links each text). A country without a rate there stops the result.

## Losses of past years

- Counted from the history in the app or typed by hand (year, loss, deducted so far). A typed one replaces the counted loss of that year.
- Five following years; at most half of a loss in a year, or once up to 5,000,000 zł (for losses since 2019).
- The oldest first, as much as the rules and income allow. For counted losses the app assumes earlier years deducted as much as they could.

## Incomplete history

A sale without a purchase, no NBP rate or an unknown treaty rate stops the result, and the screen says what is missing. A sale without a purchase also spoils later sales of the share on that account. A purchase without a rate stops the year it was sold in. When a year that cannot be counted lies between a counted loss and the chosen year, the result waits until you type the loss by hand.

## Years and fields

| Year | Form |
|---|---|
| 2024 | PIT-38(17) |
| 2025, 2026 | PIT-38(18) |

Other years are not counted until their rules are added with a source. Every rule has a link to the official text in `rules.ts` and on the screen.

## Comparison with PIT-8C and export

- Amounts from part D of PIT-8C are typed by hand; the screen shows the difference.
- "Download CSV" gives the form fields, sales with purchases and rates, and dividends. "Print" prints the screen without the menu.
