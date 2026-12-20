# Erste Bank Polska

Santander until April 2026. Layout confirmed on real files of August and September 2026 by [MyFinances](https://github.com/michLukaszewicz/MyFinances) and in November 2026 by [actual-importer](https://github.com/szymonprz/actual-importer). Not checked by us.

- CSV without a header, UTF-8. The person picks the separator: `;`, `,`, a tab or `|`.
- The first line sums the account up: day of the export, start of the period, number, owner, currency, a field that differs between sources (not used), the final balance and the count.
- Then: day booked, day of the operation, description, the other side, its account, amount, balance, number of the row.
- Older files of Santander in Windows-1250 are not promised to work.
