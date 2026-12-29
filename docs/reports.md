# Reports

The `/reports` screen answers questions about a whole year. Everything comes with one request, `GET /api/reports/YYYY?day=YYYY-MM-DD` (the day from the browser). A year in progress is counted up to that day. Code: `apps/api/src/reports/engine.ts`.

A report counts accounts and loans seen in full. "Balance only" accounts, accounts without a balance and accounts in a currency without any NBP rate yet are left out, and it says how many.

## Wealth

- Savings and investments: balances and the value of investments, the same as on the dashboard. Loans are subtracted only in "Net wealth" below.
- A balance in another currency is in PLN at the average NBP rate of the end of each month (SQL `fx_rate`). The change of the rate goes into "saved".
- A balance on a day is counted from the known one back or forward through transactions. It is known since the day before the oldest transaction. When counting back gives exactly zero, the account is new and always known.
- When a balance on 31 December of the previous year is unknown, the report says so. Growth is counted from the first end of a month with all balances known; earlier months are empty, not zero.
- **Investment gains**: the change of the result from Investments (prices, finished sales, dividends, fees).
- **Saved**: the rest of the change. Both parts give the change to a grosz, for the year and every quarter.
- Term deposits are a part of savings from their first to their last day, with the interest after tax grown by the end of each month; the table by month shows them in "W tym lokaty" ([deposits.md](deposits.md)).
- When "saved" differs from income minus spending, the explanation gives the difference: usually a transfer to a brokerage account not marked as own, or cash waiting there.

### Net wealth

- Shown with at least one loan or thing seen in full: savings and investments + homes, cars and other things − what is left of the loans, at the end of every month. The total above stays as it is. How things are valued: [things.md](things.md).
- "Chart without the home and things" switches the chart to savings and investments − loans, as before things were counted; the main number stays.
- The debt on a day (`owedOn` in `loans/engine.ts`): the balance of the schedule with overpayments, rate changes and balances from the bank. It is zero before the money was given out: the first tranche, else the day of signing, else a month before the first installment. An overpayment counts from its own day.
- A day without a known total has no net wealth. It can be negative.
- A home whose value today is carried by the index has a line under the main number with the source and the quarter.
- A new loan lowers net wealth when what it paid for is not on the Home and things screen. Loans seen as a balance only are left out and counted in the note, like accounts.

### Sharing the change of net wealth

- The share icon stands on "Net wealth", or on "Savings and investments" without a loan, where that is the net wealth. It opens a picture of the year (`reports/share.ts`, `features/reports/share-wealth-model.ts`).
- The card counts the same points as the chart, from the first day with every balance known: the change in percent of net wealth then, and at the end of each month as a bar. With amounts switched on: the change in złoty, equal to the one on "Net wealth".
- A percent says something only when net wealth at the start is above zero and at least 10% of savings and investments. Otherwise the card tells how much of the loans is gone since the start; without a loan there is no card and no icon.
- Facts: the parts of investments and savings, and what is left of the loans for each 100 zł of savings and investments (left out without loans); with amounts the sums themselves.
- Own accounts unless all are switched on, as on the other cards; an account or a loan seen only as a balance, or hidden, is never counted.

### How long the money lasts (FIRE)

- Only with the present year. Savings and investments of today seen in full, without PPK.
- **Lasts**: that sum ÷ spending of a month, in whole months, without any growth or inflation. Spending is the average of the full months among the last 12; the card says how many there are.
- **FIRE amount**: spending of a year ÷ the part taken out each year, 4% until changed. It is the rule from the [Trinity study](https://en.wikipedia.org/wiki/Trinity_study), shown as an assumption.
- Both numbers can be typed over for a try; nothing is saved. Without a full month of statements the spending has to be typed.
- Loans are not subtracted: their installments are in the spending. Homes and other things are not added: they cannot pay the bills. Taxes on withdrawals and pensions are left out.

## Income and spending

- The same amounts as in Transactions: without own transfers, other currencies at the NBP rate of the day ([bank-statements.md](bank-statements.md)).
- Besides a year, the last 12 months up to today (`rolling` in the answer of the present year, `?range=12m` for the file).
- Saved = income − spending; the saved part = saved ÷ income.
- A month before the first statement has no data. The month in progress is hatched.
- The average, the best and the most expensive month take only finished months the statements cover in full.

## Categories

- Average monthly spending of the finished months, against the same months a year before, only when statements cover all of them.
- A household without a budget has no such tab; income and spending show spending as one sum.

## Loans

- Installments from the schedule paid by the end of the period, added up by year. An overpayment counts in the year of the installment it followed.

## CSV and print

Every tab has "Download CSV" (`/api/reports/YYYY/csv?tab=wealth|flow|categories|loans|year`) and "Print" for the open tab. Below every chart is a table with the same numbers.
