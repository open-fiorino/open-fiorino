# Saving methods

The settings of Saving, `/savings`, are the last entry of the pillar in the menu ("Ustawienia"). The menu shows the method in use, and Jars when they are on; the others open by their address and offer to switch on. A home has one budget method and any add-ons.

## The settings screen

Everything Saving lets set is on this one screen; its other screens have no settings button. A row shows what is set and opens a window to change it.

- "Sposób budżetu": envelopes, 50/30/20 or "Bez budżetu". Picking another one opens its window: what it gives, whom it suits, a preview on this month and the confirmation. The window of "Bez budżetu" says what disappears and that nothing is deleted, and has a box for each add-on that stays and one for "Płatności", unticked. "Pomóż mi wybrać" asks the three questions and opens the window of the answer.
- "Dodatki": a box for each add-on. Ticking one opens its window first; it is on only after "Włącz dodatek". Unticking switches it off at once. Pay yourself first and the 52 weeks show their settings and "Zmień" while on.
- The last change of a method can be undone from the message at the top.
- With envelopes, "Koperty i sklepy": the amount set for this month, what happens to the rest, and how many shops go there by themselves (own words and shops learned from choices by hand). A row opens the window of the envelope without moving money; "Nowa koperta" and "Słowa spoza kopert" open here too.
- With 50/30/20, "Kategorie": each one counts as needs or wants. The screen of 50/30/20 shows the choice and links here.
- "Przypominaj, gdy": an envelope overspent, a payment coming, an old statement. Each person sets their own. Without a budget there is no envelope, and a payment only with "Płatności" on.
- A person who may not change the household's data sees the values without controls and still sets own reminders.
- `?method=jars` opens the window of a method, so the addresses from before (`/settings/savings`, `/savings?method=…`) still lead here.
- `GET /api/envelopes/shops`: how many shops go to each envelope the person sees, `{ "<id>": 3 }`.

## Budget method and add-ons

- Budget: envelopes, 50/30/20 or none, one at a time.
- A new home starts with none. At the start, choosing Saving shows "Planuj też budżet w kopertach", unticked; ticked, the home begins with envelopes. Only the one person of a home that has no budget sees the box; a person who joins changes nothing.
- Homes from before this choice existed keep envelopes, also those that never opened the settings (migration `new_homes_without_budget`). Moving to another home changes the way of neither.
- Add-ons go with any budget: jars, "pay yourself first", 52 weeks.
- Changing the method removes nothing. Envelopes and their amounts stay in the database and look the same after a return.

## Without a budget

For a home that only wants to see its accounts. Envelopes, categories, shops and rules stay, and new transactions still get their categories, so a return to a budget finds them complete, also for the time without it.

- The menu of Saving holds "Konta" and "Ustawienia", plus add-ons that are on. Budget, Envelopes, 50/30/20 and Transactions leave the menu and the search; found envelopes are not listed, found transactions are.
- The list of all transactions opens from "Konta", which stays the current entry of the menu there.
- "Płatności" is an add-on, off until ticked; with a budget it is always there. Jars, pay yourself first and 52 weeks stay as they are set.
- Addresses of the hidden screens still open and offer to switch envelopes (or payments) on; a person who may not change the household's data sees no button.
- No screen shows a category, an envelope or a question about one: transactions, an account, an import, payments and reports (no categories tab and no 50/30/20; the flow of money ends in one "Wydatki").
- Things to do and reminders hold nothing of envelopes, money to distribute, missing categories or lower spending; of payments only with "Płatności" on.
- The preview of what a child sees lists no envelopes.
- Badges once earned stay, and the tools of an agent (MCP) do not change.
- Before turning one on, every method has a preview on the home's data of the current month.
- Three questions suggest a method: the most points win, and in a draw the one higher on the list.

## 50/30/20 (`/savings/50-30-20`)

- A category is a need or a want. Without a choice it is guessed from the name (food, housing, bills, health and transport are needs); the rest are wants.
- An expense without a category counts as a want.
- Saved = income − needs − wants, so the three parts always add up to income. It can be negative.
- The plan is a percent of the month's income, in grosze; saved gets the rest. Your own split: needs + wants at most 100%.
- Income and spending count as in Transactions: without transfers between own accounts.
- The last six months show the saved part of income; the current one is marked as incomplete.

## Jars (`/savings/jars`)

- A monthly amount and, when wanted, a goal, a due month and a starting amount. Money stays on the accounts; a jar counts its monthly amounts, deposits, withdrawals and money moved in Envelopes.
- "For whom": the whole home or one person. A child sees only jars made for them.
- The monthly amount counts by itself every month and can differ from month to month.
- The end at this pace: from the current month on, by the monthly amount.
- Late: by how many months the goal falls after its date. Then "how much to add": what is missing ÷ months left, up to 10 zł.
- A withdrawal cannot go below zero.
- Jars lower the money to distribute, not "to spend": they are saved money, not spending.
- A jar with a goal can be shared as a picture: the share of the goal, what it had at the start and at the end of every month since, and the end at this pace as a dotted line. Amounts only when switched on; the name can be changed for the picture.

## Pay yourself first and 52 weeks

- Pay yourself first: a percent of the month's income from payday on. The dashboard reminds until it is ticked.
- 52 weeks: 10 zł in the first week, 20 zł in the second … 520 zł in the last (13,780 zł together), or the other way round. The dashboard reminds about the current week.

## Dashboard and reports

- The dashboard shows the chosen budget, how much of the accounts is in jars, and steps of saving among things to do.
- Reports show the method of the year.
