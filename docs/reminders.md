# Reminders and help

Reminders are personal and stay in the app: no mail and no push, which a home server does not have.

## Where they show

- On the dashboard, in the list of things to do. Envelopes over their amount are one row there. News of the crest and the closest rule stand there too, but are no reminders and never count beside the menu ([badges.md](badges.md#in-things-to-do)).
- As a number beside the part of the menu the reminder leads to; your own beside the dashboard. On a phone, by the pillar in the bottom bar and on the bell beside its screen in the list of the pillar. The number counts every reminder not done yet: opening a screen leaves it, ending one lowers it.
- The number opens the window "Przypomnienia" with the reminders of that place, as the same rows as on the dashboard (`features/dashboard/todo-row.ts`), with the same icons, each with its one button, and "Cofnij". Ended in the window, on the dashboard or on another device, a reminder leaves all of them, at the latest when the app asks again (on every change of screen, at most every 30 seconds, and when the window opens). With the last one done the number goes and the window says "Wszystko zrobione".
- Each row has one button ([dashboard.md](dashboard.md#things-to-do-todo-cardts)). "Zapłacone" ends a payment or an installment and "Zrobione" your own reminder; neither adds a transaction, which comes with the statement. "Cofnij" brings it back until the next action or leaving the screen. Everyone may end their own, also those who only look.
- There is no putting off. What was put off before shows again on its day.
- The browser counts the day (`?day=` in the API).

## Kinds

| Kind | From | To | Pillar | Icon |
|---|---|---|---|---|
| Own | the chosen day | closing | none, always | `bell` |
| IKE and IKZE limits | 14 days before 31 December, when the person has their own IKE or IKZE | 31 December | investing | `limits` |
| Yearly return (PIT) | 14 days before the date for the previous year (`tax/rules.ts`, 30 April by default) | the date | investing | `taxes` |
| Regular payments | 3 days before the date from Payments; without a budget only with "Płatności" on | the date | saving | `payments` |
| Envelope over its amount | when more is spent than it has (envelopes method) | end of the month or money moved to it | saving | `envelope` |
| Loan installments | 3 days before | the date | debts | `loans` |
| End of a fixed rate | 60 days before the end of the period | the end | debts | `loans` |
| End of a deposit | 7 days before its last day | the person ends the deposit | saving | `deposit` |
| Price alert | the day of the first daily close at or past the price | "Więcej" on the dashboard opens it | investing | `shares` |
| Connection with a bank | 7 days before the consent ends, or 3 days after the first failed fetch in a row; at once when the bank ends the consent early | renewing it, or a good fetch | saving | `bank` |
| Old statements | the day the newest statement is over 30 days old; not for accounts that fetch from a bank by themselves | 30 days later, or a new statement; that one shows again once old | saving | `file` |

- Each kind is turned off on the settings screen of its pillar, card "Przypominaj, gdy": Saving (`/savings`), Investing (`/investments/settings`: price alerts, and with the Taxes add-on on also IKE and IKZE and PIT) and Debts (`/loans/settings`: installments, fixed rate). Your own are on "Ustawienia aplikacji". Everyone sets their own, also those who only look. A pillar that is off gives no reminders.
- Payments and statements take only accounts the person sees in full.
- On Taxes, "Remind me" saves your own reminder 3 days before a date (today at the earliest); "Undo" removes it.

## Price alerts

On the screen of a share a person sets a price "at least" or "at most", in the currency of its quotes (`investments/alerts.service.ts`).

- Only daily closes count, from the day after the alert was made. Prices already past the limit are refused.
- An alert fires once, on the first such close, also when that close is fetched late. The day and the close are kept then, so later corrections of quotes change nothing, and closing the reminder ends it for good.
- After a split the price follows the closes: 100 becomes 10 after 1 into 10.
- They belong to one person: nobody else at home sees them, and each role has its own. An alert of a share that the person no longer sees does not show, and it waits. At most 100 a person.
- A share without a close for more than 10 days says that the alert waits for prices. Treasury bonds have no quotes, so no alerts.
- They are in the data download and go with a person who moves to another home.

## Help

- In help (`/help`, linked from "Ustawienia aplikacji"): questions and answers with a search that also works without Polish letters. The searched word is in the address (`?question=`).
- Questions are listed in `apps/web/src/app/features/settings/help.ts` and their texts are in `pl.json`; a change in how the app works changes them too.
- One answer says where to connect an AI agent: Twoje konto, "Agent AI (MCP)".

## API

- `GET /api/reminders?day=YYYY-MM-DD`: `due` (today's), `own`, `off` (kinds turned off).
- `POST /api/reminders` (`title`, `day`, optionally `source`, such as `term:2026-12-31`, one per person), `DELETE /api/reminders/:id`.
- Each of `due` has `title`, `note`, `date` (the day it is about, or null) and `amount` for its row on the dashboard; `text` is the whole sentence.
- `POST /api/reminders/close` (`key`) ends one, `POST /api/reminders/reopen` (`key`) brings it back, `PUT /api/reminders/kinds` (`off`). An own reminder ended is kept as done and leaves every list.
- The key of a reminder from data says what it is about: `ike:2026`, `pit:2026`, `bill:3:2026-12-24`, `loan:2:2026-12-25`, `statement:5:2026-10-02`, `bank:3:2026-12-28`, `price:7`; your own are `own:<id>`. A mark of the closest rule of the crest made before, under `rule:<rule>`, still hides its row.
