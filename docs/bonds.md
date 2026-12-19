# Treasury bonds

Bilans values retail bonds EDO (10 years) and COI (4 years) itself, day by day, by the interest tables of the Ministry of Finance. No outside service is needed.

## Adding a purchase

Investments, "Add a transaction", purchase of treasury bonds: an account in PLN, the series from the confirmation such as `EDO0534`, the number of bonds and the day of purchase. The price is 100 zł; for an exchange of older bonds type the price from the confirmation (usually 99.90 zł).

- The day must be in the month the series was sold: `EDO0534` in May 2024 (redemption in May 2034, 10 years later), `COI0528` also in May 2024 (4 years).
- Every day of purchase is a separate position (symbol `EDO0534@2024-05-15`), because interest runs from that day.
- Record an early redemption as a sale of the position with the amount from the confirmation. The fee is not counted by the app.
- An MCP agent adds bonds the same way (`add_transactions`, kind `buy`, symbol of the series).

## Valuation

An interest table shows the interest of one bond bought on the first day of sale. A later purchase moves the table by the number of days since that day, as the note under each table says.

- An interest period is a year from the day of purchase. Interest grows evenly: rate of the period × days since its start ÷ days in it, rounded to a grosz.
- EDO: interest is added to the principal every year (without rounding the principal, as in the tables) and paid at redemption.
- COI: interest is paid every year on the anniversary; the bond is then worth 100 zł again and the interest becomes income of the position, like a dividend.
- On the day of redemption Bilans records a sale at the value from the tables. Interest and redemption are not saved in the database; they are counted at every read.
- Valuation is before tax. The bank takes the tax on interest at payment; Bilans does not subtract it, and bonds are not in PIT-38.

## Where the rates come from

`apps/api/src/investments/bond-rates.ts`: the rate of each period of each series copied from the tables at [obligacjeskarbowe.pl](https://www.obligacjeskarbowe.pl/tabela-odsetkowa/) (December 2026, series not yet redeemed). `bonds.spec.ts` compares the valuation with the tables of chosen series day by day.

- A period whose table is not in the file yet is counted without interest: the value stays at the start of the period and the position says so. New periods and series come with an update of the file.
- Two tables are missing from the Ministry's list: EDO0927 for year 4 and EDO0928 for year 3. These series are counted up to the start of the missing year.
- Without the rate of the last year no redemption is recorded.

## What is not counted

Other kinds of bonds (OTS, ROR, DOR, TOS, ROS, ROD), the fee for early redemption and the tax on interest.

## Bonds listed on Catalyst

- A listed bond is known by its name: the issuer and the month and year of redemption, e.g. `ABC0628.PL`.
- Prices come from the charts of the GPW site by ISIN, free and without a key (`CatalystPrices` in `prices/sources.ts`). The ISIN comes from the imported file, else from the page of the bond on gpwcatalyst.pl. A redeemed bond has no such page, so it needs the file.
- Quotes are percent of the nominal value without accrued interest. The nominal is the power of ten closest to the price paid for one bond (100, 1000, 10 000 zł). The value of a holding therefore leaves out interest not paid out yet.
- Redemption is a sale at the nominal value; the rest of the amount is the last interest (`imports/settle.ts`).
