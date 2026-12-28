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
3. The balance from the file (MT940 `:62F:` or a balance column) is saved for the day of the last operation. Today's balance is that one plus later transactions.
4. A saved account without any balance asks "Ile było na koncie?" before the next account of the file or the next file (see [Asking for the balance](#asking-for-the-balance)). "Zrobię to później" leaves it with "Podaj saldo".
5. A balance from a file replaces the present one unless it is older; a typed one always does.
6. Undoing a statement that set the balance brings back the one there would be without the file.

## Accounts

Saving opens with "Konta" (`/accounts`), the first entry of the pillar.

- A summary: the total of balances in zloty, income and spending of this month, and the accounts left out of the total.
- The list: account, income and spending of the month in zloty, balance, and a column in zloty when some account is in another currency. It sorts by each column and ends with "Razem", the same numbers as the summary; with a business account in the list it reads "Razem bez kont firmy".
- An account without a balance shows "Podaj saldo" and the summary names it. An account in another currency shows its own balance and the one in zloty at today's NBP rate. Accounts of a business carry their mark and stay out of the total, income and spending of the home.
- Who sees only the balance of an account sees no income or spending of it.

An account (`/accounts/:id`) has its own screen:

- The balance today, income and spending of the month, own transfers of the month, and where the known balance came from. While possible duplicates of the month are undecided, it says how many the sums of the month leave out.
- The chart of the balance at the end of every day since its first transaction.
- Its transactions, with the search, filters and "Wybierz" of Transactions. In the order of days the list has "Saldo po", the balance right after each transaction; filtered or on a later page it stays the same. "Razem" under the list counts possible duplicates, as the balance does, so it equals the change of the balance over the listed rows.
- "Zmień nazwę", "Zmień saldo" and "Usuń konto" (with undo) in its header, for those who may change it. On a phone the actions stand in columns of one width.
- Who sees only the balance sees the balance alone: no chart, sums or transactions, and the screen asks for no categories or hidden purchases.

The old address `/transactions/accounts` leads to `/accounts`, and the search finds accounts by name and bank.

### Asking for the balance

The bank app shows today's balance, and hardly anybody knows the one before the first transaction of a file. So the person gives the balance at the end of any day, and the start is counted.

- One form after an upload, behind "Podaj saldo" and behind "Zmień saldo" of an account. Only for those who may change the account.
- The day is today at first; it may be any from the day before the first transaction to today. Transactions of the chosen day count as done by its end. A day outside that range is named at the field with the allowed days and is not sent.
- When the account does not load, the form shows the usual failure with "Spróbuj ponownie".
- While typing, it shows the balance before the first transaction and today's: the typed one less the transactions up to the day, and with the later ones added (`startFrom` in `apps/web/src/app/features/accounts/model.ts`, over the sums of days the account screen gives).
- Amounts take a comma or a dot, spaces between thousands and a minus.
- Saved is the typed balance with its day, not the start. An older file uploaded later adds days before it: the start moves back and today's balance stays.
- Purchases hidden from the person stand in the sums of days as on the chart, as one sum on the first day of their month.

### The balance of a day

One known balance is enough for the whole history (`apps/api/src/bank/balance.ts`):

- The balance at the end of a day is the known balance with the transactions after it up to that day added, or with the transactions after that day up to the known one taken away.
- Transactions of one day follow their order in the list (by id), so "Saldo po" of the last one is the balance of the day.
- Without a known balance there is no balance of any day: no chart and no "Saldo po".
- Today's balance is the known one plus all later transactions. The chart and "Saldo po" start from it and go back over the rows the person sees. Purchases hidden from the person stand there as the one sum of their month on its first day, as in the list, so no day gives one of them away; today's balance is the same for everyone.

## Duplicates

Every operation gets a fingerprint of date, amount, description and sender, and a running number among identical ones in the file. The pair is unique on an account. A second upload adds nothing, and two real identical payments of one day both stay.

A removed operation is remembered, so uploading the file again does not bring it back.

When a reader starts describing an operation differently, it tells the description earlier versions saved (`formerly`). An upload then also looks for the fingerprint made from that, among saved and removed operations, so nothing comes back twice. A migration rewrites the saved ones; removed ones keep only their fingerprint, so this lookup stays.

Transactions the bank itself gave ([bank-sync.md](bank-sync.md)) are matched with those of files by the day and the amount.

## Possible duplicates

The same purchase may be in two statements with different descriptions. A transaction with the account, day and amount of an earlier one from another statement, or typed by hand, is marked as a possible duplicate, to be removed or kept as separate. Two identical operations of one file are not duplicates.

Until decided it enters no sum of income and spending: Transactions, Envelopes, Dashboard, Reports, 50/30/20 and the tools of MCP. Lists still show it, and screens say how many they left out. The balance, "Saldo po" and "Razem" of one account count all transactions. The rule is in one place: SQL `maybe_duplicate` and the views `counted_tx` and `counted_tx_parts`. The balance counts all transactions.

## Categories and rules

One screen, `/transactions/rules`, opened by its address. It is not in the menu, as it is set rarely; people who only look see it without adding and removing.

- Every home gets a few categories once, at the start. Each keeps a key of its own, so it may be renamed.
- The order: a choice by hand, a rule of the home, the last choice by hand for the same shop, the list of companies, the category written by the bank. The transaction says which of them it was.
- A rule is a word or a few from the description. The longest match wins; case and Polish letters do not matter.
- One choice by hand is enough for the next transactions of a shop. When choices differ, the last two must agree. Older transactions do not change. Shops are told apart by their telling words, transfers by the account or the exact name of who got the money. Splits and own transfers teach nothing, and neither does a purchase hidden from anybody who sees the account the new one goes to. The rule is in `apps/api/src/bank/habits.ts`.
- "Always so for similar ones" saves a rule and applies it at once to all transactions. A category chosen by hand without a rule stays.
- The panel of uncategorized ones proposes a category from similar transactions. Take one, all, or pick another; every choice can be undone.
- A category wears the colour and icon of its envelope on every list of bank transactions; without an envelope the icon known by its name, in grey.
- The list names a transaction by the shop or sender, else by its title. The whole description of the bank is in "Dane z banku" of its panel.

### The list of companies

`apps/api/src/bank/companies.json` holds popular Polish shops, services and offices, one list for all homes. It names only what a company sells (`groceries`, `fuel`); `KINDS` in `companies.ts` says which starting category that is. Nothing is sent anywhere, and nothing is learned from one home for another.

To add a company, put its name under its kind:

- `"Lidl"`: the name is what banks write;
- `"Biedronka|jmp|jeronimo martins"`: more spellings after `|`, in any case, with or without Polish letters;
- `"Play: p4|doladowanie play"`: a name that is also an everyday word is only shown, and the spellings after `: ` are looked for.

Whole words match, and the longest spelling wins, so "Google Play" is not the telephone company. Words under `none` only look like a company ("PKO BP" is not a petrol station). Payment operators (PayU, Przelewy24, BLIK) are left out: they do not say what was bought. Salary and benefits fit only money coming in. Tests refuse the same spelling twice and look for every one of them.

Two banks write a category of their own in a file (mBank, Pekao). It is kept with the transaction and used only when nothing else knows it, as banks are often wrong. `categories.ts` of the integration says what each name means; unknown names and ones that say nothing give no category.

A home may send a kind elsewhere (`company_kinds`, [envelopes.md](envelopes.md#shops)): to an own envelope, to the regular payments or nowhere. The list of companies itself is the same for everybody and changes only with the app.

Offices are told by the account, as their names say little and each person has a number of their own. Only the fixed part right after the two check digits is known: `10100071222` of tax accounts ([podatki.gov.pl](https://www.podatki.gov.pl/mikrorachunek-podatkowy-jak-sprawdzic-numer-i-wplacic-podatek)) and `60000002026` of accounts for contributions ([zus.pl](https://www.zus.pl/pl/eskladka)). The rest holds a PESEL or a NIP, so it is neither logged nor shown, and no whole number is ever added to the list. Only money going out counts; a refund does not.

After an update of the list, transactions without a category get one in the background, home after home; categories already there stay.

## Splits, tags and notes

- A transaction can be split into parts in different categories. Parts have its sign and add up to its amount to a grosz.
- Envelopes, reports and 50/30/20 count each part in its category (view `bank_tx_parts`).
- Up to 10 tags of 30 characters, and a note; search covers both.
- Uploading a statement again does not change splits, tags, notes or categories chosen by hand.

## Bulk actions

Selected transactions get a category or an account on the other side, or a tag, or are removed, all at once. The person must be allowed to change all of them; otherwise nothing changes.

## Own transfers

A transfer between own accounts is neither spending nor income. It is recognized when:

- the number of the other side is one of your accounts, or
- the same amount leaves one account and comes to another within 3 days.

Accounts of the home and of each business are matched apart, so a payout from a business is income of the home ([businesses.md](businesses.md)).

The field "Kategoria lub konto" of a transaction takes a category or an own account ("Konto spoza aplikacji" for one not in the app). An account makes it a transfer; a category ends it.

- Both sides point at each other when both are in the app. A side chosen by hand takes the row of the other account with the opposite amount at most 3 days away, the closest day first; a row that comes later in a statement pairs with it then. Both sides keep the choice, and neither is overwritten later. That row may have a category chosen by hand; the transfer takes its place.
- Only someone who may change the other account changes its rows. Anyone else's choice names the account on their own side only and never pairs, now or later; their category ends their side and leaves the other side a transfer without a pair.
- Undoing a transfer on one side, by picking a category, undoes it on the other.
- The list of all accounts shows a transfer once, by its outgoing side, without a sign: "Na konto: …". The incoming side shows only when the outgoing one is not listed, e.g. found by a search. A list of one account shows its own side, "Na konto: …" or "Z konta: …". Counts, pages and sums follow the same rows.
- Whoever does not see the account on the other side sees a plain expense or income, also in sums, the export and MCP, and never its name; they cannot pick it either. A transfer to an account outside the app works for everyone.
- Transfers marked by hand before the field existed have no account and show as "Konto spoza aplikacji".

## Accounts in another currency

Amounts are counted in PLN at the average NBP rate of the day of the transaction, in all sums.

- A day without an NBP table takes the last rate before it.
- Rates are fetched in the background since the first transaction. One rule for both: SQL `fx_rate` for the bank, `prices/fx.ts` for investments.
- The list shows the amount in the account currency, and in PLN in a column of its own.
- Without a rate the transaction is marked, stays in its own currency, and sums in PLN leave it out and say how many there are.
- The balance enters savings on the dashboard at the last rate, and the wealth in reports at the rate of the end of each month.
- The amount filter and sorting use the account currency.
