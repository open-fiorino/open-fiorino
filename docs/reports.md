# Reports

The `/reports` screen answers questions about a whole year. Everything comes with one request, `GET /api/reports/YYYY?day=YYYY-MM-DD` (the day from the browser). A year in progress is counted up to that day. Code: `apps/api/src/reports/engine.ts`.

A report counts accounts and loans seen in full. "Balance only" accounts, accounts without a balance and accounts in a currency without any NBP rate yet are left out, and it says how many.

## Wealth

- Savings and investments: balances and the value of investments, as on the dashboard. Loans are subtracted only in "Net wealth" below.
- A balance in another currency is in PLN at the average NBP rate of the end of each month (SQL `fx_rate`). The change of the rate goes into "saved".
- A balance on a day is counted from the known one back or forward through transactions. It is known since the day before the oldest transaction. When counting back gives exactly zero, the account is new and always known.
- When a balance on 31 December of the previous year is unknown, the report says so. Growth is counted from the first end of a month with all balances known; earlier months are empty, not zero.
- **Investment gains**: the change of the result from Investments (prices, finished sales, dividends, fees).
- **Saved**: the rest of the change. Both parts give the change to a grosz, for the year and every quarter.
- When "saved" differs from income minus spending, the explanation gives the difference: usually a transfer to a brokerage account not marked as own, or cash waiting there.

### Net wealth

- Shown with at least one loan seen in full: savings and investments − what is left of the loans, at the end of every month. The total above stays as it is.
- The debt on a day (`owedOn` in `loans/engine.ts`): the balance of the schedule with overpayments, rate changes and balances from the bank. It is zero before the money was given out: the first tranche, else the day of signing, else a month before the first installment. An overpayment counts from its own day.
- A day without a known total has no net wealth. It can be negative.
- The value of a home typed on a loan is only in a line about today, never in the chart, because its past values are not known. Homes of several loans add up.
- A new loan lowers net wealth when what it paid for is not counted. Loans seen as a balance only are left out and counted in the note, like accounts.

### How long the money lasts (FIRE)

- Only with the present year. Savings and investments of today seen in full, without PPK, as in the savings on the dashboard.
- **Lasts**: that sum ÷ spending of a month, in whole months, without any growth or inflation. Spending is the average of the full months among the last 12; the card says how many there are.
- **FIRE amount**: spending of a year ÷ the part taken out each year, 4% until changed. It is the rule from the [Trinity study](https://en.wikipedia.org/wiki/Trinity_study), shown as an assumption.
- Both numbers can be typed over for a try; nothing is saved. Without a full month of statements the spending has to be typed.
- Loans are not subtracted: their installments are in the spending. Taxes on withdrawals and pensions are left out.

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
