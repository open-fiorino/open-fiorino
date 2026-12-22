# Treasury bonds

OpenFiorino values the retail bonds of the state itself, day by day, by the interest tables of the Ministry of Finance. No outside service is needed, except for tables newer than the app, when you switch them on.

| Bonds | Redemption | Interest |
|---|---|---|
| OTS | 3 months | fixed, at the redemption |
| ROR, DOR | 1 and 2 years | NBP reference rate + margin, paid every month |
| TOS | 3 years | fixed, added every year, paid at the redemption |
| COI | 4 years | inflation + margin, paid every year |
| EDO | 10 years | inflation + margin, added every year, paid at the redemption |
| ROS, ROD (family) | 6 and 12 years | like EDO |

## Adding a purchase

Investments, "Add a transaction", purchase of treasury bonds: an account in PLN, the series from the confirmation such as `EDO0534`, the number of bonds and the day of purchase. The price is 100 zł; for an exchange of older bonds type the price from the confirmation (usually 99.90 zł).

- The day must be in the month the series was sold: `EDO0534` in May 2024 (redemption in May 2034, 10 years later), `ROR1227` in December 2026 (1 year).
- Every day of purchase is a separate position (symbol `EDO0534@2024-05-15`), because interest runs from that day.
- Record an early redemption as a sale of the position with the amount from the confirmation.
- An MCP agent adds bonds the same way (`add_transactions`, kind `buy`, symbol of the series).

## Valuation

- Interest grows evenly: rate of the period × days since its start ÷ days in it, rounded to a grosz.
- Periods of a year: a table shows one bond bought on the first day of sale. A later purchase moves it by the number of days since that day, as the note under each table says.
- Periods of a month (ROR, DOR): each starts on the same day of the month as the purchase, or on the last day of a shorter month. A month gives a twelfth of the yearly rate.
- Interest added to the bond is not rounded in between, as in the tables. Interest paid out becomes income of the position, like a dividend, and the bond is then worth 100 zł again.
- OTS owe interest on the day of redemption alone, so until then a bond is worth 100 zł.
- On the day of redemption OpenFiorino records a sale at the value from the tables. Interest and redemption are not saved in the database; they are counted at every read.
- Valuation is before tax. The bank takes the tax on interest at payment; OpenFiorino does not subtract it, and bonds are not in PIT-38.

## Early redemption

The page of a bond says what one would give if redeemed today, before tax: its value minus the fee from the issue letter (`FEES` in `bonds.ts`).

| Sold | ROR | DOR | TOS | COI | EDO | ROS | ROD |
|---|---|---|---|---|---|---|---|
| to August 2024 | | | 0.70 zł | 0.70 zł | 2 zł | 0.70 zł | 2 zł |
| from September 2024 | 0.50 zł | 0.70 zł | 1 zł | 2 zł | 3 zł | 2 zł | 3 zł |

- The fee never takes more than the interest. With interest paid out (ROR, DOR, COI) this holds in the first period only, so later a bond may give less than 100 zł.
- OTS give 100 zł without interest.
- It can be asked for from the 7th day after the purchase to the 20th before the redemption; the money comes about five working days later, with interest for them.
- A payout from IKE or IKZE has no fee. The app does not take that into account.

## Where the rates come from

`apps/api/src/investments/bond-rates.ts`, for every series not redeemed before December 2026:

- EDO and COI: copied from the tables at [obligacjeskarbowe.pl](https://www.obligacjeskarbowe.pl/tabela-odsetkowa/).
- The others: the first rate and the margin from the [issue letter](https://www.obligacjeskarbowe.pl/listy-emisyjne) of each series, then the margin on top of the inflation of the EDO and COI tables of the same month, or of the [NBP reference rate](https://nbp.pl/polityka-pieniezna/decyzje-rpp/podstawowe-stopy-procentowe-archiwum/) on the 10th working day before the month.
- The valuation was compared with 131 of the Ministry's tables, 41,189 days, without a difference. `bonds.spec.ts` keeps a dozen of them.

### Newer tables

With `BOND_TABLES=on` ([.env.example](../.env.example), off by default) OpenFiorino reads the tables missing for bonds somebody holds from obligacjeskarbowe.pl: when a purchase is added, at start and every six hours, but only while one is missing. Rates in the code come first; what was read stays in `bond_rates` also after switching it off.

- The site learns the address of your server and which public tables it reads, nothing about how many bonds you have.
- A table counts only when it names the right series and period. OTS have empty tables, so their rate comes from the issue letter.
- Files come only from the same site and are opened like any other PDF, in a process of its own with limits. A pause of two seconds stands before each request, as the site refuses quick readers.

### Without them

A period whose table is not in the file yet is counted without interest: the value stays at the start of the period and the position says so. New periods and series come with an update of the file; for ROR and DOR that is every month. Two tables are missing from the Ministry's list: EDO0927 for year 4 and EDO0928 for year 3. These series are counted up to the start of the missing year. Without the rate of the last period no redemption is recorded.

## Bonds listed on Catalyst

- A listed bond is known by its name: the issuer and the month and year of redemption, e.g. `ABC0628.PL`.
- Prices come from the charts of the GPW site by ISIN, free and without a key (`CatalystPrices` in `prices/sources.ts`). The ISIN comes from the imported file, else from the page of the bond on gpwcatalyst.pl. A redeemed bond has no such page, so it needs the file.
- Quotes are percent of the nominal value without accrued interest. The nominal is the power of ten closest to the price paid for one bond (100, 1000, 10 000 zł). The value of a holding therefore leaves out interest not paid out yet.
- Redemption is a sale at the nominal value; the rest of the amount is the last interest (`imports/settle.ts`).
