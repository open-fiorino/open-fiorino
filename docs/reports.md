# Reports

The `/reports` screen answers questions about a whole year. Everything comes with one request, `GET /api/reports/YYYY?day=YYYY-MM-DD` (the day from the browser). A year in progress is counted up to that day. Code: `apps/api/src/reports/engine.ts`.

A report counts accounts and loans seen in full. "Balance only" accounts, accounts without a balance and accounts in a currency without any NBP rate yet are left out, and it says how many.

## Wealth

- Savings and investments: balances and the value of investments, as on the dashboard. Loans are not subtracted.
- A balance in another currency is in PLN at the average NBP rate of the end of each month (SQL `fx_rate`). The change of the rate goes into "saved".
- A balance on a day is counted from the known one back or forward through transactions. It is known since the day before the oldest transaction. When counting back gives exactly zero, the account is new and always known.
- When a balance on 31 December of the previous year is unknown, the report says so. Growth is counted from the first end of a month with all balances known; earlier months are empty, not zero.
- **Investment gains**: the change of the result from Investments (prices, finished sales, dividends, fees).
- **Saved**: the rest of the change. Both parts give the change to a grosz, for the year and every quarter.
- When "saved" differs from income minus spending, the explanation gives the difference: usually a transfer to a brokerage account not marked as own, or cash waiting there.

## Income and spending

- The same amounts as in Transactions: without own transfers, other currencies at the NBP rate of the day ([bank-statements.md](bank-statements.md)).
- Besides a year, the last 12 months up to today (`rolling` in the answer of the present year, `?range=12m` for the file).
- Saved = income − spending; the saved part = saved ÷ income.
- A month before the first statement has no data. The month in progress is hatched.
- The average, the best and the most expensive month take only finished months the statements cover in full.

## Categories

- Average monthly spending of the finished months, against the same months a year before, only when statements cover all of them.

## Loans

- Installments from the schedule paid by the end of the period, added up by year. An overpayment counts in the year of the installment it followed.

## CSV and print

Every tab has "Download CSV" (`/api/reports/YYYY/csv?tab=wealth|flow|categories|loans|year`) and "Print" for the open tab. Below every chart is a table with the same numbers.
