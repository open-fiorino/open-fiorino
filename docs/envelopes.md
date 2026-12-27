# Envelopes

Income of a month is divided among payments, spending and jars. Money stays on the accounts; an envelope is an amount and a counter. Code: `apps/api/src/envelopes/`.

## An envelope

- An envelope is one category with an amount a month, a colour and an icon. It takes the name of its category, and both change together.
- "For whom": the whole home or one person. A child sees only envelopes and jars made for them, without the money of the home.
- "When something is left": it goes back to the money to distribute, or stays in the envelope for the next month.
- An amount goes on until the next one is set. It can also be set for one month only.
- Removing an envelope removes its amounts of all months. Its transactions stay, without an envelope.

## Money to distribute

- Income − envelopes − payments − jars, and what passed from the month before. How it is counted, with an example: [calculations.md](calculations.md#money-to-distribute).
- Until the month's income comes, the usual one counts, and the screen says so.
- Below zero it is red and says how much too much was given.

## Spent and without an envelope

- An expense is a negative transaction that is not a transfer between own accounts. Transactions count the same way.
- It counts to the envelope of its category; a split transaction by its parts. The rest is "without an envelope".
- Payments, envelopes and spending without an envelope add up to the spending of the month from Transactions.
- An envelope over its amount is red and says "too much". "Add …" covers it from the money to distribute, a jar or another envelope.

## Moving money

- Drag a tile onto another with a mouse, or use "Move money": it does the same with a finger, a keyboard and a screen reader.
- A place gives at most what it has. Saving locks the money of the home, so two moves at once wait for each other.
- "Undo" takes the last move back, unless one of its sides has changed since.

## Payments and jars

- "Payments" is one tile with the regular payments of the month ([bills.md](bills.md)). Its amount counts itself.
- A jar keeps its money from month to month ([saving-methods.md](saving-methods.md#jars-savingsjars)).

## Shops

- Companies known to the app go to the ready envelopes by themselves ([bank-statements.md](bank-statements.md)).
- "What goes here" has the kinds of shops first: "Clothes" in an own envelope brings every shop of clothes the list knows. A kind goes to one place, so adding it here takes it from another envelope, and the app says from which. One taken out leads nowhere until it is added again.
- A new or renamed envelope proposes kinds that fit its name; nothing is added without a click.
- A moved kind changes new purchases. The app then says how many earlier ones are elsewhere and moves them after a yes, except those chosen by hand or by a word; it can be undone.
- The choice belongs to the envelope: a new name keeps it, joined envelopes join their kinds, and with a removed one kinds go where they went at first.
- Below stand the words of the home and the shops learned from choices by hand. Both win over a kind. A word used elsewhere moves here, and the app says from where.
- "Without an envelope" asks about one shop at a time. The choice makes a rule and takes its earlier purchases too.
- Moving one purchase is an exception: it makes no rule and teaches nothing.
- Words of categories without an envelope, such as income, are in the settings of Saving ("Słowa spoza kopert"), with the envelopes, their amounts, rests and shops.

## The first start

- The ready envelopes with the average of at most 3 full months, up to full 10 zł. Any can be skipped.
- Without a statement the amounts are empty, and shops stand as examples.

## Homes from before December 2026

- An envelope could have several categories. The screen proposes once to join them; past months change, sums do not. It can be undone right away or declined for good.
- The Buffer became the jar "Na niespodzianki" with what it had.
- Money passes from month to month from the month of the update; earlier months have only amounts and spending.
