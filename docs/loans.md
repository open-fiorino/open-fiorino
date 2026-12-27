# Loans

Code: `apps/api/src/loans/engine.ts`. Inside, amounts are in whole grosze.

The settings of Debts (`/loans/settings`, the last entry of the pillar) switch the add-on for businesses and the reminders of an installment and of the end of a fixed rate.

## Schedule

- Installments every month on the day of the first one; for the 31st in a shorter month, the last day.
- **Interest**: balance × yearly rate ÷ 12, rounded to a grosz.
- **Equal installments**: the annuity formula `S × i ÷ (1 − (1 + i)^−n)`, where `i` is the monthly rate and `n` the number of installments left. At 0% it is balance ÷ `n`.
- **Decreasing installments**: the same part of the principal every month (balance ÷ `n`) plus interest.
- **The last installment** pays the whole balance and evens out rounding, so the principal always adds up to the amount of the loan.
- **Grace period**: the first installments are interest only. They count among the installments, so the rest pay the principal.
- **Length**: the form takes the day of the last installment, or their number. Both days count; a last day moved by a holiday counts as the nearest installment.

## Tranches and costs

- **The amount** is what the contract grants, with costs added to the principal. Tranches (paid out or planned) and added costs may add up to less: the rest waits without a day. Without tranches the whole amount came a month before the first installment.
- **Interest** with tranches counts from the day of each one, also inside a month.
- **The first full equal installment** is counted from the whole amount granted, as banks do, also while a part waits. Interest is counted from what was paid out, so the principal falls faster and the loan may end sooner.
- **Later** the installment is counted again only when the rate changes or an overpayment lowers it: from what is owed and still to be paid out, over the installments left.
- **Costs**: added to the principal (interest grows on them), paid once, every month or every year. Those paid beside the installments never change the schedule.
- **Counting of days**: 1/12 of the rate a month, 30/360, actual/365 or actual/360. An installment on a weekend or a Polish holiday may wait for the next working day.
- **The installment of the contract**, when given, holds until something counts it again.

## The bank's list

`integrations/pekao` reads the history of a loan from CSV, in the form and in Import, which asks which loan it is. When at least two installments went out of one account on their days, a loan without an account gets that one, whichever file came first (`adopt.ts`). The form takes tranches, added costs and the first day from it. Under the schedule a pasted schedule or a file is compared with ours; a difference up to a grosz is rounding. The file is never saved, only its installments, when a person keeps them with the loan.

## Rate

| Kind | How it is counted |
|---|---|
| Fixed | one rate; a change is typed by hand |
| Periodically fixed | a fixed rate up to a day, then an index plus margin |
| Variable | an index plus margin from the start |

- The person types the value of the index, such as WIBOR 6M: it is an assumption of the forecast. With `WIBOR_RATES=on` the form offers a monthly average, see below.
- From tomorrow on the forecast counts the assumed index plus margin. Recorded rate changes count up to today and from their own day when later; a change recorded for the day of moving to a variable rate wins over the assumption.
- The assumption is changed in the loan form or in the terms on its page.

### Public rates beside a loan

All stand in one table for the whole server (`shared_rates`: a kind, a day, a rate). Each source is asked once a day; one that fails or sends nonsense changes nothing and is asked again after three hours. None of them ever changes the rate of a loan: the contract decides.

- **NBP reference rate**: every change since 1998 from the [archive of the National Bank of Poland](https://static.nbp.pl/dane/stopy/stopy_procentowe_archiwum.xml). The history of rates of a loan that follows the market shows it for the same periods. When it moved after the last recorded rate, within the time the loan has a variable one, the page says so and leads to recording a new rate (`loans/reference.ts`).
- **Average of new home loans**: all new ones in zloty, from the European Central Bank (`MIR.M.PL.B.A2C.A.R.A.2250.PLN.N`), which allows reuse with its name. The calculators of a loan with a home value show it beside the rate of the next installment. It comes about two months late and is marked old after four.
- **WIBOR, off by default** (`WIBOR_RATES=on`): monthly averages of 1M, 3M and 6M from [Eurostat](https://ec.europa.eu/eurostat/databrowser/view/irt_st_m). The form offers one next to an index named like that; nothing is saved until the person saves the form. A bank takes the value of one day, so its letter wins. The administrator of WIBOR, GPW Benchmark, wants a licence for passing it on, and Eurostat gives rights only to its own data. So whoever hosts the app for others for money has to settle this first. POLSTR has no free source.

## Changes

Changes are separate events with a date; the schedule is always counted from the start of the contract.

- **A rate change** works from the first installment on or after its day. The installment is counted again for those left.
- **An overpayment** lowers the balance right after the last installment before its day, or on it.
  - *Shorter period*: the installment (or its principal part) stays and there are fewer of them.
  - *Lower installment*: the end stays and the installment is counted again.
- An overpayment above the balance pays the loan off.
- **The bank's balance** is a checkpoint: it replaces our balance after the last installment before its day, or on it. The number of installments stays.

Editing the contract keeps overpayments, rate changes and bank balances and counts the schedule again with them. The preview in the form asks the server for the same calculation the list shows after saving.

Installments dated up to today count as paid. The balance is the state after the last of them and its overpayment.

## Removing a loan

The loan goes with its overpayments, rate changes, links and the bank's list; transactions stay. For a day the person who removed it can bring it back whole (`removed_things`), without links to what is gone by then.

## Who repays and the account

All fields are optional. Code of the matching: `apps/api/src/loans/payments.ts`.

- **Who repays**: a person from the home or "together".
- **Account and day of collection**: a day in the month of the installment; without it, the day of the schedule.
- **Matching**: an expense from that account, at most 2% off the scheduled installment and at most 5 days from the day of collection. The nearest day wins, then the nearest amount; one transaction pays one installment.
- **Installments kept from the bank's list** take the one expense of the same amount, at most a day apart. With none or several, the loan's schedule page asks which one it was. Their split into principal and interest is the bank's.
- In the transaction details a person can point to it as an installment of a chosen loan, or detach a matched one; then that month has none.
- **State of this month's installment**: went through, waiting, late (no transaction 5 days after the day of collection).
- **Visibility**: an account hidden from a person shows neither by name nor through the state or the transaction. Saving the loan by such a person leaves the account unchanged.

## Interest by year and rate history

Code: `apps/web/src/app/features/loans/model.ts`, `overpaymentEffect` in `engine.ts`.

- **Chart by year**: a bar for each year of the schedule, from the bottom principal, overpayments and interest. The sums of bars equal the sums of the schedule. A year with an installment after today is paler.
- **More principal than interest**: the first installment from which the principal stays larger to the end.
- **Rate history**: consecutive installments with the same rate are one period, with its lowest and highest installment.
- **Effect of an overpayment**: the schedule with all changes minus the schedule without this one.

## Views

Overview, Schedule, Calculators (nothing there is saved) and Contract and changes: the terms, overpayments and other events, and the history of rates. A paid-off loan has no calculators. The calculators count one loan, so with more loans they link to the payoff plan, which ends earlier, as it passes on installments of loans already paid off.

## Overpay or save

One card on the Calculators view. It adds an overpayment to a copy of the schedule: once today, or every month after each installment. Nothing is saved. Code: `simulate` in `engine.ts`, `saving.ts`.

- **Fee**: a percent of each overpayment up to a chosen day (without one: always). "Net" is less interest minus the fee. While the fee still applies, an overpayment right after its end can be counted.
- **Rates side by side**: the rate of the loan, and a deposit and ten-year bonds after 19% tax. The deposit that equals the loan is the loan's rate ÷ 0.81.
- **The same money both ways**: every month spends the installment as it goes now plus the extra money. Overpaying, whatever is left once installments fall or end is put aside. Saving, the extra money is put aside. What is put aside earns the chosen rate after tax, every month. The lines are what each way earned so far.
- **Where rates come from**: `apps/api/src/prices/shared-rates.ts`, once a day into `shared_rates`. Deposits: the average of new ones up to a year from the European Central Bank. Bonds: the first year of the series sold this month, from the page of the Ministry of Finance. Each has its month and is marked when it is old; a person can type their own.
- **Rainy-day money**: three to six months of spending. Spending is the average of the last three full months, savings are the balances in zloty; both can be typed.
- The sentence at the top compares today's rates only. It is a calculation, not advice.

## Annex calculator

A new fixed rate holds from the next installment for 3, 5 or 7 years; then the loan returns to the rate it would have without the annex.

- **The cost returns** after as many installments as it takes for their difference to cover it; "never" when the installment does not fall.
- **Result during the annex**: the sum of lower installments minus the cost.
- **Result on the whole loan**: less interest to the end minus the cost.
- Verdict: the cost returns during the annex; it returns only later but the whole loan is ahead; or the annex does not pay.

## Payoff plan

The second view of `/loans`, with two or more loans left to pay; with one the address leads to its calculators. All loans together, code `apps/api/src/loans/payoff.ts`.

- Every loan gets its scheduled installment. Without an extra amount the result agrees with the schedules to a grosz.
- The extra monthly amount overpays one loan, shortening it. The installment of a paid-off loan goes to the next one.
- Order: the most expensive first (avalanche, the highest rate) or the smallest first (snowball, the smallest balance).
- The saving is less interest minus overpayment fees from the contract.

## Value of the home

Today's value of the homes joined to the loan on the Home and things screen, shown beside the loan with the value after the debt. It counts in net wealth in Reports, not in savings. See [things.md](things.md).

## What is not counted

Fetching of indexes such as WIBOR. Business leases are counted by Businesses ([businesses.md](businesses.md)); the list of loans only shows them, outside the sums of the home.
