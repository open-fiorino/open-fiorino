# Businesses (JDG, sole traders)

The `/businesses` screen: how much can safely be paid out, what is due and how much of a lease is left. Code: `apps/api/src/business/engine.ts`, rates: `apps/api/src/business/rules.ts`.

Businesses are an add-on of Debts, switched by each person on the settings of Debts (`/loans/settings`, card "Dodatki").

It is an estimate for putting money aside, not a tax return or bookkeeping.

## The business and its account

- A business has a name, an owner (the person who added it), a form of taxation, a kind of ZUS and a VAT settlement.
- The business account is a bank account picked in its settings. An account belongs to one business at most.
- It is outside the household budget: its transactions are not in envelopes, reports, bills, 50/30/20 or savings on the dashboard. They stay on the list of transactions, marked as business.
- A payout from the business to a household account is not an own transfer: at home it is income, in the business a payout, not a cost.

## Safe payout

Balance of the account − reserve for taxes and ZUS − two months of business costs.

- The reserve is payments for the month shown (due in the next one) and those for the month before that are unpaid and not past due. Paid ones are told by the words ZUS, VAT, JPK, PIT, PPE, tax office and micro-account in a transaction of that month.
- Monthly costs: the average spending of the three full months before, without payouts home and payments to ZUS and the tax office, plus the ZUS contributions of this month.
- A payout home: an expense to a household account (by the number of the other side, or the same amount on a household account within 3 days).

## Income and payouts

- A chart of the last six months, the current one hatched: net income and the payouts in it.
- Net income is what came to the business account, divided by 1 + the VAT rate of the year when the business pays VAT. A year without a confirmed rate leaves the month empty and outside the share.
- Months before the first transaction are empty, not zero. The chart needs the account seen in full.

## Taxes and ZUS

- Income is what came to the business account; costs are spending as above. With VAT both are divided by 1.23 (23% is assumed on both sides).
- Social contributions: full, preferential, Mały ZUS Plus from the given base (between 30% of the minimum wage and 60% of the forecast average), or zero during the start relief. Sickness only when ticked. The Labour Fund from a base of at least the minimum wage.
- Health: 9% of income on the scale, 4.9% on linear tax, not less than the minimum; on the lump sum an amount from the income threshold since the start of the year.
- Advance on income tax: tax on income since the start of the year minus tax up to the month before. The scale deducts social contributions, linear tax also health up to the yearly limit, the lump sum social contributions without the Labour Fund and half of health. Rounded to full złoty.
- VAT: 23/123 of the difference of income and spending, not less than zero; quarterly for the quarter up to the month shown.
- Due: ZUS and the advance on the 20th, VAT on the 25th of the next month (after the quarter when quarterly). Dates are not moved from a weekend.
- A year without confirmed rates in `rules.ts` has no reserve and no safe payout, and the screen says so.

## Due dates

Payments to the end of the next month: ZUS, the advance, VAT and lease installments. A payment is put aside when the balance covers it and all earlier ones.

## Leases

- A lease belongs to the business and does not burden the household budget. On the list of loans it stands apart, marked as business, outside the sums of the home. Whoever sees the business in full sees it.
- Installments are net. Paid are those due up to today; left to pay is the number left × the installment. The buyout is given apart.

## Who sees what

A business is seen like its account: in full with the reserve, dates and leases; "balance only" shows the balance and this month's payout; a hidden account hides the business. Without an account the owner's "New accounts by default" says who sees it. An administrator who sees it in full changes it.
