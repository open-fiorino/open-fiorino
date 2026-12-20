# Bank statements

## Formats

| File | Read by |
|---|---|
| Statement of a bank from the import list | its integration in `integrations/`, with a README on the layout, where to get the file and who confirmed it |
| MT940 (`.sta`, `.txt`) of any bank | `apps/api/src/bank/parsers/mt940.ts`, by the fields `:20:` and `:61:` |
| Any other CSV | the columns of date, amount and description the person points at |

Encoding: UTF-8, and when the file is not, Windows-1250.

The import screen says for every file whether we read its layout from a real file ourselves, authors of other open projects did, or it follows descriptions only.

A file may hold several accounts (mBank's list, ING, Millennium, Alior, BNP Paribas, Revolut). Each is previewed and saved on its own, and undone on its own. Blockades, refused operations and repeated rows of one card are left out, and a warning says how many.

## Upload

1. A preview: bank, account, period, the number of new operations and of those already there.
2. The account is told by its number. A number with its middle covered fits the only account with the same ends. A file without one goes to the account that already has most of its operations; otherwise you pick an account or make a new one. When the number in the file differs from the chosen account's, a warning shows. The number of an account hidden from the person works like an unknown one.
3. The balance from the file (MT940 `:62F:` or a balance column) is saved for the day of the last operation. Without it you type one for a chosen day. Today's balance is that one plus later transactions.
4. A balance from a file replaces the present one unless it is older; a typed one always does.
5. Undoing a statement that set the balance brings back the one there would be without the file.

## Duplicates

Every operation gets a fingerprint of date, amount, description and sender, and a running number among identical ones in the file. The pair is unique on an account. A second upload adds nothing, and two real identical payments of one day both stay.

A removed operation is remembered, so uploading the file again does not bring it back.

## Possible duplicates

The same purchase may be in two statements with different descriptions. A transaction with the account, day and amount of an earlier one from another statement, or typed by hand, is marked as a possible duplicate, to be removed or kept as separate. Two identical operations of one file are not duplicates.

Until decided it enters no sum of income and spending: Transactions, Envelopes, Dashboard, Reports, 50/30/20 and the tools of chat and MCP. Lists still show it, and screens say how many they left out. The rule is in one place: SQL `maybe_duplicate` and the views `counted_tx` and `counted_tx_parts`. The balance counts all transactions.

## Categories and rules

One screen, `/transactions/rules`, opened from the settings of Transactions. It is not in the menu, as it is set rarely; people who only look see it without adding and removing.

- Every home gets a few categories and rules once, at the start.
- A rule is a word or a few from the description. The longest match wins; case and Polish letters do not matter.
- "Always so for similar ones" saves a rule and applies it at once to all transactions. A category chosen by hand without a rule stays.
- The panel of uncategorized ones proposes a category from similar transactions. Take one, all, or pick another; every choice can be undone.

## Splits, tags and notes

- A transaction can be split into parts in different categories. Parts have its sign and add up to its amount to a grosz.
- Envelopes, reports and 50/30/20 count each part in its category (view `bank_tx_parts`).
- Up to 10 tags of 30 characters, and a note; search covers both.
- Uploading a statement again does not change splits, tags, notes or categories chosen by hand.

## Bulk actions

Selected transactions get a category, a tag or the mark of an own transfer, or are removed, all at once. The person must be allowed to change all of them; otherwise nothing changes.

## Own transfers

A transfer between own accounts is neither spending nor income. It is recognized when:

- the number of the other side is one of your accounts, or
- the same amount leaves one account and comes to another within 3 days.

Accounts of the home and of each business are matched apart, so a payout from a business is income of the home ([businesses.md](businesses.md)).

An automatic transfer remembers the account on the other side. Whoever does not see that account sees a plain expense or income, also in sums, the export and MCP; a mark set by hand works for everyone. A choice made by hand is not overwritten later.

## Accounts in another currency

Amounts are counted in PLN at the average NBP rate of the day of the transaction, in all sums.

- A day without an NBP table takes the last rate before it.
- Rates are fetched in the background since the first transaction. One rule for both: SQL `fx_rate` for the bank, `prices/fx.ts` for investments.
- The list shows the amount in the account currency, and in PLN in a column of its own.
- Without a rate the transaction is marked, stays in its own currency, and sums in PLN leave it out and say how many there are.
- The balance enters savings on the dashboard at the last rate, and the wealth in reports at the rate of the end of each month.
- The amount filter and sorting use the account currency.
