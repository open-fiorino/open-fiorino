# Revolut

Layout with Polish headers confirmed on three real files of November 2026 ([finanse](https://github.com/RobertBirek/finanse)). English headers come from an older source. Not checked by us. Where to get it: [Revolut's help](https://help.revolut.com/pl-PL/help/profile-and-plan/managing-my-account/account-statement-per-chosen-currency/), which does not say whether "Excel" gives CSV or XLSX.

- CSV `,`, UTF-8, days with hours, a decimal point.
- The day is the one the operation was completed, as the balance follows it.
- The fee stands apart but leaves the account together with the operation, so it is part of the amount.
- Only `ZAKOŃCZONO` or `COMPLETED` is saved. The rest is counted as not booked yet or undone.
- No number of the account. Each product and currency is an account of its own, found again by its name.
