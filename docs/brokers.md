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

## The import screen

One list of banks and brokers (`GET /api/imports/sources`), then three steps: whose file it is, how to get it and where to drop it, whose account it goes to. A file dropped at once is recognised (`POST /api/imports/recognise`); when neither a bank nor a broker of ours writes it, the person says which it is and points at the columns.

## How the import picks an adapter

1. Every adapter scores the file (`detect`): 0 is not its format, 1 surely is.
2. The highest score wins. When the two best differ by 0.1 or less, the person picks the broker.
3. When none fits, the app shows the start of the file (up to 15 rows and 12 columns) and asks for columns: date, kind, amount, and optionally share, quantity, price and comment. The kind is told by Polish words. The currency is PLN.
4. CSV is read as UTF-8, and when it is not, as Windows-1250.

## Bossa and XTB

Their files are read by integrations: [integrations/bossa](../integrations/bossa/README.md), [integrations/xtb](../integrations/xtb/README.md). What an integration is: [integrations.md](integrations.md).

- Both Bossa histories go to one account, in any order: a trade with the same day, security, quantity and price is saved once, and the row with the time wins (`imports/settle.ts`).
- Commission is always a separate `fee` operation. The trade keeps its gross amount.
- A redemption of bonds is one amount: the nominal value of the bonds held, and the rest is the last interest.

## Before a file is saved

1. `POST /api/imports/broker` with `preview=true` reads the file and counts what it would add; nothing stays in the database.
2. The person picks the account: one already at this broker or a new one. A file with a known account number picks it by itself.
3. The kind of the account (regular, IKE, IKZE…) is asked once and remembered (`kind_confirmed`), because no file says it. It can be skipped: the account then counts as a regular one, Investments say so in one line and the kind is set in Settings → Investing.

## ISIN → quote symbol

An adapter that knows only the name of a security also gives `isin`. The import then looks for the symbol:

1. In what earlier files of the household said about listed bonds.
2. In the table of the largest GPW companies in `prices/isin.ts`.
3. In remembered answers of the price source, table `isin_symbols` (a miss is asked again after 30 days). What a file says never goes there.
4. In the search of the price source, which gets the ISIN alone; at most 10 questions a file, and none after the first error.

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

## Adding a broker

See [integrations.md](integrations.md#adding-one).
