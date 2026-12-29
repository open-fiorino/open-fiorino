# Dashboard

The first screen after signing in (`/dashboard`). It opens with one number: how much can still be spent this month. Below stand the investments, things to do, payments ahead and what changed this month. Everything comes with one request, `GET /api/dashboard?day=YYYY-MM-DD` (the day from the browser), counted by the same services as the screens the cards lead to.

## Pillars, add-ons and layout

- Pillars: saving (with payments), investing, debts (loans, businesses). Add-ons: reports, taxes, businesses. A saved layout with an add-on that no longer exists loads without it. Everyone picks their own, at the start and in Settings. Dashboard, Import, Household and Settings are always there. The last line of every screen has the version and the site of the project, from `version` and `homepage` in the root `package.json`; without `homepage` there is no link.
- The menu has a part for each pillar (`NAV` in `shell/nav.ts`) without settings of its own: reminders are switched on the screen they are about, Saving has its settings screen `/savings` as its last entry, brokerage accounts at `/investments/accounts`, add-ons in the main Settings. It has two levels: a pillar and its screens. Views of a screen (`views`, at most four) are switched in its header, and the menu says nothing about them. An add-on with the field `pillar` disappears with the pillar. An entry with the field `method` shows only while the household uses that saving method: Envelopes or 50/30/20, Budget and Transactions with any budget, Payments with a budget or with their add-on, and Jars when they are on. An entry's `holds` makes it the current one on screens whose own entry is hidden: "Konta" on all transactions without a budget. A pillar gives its screens a colour (`data-pillar`).
- One description in `core/features.ts` (name, sentence, icon) serves the start, Settings, the menu (`feature` in `nav.ts`) and the dashboard (`CARDS` in `dashboard/model.ts`).
- Turning one off removes nothing. A screen of a pillar that is off opens at its address and offers to turn it on.
- When a pillar or add-on that is off gets new data, every screen offers "Turn on" or "Not now", which waits for the next data.
- Without a choice a new account has three pillars, and an add-on turns itself on with its first data.
- One pillar always stays on.
- "Customize" (`/dashboard?customize=1`): show or hide a card, move it up or down (keyboard, touch, every move read by a screen reader), restore the default. The layout is saved with the account.
- A card the saved layout does not know goes right after the card named in its `after` (Investments after "To spend"), else to the end, with its default visibility.
- Investments, loans, savings and accounts were four cards once. In an older layout "What has changed" takes the first of their places and is hidden only when all four were.
- "Latest transactions" is hidden until a person shows it. A hidden card of things to do also hides reminders (their number stays in the menu) and news of the crest, which then show only on "Mój herb".
- API: `GET /api/layout`, `PATCH /api/layout/features`, `POST /api/layout/features/:id/later`, `PUT` and `DELETE /api/layout/dashboard`.

Amounts are in whole złoty. What is left is rounded down, the rest to the nearest; the grosze are on the screens behind. The formulas are in [calculations.md](calculations.md#dashboard).

## To spend (`spend-card.ts`)

- The large number is what is left in the envelopes, the same as on Envelopes. Payments, installments and jars are not in it. It is the only number of its size on the screen.
- One sentence under it: how much a day is left, what to slow down to, or that money to distribute can help.
- The chart adds up everyday spending day by day against an even pace. Pointing at a day, with a finger or the arrow keys too, says the day and both amounts.
- States: "On pace", "Too fast" (spending over 5 percentage points ahead of time), "Over the plan" (more spent than given).
- Up to eight envelopes in their colours; with more, the seven closest to their end and "All". Each opens on Envelopes.
- Without envelopes: what was spent this month beside the same day of the month before.
- With 50/30/20 the card has its three bars instead (`split-card.ts`), as that method has no envelopes.

## On the accounts (`accounts-card.ts`)

- Without a budget the main card is the accounts: the sum of all, as on "Konta", its change this month, and up to five accounts with their balance, each opening its screen; with more, "Wszystkie".
- "What has changed" then leaves the accounts out, so the sum shows once; "Ahead" with "Płatności" off holds only loan installments (below).
- Things to do say nothing of envelopes, money to distribute, missing categories or lower spending.

## Investments (`portfolio-card.ts`)

- The value today, smaller than the number of "To spend", and a line of its last 12 months.
- Three changes, each named and signed: the last session with its day and percent, this month in złoty, the whole result in złoty and percent. They are those of Investments ([calculations.md](calculations.md#dashboard)).
- A change that is not known is absent, never zero: shares priced only by their purchase have no result yet. While prices load the card says so.
- Someone who sees an account only by its value gets the value alone.
- The whole card opens Investments. Absent with investing off or without brokerage accounts.
- Place: on a phone right under "To spend". On a computer across both columns, below "To spend" and below the column of things to do and payments, which stays beside it: side cards that come after "To spend" in the layout move up right behind it (`wide` in `model.ts`).
- The card `investments` of old layouts still means "What has changed" (see above); this card is `portfolio`.

## Things to do (`todo-card.ts`)

One list, three shown and the rest behind "More". In this order:

| Item | When | Where |
|---|---|---|
| Set what you want to spend | no envelopes, but some spending | Envelopes |
| Envelopes over their amount, in one row | there are any and the reminder is on | the envelope, or Envelopes |
| Reminders of the day, by date ([reminders.md](reminders.md)) | | their screens |
| Steps of saving | pay yourself first, 52 weeks | ticked here |
| Money to distribute, or too much given | from 1 zł | amounts of the month |
| Expenses without a category | without envelopes, in all months | Transactions |
| Expenses outside envelopes | with envelopes, this month | the shops to assign |
| A balance to set | no account has one | Accounts |
| No current prices | a share without quotes or with old ones | Investments |

- Each row has an icon, one or two lines (a long name ends with an ellipsis) and one button; a tap anywhere on a row does what its button does. No dots.
- Icon: one family for every row and the strip below (`app-todo-mark` in `todo-row.ts`): the hand-drawn line icon of the screen the thing is about, 28 px in a column 32 px wide, in the accent of its pillar, neutral outside them; no tile, frame or fill, so all texts start at one line. `envelope` for envelopes, `payments` for payments, `loans` for installments and the end of a fixed rate, `limits` for IKE and IKZE, `taxes` for PIT, `file` for a statement, `shares` for a price alert, `bell` for own reminders, `deposit` for the end of a deposit, `bank` for a connection with a bank; the rest have the icon of their screen.
- Second line: a payment or an installment has its amount and the days left ("186,40 zł, za 3 dni"), another thing with a day the day and the days left ("31 gru, za 2 dni"). Envelopes over their amount are one row with the names of all and "Za dużo o …", the only red.
- Buttons: "Zapłacone" for payments and installments, "Zrobione" for own reminders, "Odłożone" for steps of saving, "Wgraj" for a statement, "Więcej" for envelopes, IKE and IKZE, PIT, the end of a fixed rate and price alerts, which leads to the screen of the thing; the rest keep theirs.
- "Zapłacone", "Zrobione" and "Odłożone" draw a tick in place of the icon, of its size, fold the row and put "Cofnij" under the list until the next action or leaving the screen. The focus goes to "Cofnij", after undoing to the row; a screen reader hears both. With less motion nothing moves.
- With nothing to do: the drawing "goalReached", drawn line by line once, "Wszystko zrobione" and the next payment ahead whose reminder is still to come, with the icon of payments or installments, its amount and its day in words ("890 zł, 2 stycznia"); without one only the drawing and the words.
- Transfers between own accounts are not expenses. The items from "Money to distribute" down show only to those who may change the data, and count only accounts they see in full.

### One good thing at the bottom

A strip under the list, "Jeszcze n" and "Cofnij", across the whole card on `--sunk`: an icon of the same family as the rows, a short title and one line. It is not a thing to do, so it keeps an "x" beside its link and never counts beside the menu. One at a time, in this order:

| Kind | Icon and words | A tap opens | Ends when |
|---|---|---|---|
| News of the crest | `badge` in the pillar of the rule or moment, neutral for several or a moment without one; several are one with their number | "Mój herb" at it | opened or closed (`POST /api/badges/seen`) |
| Lower spending | `chart` in saving, "W listopadzie 412 zł mniej" | Transactions: expenses of that month | opened or closed, for that month |
| The closest rule never met | `target` in the pillar of its screen, "Blisko zasady: …", what is missing | the screen of the rule | closed; another rule that becomes the closest shows |

- "x" closes the one shown and the next one takes its place; the focus stays on "x".
- Lower spending comes from `GET /api/dashboard/lower?day=…` ([calculations.md](calculations.md#dashboard)) and is closed under the key `spending:YYYY-MM`, the closest rule under `rule:<rule>`, both as reminders are (`POST /api/reminders/close`).
- It shows also when everything is done, and is absent when there is nothing good to say. Hiding the crest leaves only spending; without the pillar of saving there is no spending.

## Ahead (`ahead-card.ts`)

The next three confirmed payments and installments of the coming 30 days, and what they take before the next known income, or to the end of the month. Without payments there is no card.

- Without a budget and with "Płatności" off it holds loan installments alone, while Debts are on: each leads to its loan, nothing to Payments, and the sum is what the installments take to the end of the month. Without installments, or with Debts off, there is no card.

## What has changed (`changes-card.ts`)

- A row each for accounts, deposits and loans: the amount today, a line of 12 months and the change of this month with its sign. Less debt is good news, so it is green. Investments have their own card, so no amount stands twice. Without accounts and loans there is no card.
- Accounts: balances in PLN at the last NBP rate, without accounts of a business and those without a balance or a rate; how much of it is in jars. Loans are not subtracted.
- Deposits: today's value with interest after tax, the same sum as on "Konta"; the line starts at the first month with a deposit ([deposits.md](deposits.md)). Only while Saving is on.
- Loans: the sum of what is left.
- A change or a line that is not known is absent, never zero. An account or a loan seen only by its balance has neither.
- A pillar that is off has no row.
- The rows become columns only where the card is at least 760 px wide; there the name stands above its line and amount. A name never breaks inside a word.

## The crest

News of the crest and the closest rule never met stand in the strip at the bottom of "Do zrobienia" (above), never in its list, never in a card of their own and never counted beside the menu ([badges.md](badges.md#in-things-to-do)).
