# Reminders and help

Reminders are personal and stay in the app: no mail and no push, which a home server does not have.

## Where they show

- On the dashboard, in the list of things to do. Envelopes over their amount are one row there. News of the crest and the closest rule stand there too, but are no reminders and never count beside the menu ([badges.md](badges.md#in-things-to-do)).
- As a number beside the part of the menu the reminder leads to; your own beside the dashboard. On a phone, the number of all beside the dashboard in the bottom bar.
- Behind the dots of a row: "Put off to tomorrow" hides a reminder until the next day, "Close" for good. A closed reminder of your own leaves the list.
- The browser counts the day (`?day=` in the API).

## Kinds

| Kind | From | To | Pillar |
|---|---|---|---|
| Own | the chosen day | closing | none, always |
| IKE and IKZE limits | 14 days before 31 December, when the person has their own IKE or IKZE | 31 December | investing |
| Yearly return (PIT) | 14 days before the date for the previous year (`tax/rules.ts`, 30 April by default) | the date | investing |
| Regular payments | 3 days before the date from Payments | the date | saving |
| Envelope over its amount | when more is spent than it has (envelopes method) | end of the month or money moved to it | saving |
| Loan installments | 3 days before | the date | debts |
| End of a fixed rate | 60 days before the end of the period | the end | debts |
| Price alert | the day of the first daily close at or past the price | closing | investing |
| Old statements | the day the newest statement is over 30 days old | closing or a new statement | saving |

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
- Without an answer it leads to Ask OpenFiorino, when it is on.

## API

- `GET /api/reminders?day=YYYY-MM-DD`: `due` (today's), `own`, `off` (kinds turned off).
- `POST /api/reminders` (`title`, `day`, optionally `source`, such as `term:2026-12-31`, one per person), `DELETE /api/reminders/:id`.
- `POST /api/reminders/snooze` (`key`, `day`), `POST /api/reminders/close` (`key`), `PUT /api/reminders/kinds` (`off`).
- The key of a reminder from data says what it is about: `ike:2026`, `pit:2026`, `bill:3:2026-12-24`, `loan:2:2026-12-25`, `statement:5:2026-10-02`, `price:7`; your own are `own:<id>`. The row of the closest rule of the crest is put off and closed with the same routes under `rule:<rule>`.

In the menu a bell with a number stands by the section the reminders belong to. Its hint holds their words; a click leads to the screen of a single reminder or lists several, and the number goes away (`POST /api/reminders/seen`). The dashboard keeps them until they are put off or closed.
