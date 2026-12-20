# Dashboard

The first screen after signing in (`/dashboard`). It answers three questions: how much can still be spent, how investments are doing and how much of the loans is left. Everything comes with one request, `GET /api/dashboard?day=YYYY-MM-DD` (the day from the browser), counted by the same services as the screens the cards lead to.

## Pillars, add-ons and layout

- Pillars: saving (with payments), investing, debts (loans, businesses). Add-ons: reports, taxes, businesses, Ask Bilans. Everyone picks their own, at the start and in Settings. Dashboard, Import, Household, Settings and Feedback are always there.
- The menu has a part for each pillar (`NAV` in `shell/nav.ts`) without settings of its own: reminders are switched on the screen they are about, saving methods at `/savings`, brokerage accounts at `/investments/accounts`, add-ons in the main Settings. It has two levels: a pillar and its screens. Views of a screen (`views`, at most four) are switched in its header, and the menu says nothing about them. An add-on with the field `pillar` disappears with the pillar. An entry with the field `method` shows only while the household uses that saving method: Envelopes or 50/30/20, and Jars when they are on. A pillar gives its screens a colour (`data-pillar`).
- One description in `core/features.ts` (name, sentence, icon) serves the start, Settings, the menu (`feature` in `nav.ts`) and the dashboard (`CARDS` in `dashboard/model.ts`).
- Turning one off removes nothing. A screen of a pillar that is off opens at its address and offers to turn it on.
- When a pillar or add-on that is off gets new data, every screen offers "Turn on" or "Not now", which waits for the next data.
- Without a choice a new account has three pillars, and an add-on turns itself on with its first data.
- One pillar always stays on.
- "Customize" (`/dashboard?customize=1`): show or hide a card, move it up or down (keyboard, touch, every move read by a screen reader), restore the default. The layout is saved with the account.
- A card the saved layout does not know goes to the end with its default visibility.
- API: `GET /api/layout`, `PATCH /api/layout/features`, `POST /api/layout/features/:id/later`, `PUT` and `DELETE /api/layout/dashboard`.

## To spend

- The amount is "left" from Envelopes for this month: the plan of all envelopes minus what they spent.
- The Buffer is outside it and has its own line; with overspending there is a top-up from it with "undo".
- Per day: what is left divided by the days to the end of the month with today, down to a grosz.
- Pace: the spent part of the plan against the part of the month that has passed.
  - "On pace": spending is at most 5 percentage points ahead of time.
  - "Too fast": further ahead.
  - "Over plan": more spent than planned.
- Without envelopes or a plan the card leads to Envelopes.

## Investments

- Value today and the result since the start, as on Investments, and a small chart of the last 12 months.

## Loans

- Left to pay: the sum of balances. For each loan the nearest installment split into principal and interest.

## Savings and investments

- Balances of accounts in PLN plus today's value of investments without PPK. Loans are not subtracted.
- An account in another currency counts at the last NBP rate. Accounts without a balance or a rate are left out, and the card says how many.

## To do

Only from data; every item opens a screen with the same number:

| Item | When | Where |
|---|---|---|
| Expenses without a category | there are any, in all months | Transactions, without a category |
| Expenses outside envelopes | there are envelopes and this month has some | Transactions, without an envelope |
| No current prices | a share without quotes or with old ones | Investments |

Transfers between own accounts are not expenses. The first and the last item count only what the person can fix: accounts an administrator sees in full. The other roles do not see them. An item with zero disappears.

Today's reminders stand above them, with "put off" and "close" ([reminders.md](reminders.md)).
