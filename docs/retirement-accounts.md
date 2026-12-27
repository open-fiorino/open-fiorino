# Retirement accounts: IKE, IKZE, PPK and OKI

The screen "Konta i limity" (`/investments/accounts`) has the brokerage accounts on top, where they are added, changed and removed in a window, and below them, with the taxes add-on on, the deposit limits of every person and the last day of deposits. Code: `apps/api/src/tax/relief.ts` (calculations), `relief-rules.ts` (limits with sources), `relief.service.ts`.

## Limits

| Year | IKE | IKZE | IKZE with a business |
|---|---|---|---|
| 2020 | 15,681 zł | 6,272.40 zł | none |
| 2021 | 15,777 zł | 6,310.80 zł | 9,466.20 zł |
| 2022 | 17,766 zł | 7,106.40 zł | 10,659.60 zł |
| 2023 | 20,805 zł | 8,322 zł | 12,483 zł |
| 2024 | 23,472 zł | 9,388.80 zł | 14,083.20 zł |
| 2025 | 26,019 zł | 10,407.60 zł | 15,611.40 zł |
| 2026 | 28,260 zł | 11,304 zł | 16,956 zł |
| 2027 | 30,099 zł | 12,039.60 zł | 18,059.40 zł |

Sources: pages of the Ministry of Family ([IKE](https://www.gov.pl/web/rodzina/ike-limit-wplat), [IKZE](https://www.gov.pl/web/rodzina/ikze-limit-wplat)); for 2027 announcements in Monitor Polski (items [1081](https://api.sejm.gov.pl/eli/acts/MP/2026/1081/text.pdf) and [1062](https://api.sejm.gov.pl/eli/acts/MP/2026/1062/text.pdf)). Another year is not shown until it is added with its source.

## Deposits

- Deposits of the year on the person's IKE and IKZE accounts count; an account in a foreign currency at the NBP rate of the day. Withdrawals do not free the limit.
- "Correct deposits" saves the amount from the broker's statement for an account and a year; it replaces the counted one. "Count from operations" removes it.
- The limit is personal: accounts of one person are added up. Shared IKE and IKZE accounts are left out.
- The kinds a person does not have take one line together, which unfolds what they are and a way to add them; no bar and no zeros.
- Above the limit: a red bar, a mark and a sentence with the surplus.

## IKZE: tax relief

- Relief = deposits (at most the limit) × the person's tax rate. The form decides the rates (`TAX_RATES` in `relief.ts`): scale 12% or 32%, linear 19%, lump sum on revenue 2–17% (the deposit lowers the revenue, art. 11 of the [lump-sum act](https://eli.gov.pl/api/acts/DU/2025/843/text/U/D20250843Lj.pdf)). A tax card (karta podatkowa) has no deduction, and the screen says so.
- Everyone sets the form, the rate and "I run a business" (a higher limit, since 2021) for themselves and for a year, in the window "Podatek i firma": from the IKZE card, and for the present year from the settings of Investing (`/investments/settings`, card "Podatki"). Only those who may upload files set it; others see the value. The linear rate and the tax card always mean a business. Without the setting: the form and rate of the person's business in OpenFiorino, otherwise the scale at 12%.

## PPK

- No yearly limit, and outside the savings that "How long the money lasts" in Reports counts.
- Deposits are split into employee, employer and state: this year and since the start. A deposit typed by hand records who made it (`payer` in MCP). In a file it is told by the description: `pracodawca` is the employer, `dopłata`, `powitalna` or `roczna` the state, the rest the employee.
- The value is the value of the account from Investments.

## OKI

- The act on personal investment accounts ([Dz.U. 2026 item 1098](https://isap.sejm.gov.pl/isap.nsf/download.xsp/WDU20260001098/T/D20261098L.pdf)) is in force from 1 January 2027.
- In 2026 OKI is only a date and a description. From 2027 an OKI account has a bar of its value against the threshold of 100,000 zł (savings up to 25,000 zł) and the amount above it; the rate for 2027 is 0.85%.
- If the act were withdrawn, set `OKI` in `relief-rules.ts` to `null` and it disappears from the screen.

## Dates of the year

The last day of deposits and the start of OKI are with the limits, PIT-8C and the yearly return on Taxes (`about` in the API).

- 31 December: the last day of IKE and IKZE deposits.
- End of February: PIT-8C from the broker ([podatki.gov.pl](https://podatki.gov.pl/podatki-osobiste/pit/platnik)).
- 30 April: yearly returns and payment (art. 45 of the PIT act).
- 1 January 2027: OKI starts (only among the dates of 2026).
- Dates are not moved from a weekend.
- The calendar beside a date downloads an `.ics` file: an all-day event with a reminder three days ahead (`core/calendar.ts`). Its identifier is always the same for the same date, so a calendar can update it. It holds no amounts and no accounts.

## Who sees what

Another person's deposits come only from accounts of theirs seen in full (`Access`). A "balance only" or hidden account does not show at all, not even as "has no IKE yet". Only someone who may change the account can correct deposits.
