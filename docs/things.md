# Home and things

A home, a car or another thing of value counts in net wealth in Reports from the day it was bought to the day it was sold. Code: `apps/api/src/things/engine.ts`, screen `/things`.

## What a thing has

- A kind (home, car, other), a name, the day and price of purchase, whose it is (a person of the household or shared), an optional loan it was bought with, further values with their days, and the day of sale.
- Who sees it works as with an account: levels `full`, `balance` (name and today's value only) and `hidden`, set on the Household screen; a new own thing gets the owner's default level. Sums in Reports take only things seen in full, as they take loans, and so does the value of a home shown on its loan. A person who moves to another household takes their things along, hidden there until they show them.

## What it is worth on a day

- **Typed values are the truth.** On a day with a typed value (the purchase counts as one) the thing is worth exactly that. A value typed on the day of purchase wins over the price.
- **A home** follows the quarterly index of prices of existing dwellings in Poland from Eurostat ([`prc_hpi_q`](https://ec.europa.eu/eurostat/databrowser/view/prc_hpi_q/default/table), purchases `DW_EXST`, 2015 = 100) from the last typed value: value × index of the quarter of the day ÷ index of the quarter of that value. Between two typed values the index is bent so the line meets the next one: the gap at the next value is spread evenly over the days in between.
- **A quarter not published yet** takes the newest published one, so the value stays flat until Eurostat publishes it (about three months late). A day before the index began takes its first quarter.
- **No index** (Eurostat could not be fetched yet): a home stays at its last typed value, and nothing is marked as an estimate.
- **A car and other things** move in a straight line between typed values and stay flat after the last one. No index fits them.
- **A sale**: the thing counts up to the day before the day of sale; values typed after it are refused.
- A home value carried by the index is an **estimate**: the thing, net wealth and the MCP tool say so with the source and the quarter used.

## Where it counts

- Net wealth in Reports, the main number and the chart: savings and investments + things − loans, at the end of each month. A home bought before the start of the chart is on it from the first month. "Chart without the home and things" shows the chart as it was counted before.
- The net wealth share card, the CSV of the wealth tab, the export, MCP (`list_things`) and the chat, with the same levels.
- The loan page shows today's value of the homes joined to the loan, and what is left after the debt.
- Not in savings, FIRE (how long the money lasts), the cushion or "to spend": a home cannot pay the bills.

## Limits

- The index is national: a home in one city may rise faster or slower. Typing a value now and then corrects it.
- Steps between quarters: the value changes on the first day of a quarter, not day by day.
- Index values are revised by Eurostat; the server fetches the whole series once a day, so past estimates may move a little.

## What flats nearby were sold for

The form of a home can show what similar flats nearby were sold for, as a hint for today's value. Code: `apps/api/src/things/sales.ts`, the window `features/things/nearby-sales.ts`.

- **Source:** the national service of the register of property prices (Rejestr Cen Nieruchomości) of the Head Office of Geodesy and Cartography, `https://mapy.geoportal.gov.pl/wss/service/rcn`, WFS layer `ms:lokale`. Since the act of 26 September 2025 (Dz.U. 2025 poz. 1542) its data are given free of charge ([geoportal.gov.pl](https://www.geoportal.gov.pl/pl/dane/rejestr-cen-nieruchomosci-rcn/)); the service started in February 2026 and is called temporary there.
- **Off by default:** the administrator turns it on with `SALES_REGISTER=on`. The button "Sprawdź ceny w okolicy" shows only then, only for a home and only to people who save.
- **What is sent:** the person pastes the coordinates of the flat from a map (or the browser gives them) and ticks a consent. The server turns them into the Polish grid (EPSG:2180), rounds them to a full kilometre and asks for flats in a square of 1 km around that point with a deed from two years back. With fewer than ten sales it asks once more for 2 km; still fewer, it says there are too few. The exact place, the area and the person never leave the server.
- **Cleaning:** only dwellings (`mieszkalna`) sold whole (`1/1`) on the free market or by tender, second-hand, each with its own price and area, 25% smaller to 25% larger than the flat, with a real day of the deed in the last two years and a price from 1,000 to 100,000 zł per m². A row given twice counts once; a deal with several flats is left out, as is a flat priced above its whole deal. Shares, garages and other rooms are left out.
- **What shows:** the middle price per m², the range of the middle half, the number of sales, the newest day, the value for the area rounded to a thousand, the source and the day of the answer. Older sales are moved to today by the Eurostat index of dwelling prices, the same as the value of a home.
- **Never kept or shown:** addresses, notaries, parties and single sales. The answer is not stored; "Użyj jako dzisiejszej wartości" puts the value into a row of today in the form, and the person saves it, or not.

Limits:

- The register does not know the state, floor or view of a flat, and prices nearby differ a lot: it is a range, not a valuation.
- Some counties are missing or reach the register months late.
- Prices are gross as written in the deed; a deal of a flat with a garage counts the flat's own price.
- The register answers in pages of 1,000 rows; the server reads at most ten.

## Where values of homes on loans went

Before, a loan had a "value of the home", shown only today. The migration `202612272100_things.sql` made each one a home joined to its loan: bought when the money was given out (the first tranche, else the day of signing if earlier than the first installment, else a month before it), at that value, with the same value typed on the day of the migration, so today's net wealth with the home did not change. Whoever saw the loan sees its home on the same level. The field on the loan is gone.
