# Budget

The `/budget` screen: one month of the household in two views, "Miesiąc" and "Wydatki". Everything comes with one request, `GET /api/budget?month=YYYY-MM`. Code: `apps/api/src/budget/engine.ts`.

It counts like Transactions and Reports: accounts of the home seen in full, without own transfers and undecided duplicates, currencies at the NBP rate of the day.

- **Month**: spending day by day against the month before. The comparison in the title is with the same day of that month.
- **Usual**: the average of at most 3 months before the one shown that have transactions.
- **Forecast to the end of the month**: spent so far plus the usual spending divided evenly over the days left.
- **Cushion**: balances of accounts ÷ the usual spending of a month. Without investments and business accounts.
- **Spending**: categories against the usual amount, and payees. A payee is told by the first words of the description, so shops of one chain are together.
- **Flow of the month**: where money came from and went. Both sides are equal: a surplus is "saved", a shortage comes "from savings".
- Purchases hidden from the person are not among payees. They count only in sums.
- Months side by side are in Reports, which also show the last 12 months ([reports.md](reports.md)). The link is there while Reports are on.
