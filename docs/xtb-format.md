# XTB files

> The 2026 XLSX layout was checked on real exports from an account in PLN and one in USD: the sum of operations and the number of shares agree with the file. The other layouts come from public descriptions and samples.

Only cash operations are read, because they hold every event. The table is found by its headers, not by a row number.

| Layout | Sheet | Columns |
|---|---|---|
| XLSX 2026 | `Cash Operations` | Type, Instrument, Ticker, Category, Time, Amount, ID, Comment, Product, Position ID |
| older XLSX | `CASH OPERATION HISTORY` | ID, Type, Time, Comment, Symbol, Amount |
| CSV | – | ID; Type; Time; Symbol; Comment; Amount |
| MHTML | – | as the older XLSX, in an HTML table |

- Quantity and price are in the comment: `OPEN BUY 34/42.5658 @ 11.7480` is 34 shares done at 11.748. Newer files add the symbol: `OPEN BUY AAA.PL 34 @ 11.7480`.
- The sheet `Open Positions` is a check: when the number of shares differs, the import warns that the history is incomplete.
- `CLOSE BUY` is a sale.
- The amount is in the account currency. When the file does not give it, it is guessed from the ratio of amount to price.
- A closed position may take two rows: `Stock sale` returns the cost and `close trade` gives the result. They are added up, unless the rate shows that the sale already has the full amount.
- An unknown kind of operation is saved without effect on the result, with a warning.
