# Term deposits

A term deposit at a bank stands on "Konta" as a group of its own, under the bank accounts. It counts in savings and net wealth from its first day, with interest after tax day by day. Code: `apps/api/src/deposits/engine.ts`, screens `/accounts/deposits/…`.

## What a deposit has

- A bank, whose it is (a person of the household or shared), a currency, the amount, the yearly rate before tax, the first day, the length in months or the last day, and when the bank adds interest: at the end, every month, every quarter or every year.
- The last day of a deposit of _n_ months is the day before the same date _n_ months later: from 10 January for 3 months, the last day is 9 April.
- Before saving, the form shows the last day, the interest, the tax and the amount paid out at the end, counted by the server (`GET /api/deposits/outlook`).
- Who sees it works as with an account: levels `full`, `balance` (the bank and today's value only) and `hidden`, set on the Household screen; a new own deposit gets the owner's default level. A renewed deposit is seen as the one it came from.

## How it is counted

- **Interest** for a stretch = the base × the yearly rate × days ÷ 365, days counted both ends. A year has 365 days also in a leap year, as Polish banks count; a deposit over 29 February has one day more.
- **Capitalization**: stretches begin on the first day and on the same date every 1, 3 or 12 months (`addMonths`, the 31st becomes the last day of a shorter month); the last one ends on the last day. The interest after tax of a stretch is added to the base of the next.
- **Tax**: 19% flat tax on interest of savings, taken by the bank at each capitalization (art. 30a ust. 1 pkt 3 of the [act on personal income tax](https://api.sejm.gov.pl/eli/acts/DU/2026/592/text.pdf)). The base and the tax are rounded **up to a full grosz** (art. 63 § 1a of the [Tax Ordinance](https://api.sejm.gov.pl/eli/acts/DU/2026/622/text.pdf)). The rate and the sources are in `deposits/rules.ts`.
- **The value on a day** (`valueOn`): the amount with the interest after tax of the stretches already ended, and of the stretch going on as if it ended that day. On the last day it equals the amount paid out, to a grosz.
- **After the last day** interest stops: the value stays at the amount paid out until the person says what happened. The list marks such a deposit, and a reminder asks.
- **Another currency**: the value in zloty at the NBP rate of that day (SQL `fx_rate`); the server fetches the rates since the first day. A deposit without a rate that day is left out of the sum, and the list says so.

## Where it counts

- "Konta": the group of deposits with today's value, the rate, the last day and the interest so far, and their sum.
- Savings and net wealth in Reports: the value at the end of every month is a part of savings ("Gotówka i konta", column "W tym lokaty"), from the first day to the day before the money came back. Only deposits seen in full count there, as accounts do.
- The dashboard: the row "Na lokatach" under the accounts, with the line of the last twelve months and the change of this month.
- The list, the dashboard and Reports take the same sum (`DepositsService.worth`), so they show the same value on the same day.
- Not in "to spend", the money to distribute or spending: a deposit is no bank account, and the transfers pointed at it are own transfers.
- Export, search (by bank) and MCP (`list_deposits`), with the same levels.

## Transfers

- The form proposes the transfer that opened the deposit: an outgoing row of the same amount and currency, on an account the person may change, at most 5 days from the first day, not paired with another account and not pointed at by another deposit. The closest one is picked; "Bez przelewu" saves without one.
- A transfer pointed at is an own transfer to an account outside the app (`chooseTransfer`): it leaves spending, and the money that left the account is now on the deposit, so wealth does not jump. Pointing at another one, or removing the deposit, makes the old one a plain row again, decided by hand.
- The end window proposes the incoming transfer of the amount received the same way.
- Someone who does not see the deposit still sees the row as an own transfer to an account outside the app; nothing about the deposit shows.

## The end

The end never closes a deposit by itself: banks renew on different terms. The person picks:

- **Paid out**: the day the money came (by default the day after the last one) and the amount (by default the amount at the end). The deposit counts up to the day before.
- **Renewed**: the first day of the new deposit (by default the day after the last one), its amount (by default the amount at the end), rate, length and capitalization. The old one ends that day and a new one begins, linked both ways.
- **Broken early**: the day, at most the last one, and what came back; by default the amount with the interest of the stretches already paid out, as banks usually give back. Until that day the deposit counts with its interest so far; from then on what came back is on the account.
- "Cofnij zakończenie" opens it again; a deposit made by a renewal goes away with it, unless it has ended itself.

## Reminder

Seven days before the last day a reminder asks what happens next, and leads to the deposit. It stays until the person ends the deposit, or closes the reminder. It is switched on the settings of Saving.

## Limits

- Savings accounts with a changing rate, cryptocurrencies and offers of banks are not here.
- Banks round interest in their own ways and some count a year of 360 days; a few grosze may differ. What came back is typed at the end, and from then on the account shows it.
- Money added to a deposit during its term is not supported: a new deposit is.
