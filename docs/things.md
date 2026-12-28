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

## Where values of homes on loans went

Before, a loan had a "value of the home", shown only today. The migration `202612272100_things.sql` made each one a home joined to its loan: bought when the money was given out (the first tranche, else the day of signing if earlier than the first installment, else a month before it), at that value, with the same value typed on the day of the migration, so today's net wealth with the home did not change. Whoever saw the loan sees its home on the same level. The field on the loan is gone.
