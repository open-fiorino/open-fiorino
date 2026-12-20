# Reminders and help

Reminders are personal and stay in the app: no mail and no push, which a home server does not have.

## Where they show

- On the dashboard, in the card of things to do (on a new, empty dashboard in a card of their own).
- As a number beside the part of the menu the reminder leads to; your own beside the dashboard. On a phone, the number of all beside the dashboard in the bottom bar.
- "Put off to tomorrow" hides a reminder until the next day, "Close" for good. A closed reminder of your own leaves the list.
- The browser counts the day (`?day=` in the API).

## Kinds

| Kind | From | To | Pillar |
|---|---|---|---|
| Own | the chosen day | closing | none, always |
| IKE and IKZE limits | 14 days before 31 December, when the person has their own IKE or IKZE | 31 December | investing |
| Yearly return (PIT) | 14 days before the date for the previous year (`tax/rules.ts`, 30 April by default) | the date | investing |
| Regular payments | 3 days before the date from Payments | the date | saving |
| Envelope over plan | when its spending exceeds the plan (envelopes method) | end of the month or a top-up | saving |
| Loan installments | 3 days before | the date | debts |
| End of a fixed rate | 60 days before the end of the period | the end | debts |
| Old statements | the day the newest statement is over 30 days old | closing or a new statement | saving |

- Each kind is turned off on the screen it is about, behind the "Ustawienia" button in its heading. Everyone sets their own, also those who only look. A pillar that is off gives no reminders.
- Payments and statements take only accounts the person sees in full.
- On Taxes, "Remind me" saves your own reminder 3 days before a date (today at the earliest); "Undo" removes it.

## Help

- In Settings: questions and answers with a search that also works without Polish letters. The searched word is in the address (`?question=`).
- Questions are listed in `apps/web/src/app/features/settings/help.ts` and their texts are in `pl.json`; a change in how the app works changes them too.
- Without an answer it leads to Ask Bilans or Feedback, when they are on.

## API

- `GET /api/reminders?day=YYYY-MM-DD`: `due` (today's), `own`, `off` (kinds turned off).
- `POST /api/reminders` (`title`, `day`, optionally `source`, such as `term:2026-12-31`, one per person), `DELETE /api/reminders/:id`.
- `POST /api/reminders/snooze` (`key`, `day`), `POST /api/reminders/close` (`key`), `PUT /api/reminders/kinds` (`off`).
- The key of a reminder from data says what it is about: `ike:2026`, `pit:2026`, `bill:3:2026-12-24`, `loan:2:2026-12-25`, `statement:5:2026-10-02`; your own are `own:<id>`.

In the menu a bell with a number stands by the section the reminders belong to. Its hint holds their words; a click leads to the screen of a single reminder or lists several, and the number goes away (`POST /api/reminders/seen`). The dashboard keeps them until they are put off or closed.
