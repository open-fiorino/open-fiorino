# The crest, moments and streaks

Rewards for habits, not for wealth. One small screen, "Mój herb" (`/crest`), opened from the menu of the person and by search; the old `/badges` leads there. All of it can be hidden in one place, in the settings of that screen.

## Where things are

| What | Where |
|---|---|
| Rules, moments, streaks, thresholds, which old badges joined a rule or went | `apps/api/src/badges/catalogue.ts` |
| The five rules: the first day met and how each stands now | `rules.ts`: pure functions with a test for met, just below, not known, and met before but not now |
| Moments | `moments-home.ts`, `moments-investing.ts`, `moments-debts.ts` |
| What the conditions need | `facts.service.ts`, with the calculations the screens use |
| Names and words | `badges.*` in `apps/web/src/i18n/pl.json`; moments under their ids |
| Drawings of moments, rules, streaks and the crest | `apps/web/src/app/ui/drawing` (rules: `rules.ts`) |
| Signs on the screens and the strip of things to do | `apps/web/src/app/features/badges/sign.ts`, `signs.ts`, `model.ts` (`signView`, `newsRow`) |

## The five rules

| Rule | Met when | Not known when |
|---|---|---|
| Poduszka (`safetyCushion`, of the home) | money in bank accounts for at least 3 usual months of spending, at the end of a month | fewer than 3 full months of spending, or a balance not known |
| Regularność (`regularity`) | a purchase in each of 4 calendar quarters in a row | not met, and purchases older than the data may exist |
| Konto na przyszłość (`futureAccount`) | a payment to an IKE or an IKZE | an IKE or IKZE whose payments are not in the data |
| Rozłożone ryzyko (`spreadRisk`) | at the end of a month at least 2 kinds of assets (metal counts as a kind) and no company above 10% of the portfolio | prices on their way, or nothing held has a value |
| Cierpliwość (`patience`) | a purchase still held 3 years after it was made | not met, and purchases older than the data may exist |

- The level of the crest is the number of rules ever met, plus one (1 to 6). Names: 0 rules "Na starcie", 1–2 "Początkujący inwestor", 3–4 "Rozważny inwestor", 5 "Dobry inwestor".
- A rule met once counts for good (`badge_awards`). How it stands now is worked out with the rest and kept in `badge_rules`; a rule met before but not now says so beside its check mark.
- An unmet rule says what is missing, from the person's own data. Of the rules never met, the one furthest on its way (`closest` in `rules.ts`) is marked "Najbliżej"; a rule with nothing done yet is never the closest.
- Profit and the size of the portfolio never raise the level. Rules are no advice on what to buy.
- The deduction of IKZE payments from income: [podatki.gov.pl](https://podatki.gov.pl/ulgi-i-odliczenia/ulga-na-ikze-pit).

## Moments

What happened once: the first purchase, a goal met, a loan paid off. They are shown only after they happen, newest first, never as a list to earn or a number. A moment of the home has a little house; one with a lock is seen by its owner alone (of the home: by its adults).

## Rules of what is earned

- A rule or moment of a person comes only from accounts they own, whoever uploaded the file. A shared account counts for the home.
- Of the home only from accounts every adult there sees in full, so it tells nobody of a hidden one.
- What is not known is not guessed. While prices are on their way, results wait.
- What is earned stays, with its day from the data, also after the data is changed or removed.
- A child and a home without investing see moments only: no crest, no rules, no streaks. A child sees the open moments of the home and the one of a jar of their own.

## What went

The badges of before joined a rule, became a moment or went, by the lists of the badge draft (`JOINED`, `MOMENT_IDS` and `GONE` in the catalogue; a test checks that each of the 87 is in exactly one). Points, groups, filters and optional streaks went too. Rows of awards stay in the database, also of badges that went, so each can be brought back. The migration `crest_of_rules` turned the badges that prove a rule into it once: a cushion of 3 months, a first payment to an IKE or IKZE, and a purchase held 5 years (3 years were reached two years before).

## Streaks

City (saving), orchard (investing) and bridge (loans) stand on the screens they are about (below). A finished month with the habit is one of twelve pieces of a drawing (`badge_months`). A month without it leaves an empty place, which a later file may fill. The present month is never a gap. A sign draws the last three years that have any month.

## Where signs stand

| Sign | Screen |
|---|---|
| Poduszka, Miasto | Transactions, accounts: under the bank accounts |
| Regularność, Sad | Investments, overview: a card "Regularne zakupy" at the end |
| Konto na przyszłość | Accounts and limits: the card of the own IKE (else IKZE) of the year, under its limit; only with taxes on |
| Rozłożone ryzyko | Assets, mix: in the card of the portfolio mix |
| Cierpliwość | Assets, list: under the list |
| Most | Loans: under the loans |

- A met rule shows its drawing, name and the first day it was met; a streak its months. Both have an "x" (44 px, with a name for screen readers) at the right end.
- A rule not met now is pale, calm and without "x", and says what is missing from the person's own data. Where the data do not tell (`known: false`) there is no sign.
- Signs come only from `GET /api/badges/signs`: the rules and streaks of the signed-in person and the rules of the home, never those of another person, whatever the screen shows. The browser keeps them with the id of the person they belong to, so after signing out the next person on the same tab never sees them.

### Hiding a sign

- "x" hides the sign at once for this person on every device (`badge_hidden`, `POST /api/badges/hide`), and its place says "Ukryte. Zostaje w „Mój herb”." with "Cofnij" (`POST /api/badges/show` with the sign).
- The rule still stands on "Mój herb" and counts for the crest.
- A hidden rule that stops being met comes back for good and says what is missing; the server forgets it was hidden.
- "Pokaż ukryte znaki" in the settings of "Mój herb" brings all of them back (`POST /api/badges/show` without a sign).
- Hiding the crest as a whole hides signs, streaks and its good things at the bottom of things to do everywhere.

## In things to do

Both stand in the strip at the bottom of "Do zrobienia", one good thing at a time: first the news, then lower spending, then the closest rule ([dashboard.md](dashboard.md#one-good-thing-at-the-bottom)).

- New rules and moments: their drawing, the name and "Spełniona zasada" or "Nowe osiągnięcie"; several at once are one with their number.
- A tap opens "Mój herb" at that rule or moment, opened (`/crest?open=…`); for several, the screen itself. Both a tap and "x" end the news (`POST /api/badges/seen`).
- Of the rules never met, the closest (`closest` in `signs`): its pale drawing, "Blisko zasady: …" and what is missing; a tap opens its screen. "x" closes it under the key `rule:<rule>` (`rule:spread-risk`); it stays closed until another rule is the closest.
- None of them counts in the number of reminders beside the menu.

## When they are worked out

When someone opens the app or the screen, if anything of the home changed since the last time, or a new day came (`BadgesService.fresh`). Nothing runs in the background.

The first time everything from the past comes as one quiet message on the dashboard. After the move to the crest everybody gets that one message once more, so rules and moments found in past data do not come one by one. Later ones come as they happen, several in one message.

## What an invitation shows

`/badges/invitation`, for adults: the card of the person on the page of their invitations to a home ([household.md](household.md)), with a preview. Everything is off at first: the invited person sees the first name or a nickname.

- Three switches: the crest, own moments, moments of the home. Up to six open moments are picked; the invitation shows the first three. A pick of a badge that went is left out without an error.
- `public.ts` builds the only answer that ever leaves for people outside (`PublicProfile`): a name, the level of the crest, the number of open moments in the groups switched on, and those picked. Never rules, sums, institutions, names of others in the home, streaks, or word of a private moment.
- The card is read with the token of a working invitation (`/api/public/home-invites/…`), limited for each address (12 times `NEW_ACCOUNTS_PER_HOUR` an hour) and marked `noindex`. It reads what is worked out already, so opening it costs little.
- Hidden as a whole, only the name is shown. Without investing there is no crest to show. A child has no card.
- With the first invitation the person is asked once whether it shows the crest and moments.

A link to an invitation sent in a messenger gets a title, one line and one of seven pictures (`pictures/link-*.jpg`, made by `e2e/links.shots.ts`). `web.ts` writes them into the head of the page.

## Not yet

- Signs of moments on other screens.
- "Karta pod kontrolą": the app does not know which account is a credit card.
