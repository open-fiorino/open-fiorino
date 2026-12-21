# Bills and payments

The `/bills` screen, called Payments: what leaves the accounts in the next 30 days, and when. Code: `apps/api/src/bills/engine.ts`.

## A regular payment from a statement

- Transactions of the last 3 years are taken, without own transfers, from accounts seen in full.
- They are grouped by account, direction and words of the other side, as with an "always so" rule.
- In a group, charges of a similar amount (up to 35% apart) and at least 20 days apart form a series. Two subscriptions of one company differ in amount or day, so they make two series.
- The cycle follows from the gaps: a month 24–38 days, 2 months 52–70, a quarter 80–100, a year 340–390.
- A series becomes a proposal after 3 charges in one cycle.
- Shopping in one store is not a regular payment: between two charges of a series there can be at most 2 others of the group.
- Groceries, eating out, fuel, parking, taxis, cinemas and books are not proposed either, even when the visits come monthly: they repeat by habit, not by contract. The list of companies says what a shop sells, else its category does. One can still be added by hand.
- A series has ended when the statement reaches past the next charge plus a third of the cycle and there is none.
- A proposal is accepted or rejected; a rejected one does not return. A payment can also be added by hand, with or without an account.

## Amount

- The last three equal (within 1%): the next is the same.
- Two equal and the last different: a price change, with a warning and a diamond in the calendar.
- Otherwise the average of the last three, marked as estimated.
- Monthly average: amount × payments in a year ÷ 12. Income is outside the sum.

## In Envelopes

- The payments of a month are one tile there. A payment counts its usual amount until it is charged, then the real one; the difference returns to the money to distribute or leaves it.
- A payment that changes ("Zmienia się") says "about". Its real amount can be typed before the statement comes.
- A payment every quarter counts whole in its month.

## Calendar and matching

- 30 days from tomorrow. A payment is a circle, a price change a diamond, income a triangle, always with a word beside it.
- Dates run from the last charge on the statement. A charge up to 7 days before or after a date pays it.
- When the statement reaches 7 days past the date and there is no charge, the payment is marked as missed.
- Payments belong to the saving pillar. Loan installments stand in the calendar and count in the forecast while the person has debts on; they come from the schedule, on the day of collection. Their transactions are matched as on the loan page ([loans.md](loans.md)) and make no regular payment of their own, so an installment counts once.

## Warnings

- A higher or lower price, as above.

## Who sees what

A payment with an account is seen by whoever sees the account in full; without one, by the whole home except a child. An administrator adds and removes it.

## Balance forecast

Under the calendar: money on the home's accounts for the same 30 days. Without any known balance it is one line with a link to set it.

- It starts with today's balances of accounts seen in full, in PLN. Accounts without a balance are left out, and the screen says how many.
- The line "regular payments only" subtracts payments and installments on their days and adds regular income.
- The line "with everyday spending" also subtracts the daily average of the last 90 days without regular payments and installments.
