# XTB

Checked on real exports from an account in PLN and one in USD. The older CSV and HTML layouts come from public descriptions.

## Account history (`cash`)

1. Open xStation on a computer, go to Historia (History).
2. Pick the range since the account was opened.
3. Click the export to Excel. The sheet `Cash Operations` is the one that is read.
4. Export every account (PLN, USD, IKE…) to its own file.

- One row per cash flow with an identifier of its own, so `ref` is the broker's.
- Shares and price of a trade are in the comment: `OPEN BUY 34/42.5658 @ 11.7480` (34 is this fill of the whole order).
- A closed position may take two rows, the sale at cost and the result; the parser puts them together.
- The sheet of open positions becomes `balances`, and the app compares it with the counted shares.
- The currency comes from the file, its name or the ratio of money to prices. When none says it, `currency` is null and the app assumes PLN and says so.

Layout in detail: [docs/xtb-format.md](../../docs/xtb-format.md). The file does not say whether the account is an IKE: the app asks.
