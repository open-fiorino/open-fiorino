# Brokers and investment accounts

## Brokers and account types

The only list is in `apps/api/src/investments/brokers.ts`.

| Broker | Account types | File import |
|---|---|---|
| XTB | regular, IKE, IKZE, OKI | adapter `xtb` ([layout](xtb-format.md)) |
| Bossa (DM BOŚ) | regular, IKE, IKZE, OKI | adapter `bossa`; both histories checked on real files |
| ING Makler | regular, IKE, IKZE, OKI | pointing to columns |
| mBank eMakler | regular, IKE, IKZE, OKI | pointing to columns |
| BM PKO BP | regular, IKE, IKZE, OKI | pointing to columns |
| Interactive Brokers | regular | adapter `ibkr` (Flex Query, XML or CSV), not checked on a real file |
| Other (own name) | regular, IKE, IKZE, OKI, PPK | pointing to columns |

Without a file any account is kept by hand (Investments, "Add a transaction") or through an MCP agent (`create_account`, `add_transactions`). It works the same at every broker.

- PIT-38 takes only regular accounts.
- A PPK may have only its value on a day (operation `value`), without trades: [calculations.md](calculations.md#accounts-known-only-by-value-ppk).

## How the import picks an adapter

1. Every adapter scores the file (`detect`): 0 is not its format, 1 surely is.
2. The highest score wins. When the two best differ by 0.1 or less, the person picks the broker.
3. When none fits, the app shows the start of the file (up to 15 rows and 12 columns) and asks for columns: date, kind, amount, and optionally share, quantity, price and comment. The kind is told by Polish words. The currency is PLN.
4. CSV is read as UTF-8, and when it is not, as Windows-1250.

## Bossa

> Both histories were checked on real files. The financial history alone is enough; the securities history adds the time of trades and tells commission from accrued interest of bonds.

- Export: Portfel → Historia finansowa (all flows) or Historia papierów (trades), option "Eksportuj do CSV".
- CSV `;`, Windows-1250, decimal comma, date `DD.MM.YYYY` or `YYYY-MM-DD`.
- Securities history: `data;papier;isin;ilość;-;cena;wartość;prowizja;po prowizji` (sometimes also `waluta`); the column `-` has `K` or `S`.
- Financial history: `data;tytuł operacji;szczegóły;kwota`, the newest first, days without hours. A trade is one netted amount with `NAME (ISIN) 10 x 50.00 PLN nr …` in the details: what is above shares times price is the commission. For a listed bond that difference also holds accrued interest, so the amount stays whole. Dividends, interest and redemptions have only a name in the title, sometimes a longer one than in trades; the one similar name of the file or the account is taken.
- A layout with `papier;isin;ilość;cena` columns in the financial history is read too (from public descriptions).
- Both files on one account, in any order: a trade with the same day, security, quantity and price is saved once, and the row with the time wins (`imports/settle.ts`).
- The header row is found by names, not by number. A column of the share (`papier`, `walor`) or exactly the four columns of the financial history are required, so a bank statement does not look like a Bossa file.
- Commission is always a separate `fee` operation. The trade keeps its gross amount.
- Symbol: from the shared ISIN table (below), for example `ORLEN` with `PLPKN0000018` → `PKN.PL`. Without a match, `papier` with the market suffix of the ISIN country, and a hint to fix the price source.
- Price currency: from the file when it has it, otherwise the quote currency of the market.
- Identifier: the order number, without it a fingerprint of the row with a running number. A second upload adds nothing.
- When amounts have no sign, the direction follows from the kind of operation.

## ISIN → quote symbol

An adapter that knows only the name of a security also gives `isin`. The import then looks for the symbol:

1. In the table of the largest GPW companies in `prices/isin.ts`.
2. In remembered answers of the price source, table `isin_symbols` (a miss is asked again after 30 days).
3. In the search of the price source, which gets the ISIN alone; at most 10 questions a file, and none after the first error.

- The same security from two brokers becomes one share, because it has the same symbol.
- A price source set by hand wins. Otherwise a new upload moves earlier operations of the account to the symbol found.
- An unknown ISIN does not stop the import.

## Interactive Brokers

> The layout follows the Flex Query documentation (IBKR Reporting Reference). It was not checked on a real file.

- Export: Client Portal → Performance & Reports → Flex Queries → Activity Flex Query. Sections: Account Information, Trades (Executions), Cash Transactions, Corporate Actions. Period since the account was opened, XML or CSV, date `yyyyMMdd`.
- Both formats are read alike: field names without case and signs (`CurrencyPrimary` = `currency`, `AssetClass` = `assetCategory`, `ClientAccountID` = `accountId`). XML: `<FlexQueryResponse>` with `Trade`, `CashTransaction`, `CorporateAction`, `AccountInformation`. CSV: every section has its own header row; `BOF`/`BOS`/`EOS`/`EOF` rows and `HEADER`/`DATA` prefixes are allowed.
- Date: `yyyyMMdd`, `yyyy-MM-dd`, with a time after `;`, `,` or a space. Another format gives a warning about unread rows.
- Account: the IBKR number (`U…`). The base currency is from Account Information, without it from rows with `fxRateToBase` = 1. A file with several accounts is refused: one Flex Query for an account.
- Amounts are converted to the base currency by `fxRateToBase`. The price stays in the currency of the trade.
- Trades: the sign of `quantity` decides between a purchase and a sale; the amount is `proceeds` converted. `ibCommission` and `taxes` are separate `fee` operations. Only `STK`, `ETF` and `FUND`; conversions (`CASH`), options and contracts are left out with a warning, but the commission of a conversion is saved. Rows with `levelOfDetail` other than `EXECUTION`/`DETAIL` are left out, so nothing counts twice.
- Flows: Dividends and Payment In Lieu → dividend, Withholding Tax → tax, Deposits/Withdrawals → deposit or withdrawal, Broker/Bond Interest → interest, Other Fees and Commission Adjustments → fee.
- Symbol: the IBKR symbol with spaces turned into dots (`BRK B` → `BRK.B.US`), the market from `listingExchange` (`IBIS` → `.DE`, `LSE` → `.UK`), without it from the ISIN country or the currency. A dividend gets the symbol of the trade with the same `conid` or ISIN.
- Splits (`FS`, `RS` and descriptions with `SPLIT`) are not operations: the app takes them from quotes. A warning lists them. Other corporate actions are left out with a warning.
- Identifier: `trade:<tradeID>` for a trade and its commission, `cash:<transactionID>` for flows. A second upload of the same report, XML or CSV, adds nothing.

## Adding an adapter

1. A folder `apps/api/src/imports/adapters/<broker>/` with an `index.ts` that exports a `BrokerAdapter` (`adapters/adapter.ts`):
   - `id`, `broker` (from `brokers.ts`), `name`, `hint` (where to get the file), `accept`, `verified` (`false` until the layout is checked on a real file);
   - `detect(file)`: a score 0–1, never throws; 0 for files of other brokers and bank statements;
   - `read(file)`: a `BrokerFile` with operations, or a `BrokerFormatError` with a sentence that says what to do (texts in `i18n/pl.json`).
2. Helpers from `adapters/common.ts`: `parseNumber`, `parseTime`, `classify`, `rowIds`, `symbolOf`. `fileRows` from `adapters/mapped.ts` reads CSV in Windows-1250.
3. Rules: a symbol with the market suffix (`CDR.PL`), a signed amount in the account currency, a stable `externalId`, commission as a separate `fee`.
4. An invented sample in `samples/<broker>-sample.*`, without real people or account numbers.
5. Tests `<broker>.spec.ts` beside the adapter: purchase, sale, dividend, commission, the same identifiers on a second read, Polish letters, `detect` for its own file and 0 for files of the others.
6. An entry in `ADAPTERS` in `adapters/index.ts`.
