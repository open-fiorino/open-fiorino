# Rates of return and their sources

The calculations of Investments checked against literature. Code: `apps/web/src/app/features/investments/returns.ts` and `apps/api/src/investments/engine.ts`; the cards to share count the same time-weighted rate on the server in `apps/api/src/investments/share.ts`. Examples from textbooks are tests in `returns.spec.ts` and `engine.spec.ts`.

## Three rates, three questions

| Question | Rate | Where |
|---|---|---|
| How much did my money earn in this period? | result ÷ own money | title and line of the chart |
| How much is it a year, with the days of deposits? | money-weighted (XIRR) | yearly average |
| Do I pick better than the market? | time-weighted (TWR) | comparison with the market |

### Result to own money

`(value at the end − value at the start − net added) ÷ (value at the start + the most net money added)`

- Money from sales and dividends spent on the next purchase is not a new deposit. Buying for 1000 zł, selling for 1000 zł, buying again for 1000 zł and earning 100 zł is +10%, not +5%.
- Deposits follow from purchases and sales, so a file without deposits counts the same.
- It is a simple rate of the period, as in `(EV − BV − CF) ÷ (BV + CF)` ([Kitces](https://www.kitces.com/blog/twr-dwr-irr-calculations-performance-reporting-software-methodology-gips-compliance/)). It does not say how long a deposit worked; XIRR does.
- [Modified Dietz](https://en.wikipedia.org/wiki/Modified_Dietz_method) weighs deposits by time but strays from the exact rate with large deposits and long periods, so it is not used.

### Money-weighted (XIRR)

- The rate at which deposits, withdrawals and today's value give zero; a year has 365 days.
- Checked on two examples from [AnalystPrep, CFA](https://analystprep.com/cfa-level-1-exam/quantitative-methods/money-weighted-and-time-weighted-rates-of-return/): 35.08% and 7.71%.
- Shown only from a full year on. The [GIPS](https://www.gipsstandards.org/) standard forbids annualizing shorter periods.

### Time-weighted (TWR)

- The product of daily rates `(value at the end of the day + withdrawals) ÷ (value of the day before + deposits)`, as in [Portfolio Performance](https://help.portfolio-performance.info/en/concepts/performance/time-weighted).
- Checked on the example of that manual (25.58%) and of AnalystPrep (8.7% a year).

### Falls from the peak (drawdown)

`the line on a day ÷ its highest point so far − 1`, on the time-weighted line, so a deposit or a withdrawal is neither a rise nor a fall (`falls.ts`).

- A fall starts on the last day of a top and ends on the first day the line is at least as high again. The depth is taken at the lowest close ([maximum drawdown](https://en.wikipedia.org/wiki/Drawdown_(economics))).
- After a fall of `d` the way back is `1 ÷ (1 − d) − 1`: 25% after 20%.
- After inflation the line is in the prices of the first day. Days without any money at work keep it still.
- Accounts known only by value (PPK) are outside. Badges look for falls of 20% on the same kind of line (`drops`).

## Other calculations

| What | Method | Source | Result |
|---|---|---|---|
| Comparison with the market | the same deposits on the same day in a fund | [Long–Nickels PME](https://en.wikipedia.org/wiki/Public_Market_Equivalent) | agrees; the fund is not sold below zero |
| After inflation | `(1 + nominal) ÷ (1 + inflation) − 1` | [AnalystPrep](https://analystprep.com/cfa-level-1-exam/required-rate-of-return-explained-risk-free-rates-risk-premiums-and-inflation/) | agrees |
| Price and exchange rate | `(1 + price change)(1 + rate change) − 1` | [AnalystPrep](https://analystprep.com/study-notes/cfa-level-iii/currency-movement-on-portfolio-risk-and-return/) | the sum agrees (−2.892% in the example); the common part is added to the price |
| Sale | FIFO on the account | PIT act, [taxes.md](taxes.md) | agrees |

## Simplifications made on purpose

- The result does not subtract tax on profits.
- Commissions stand with dividends and fees, not in the cost of shares. The whole result is the same.
- Inflation is HICP from Eurostat, not CPI from GUS; their baskets differ slightly.
- Accounts known only by value (PPK) are outside the percent, because deposits cannot be told from profit.
- The market fund has no commission.
