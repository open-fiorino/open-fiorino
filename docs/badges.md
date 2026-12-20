# Badges, streaks and the crest

Rewards for habits, not for wealth. They can be switched off in one place, on their own screen.

## Where things are

| What | Where |
|---|---|
| Every badge, its points, who sees it, thresholds, levels of the crest | `apps/api/src/badges/catalogue.ts` |
| Conditions | `rules-home.ts`, `rules-investing.ts`, `rules-debts.ts`: pure functions with a test for earned, just below and not known |
| What the conditions need | `facts.service.ts`, with the calculations the screens use |
| Names and words | `badges.*` in `apps/web/src/i18n/pl.json`, under the same ids |
| Drawings | `apps/web/src/app/ui/drawing`, under the same ids |

## Rules

- Profit, sums of money and frequent trading give no points.
- A badge of a person comes only from accounts they own, whoever uploaded the file. A shared account counts for the home.
- A badge of the home comes only from accounts every adult there sees in full, so it tells nobody of a hidden one.
- What is not known is not guessed: no badge. While prices are on their way, results wait.
- What is earned stays, with its day from the data, also after the data is changed or removed (`badge_awards`). A level only goes up.
- Points of a badge of the home go to the adults who lived there when it was noticed. Who comes later sees it without points.
- A child gets the badge for a jar of their own and sees the open badges of the home, not the private ones.
- Private badges of a person are in no answer to anyone else, nor is their number.

## Streaks

A finished month with the habit is one of twelve pieces of a drawing (`badge_months`). A month without it leaves an empty place, which a later file may fill, and starts nothing anew. The present month is never a gap. Four streaks are on, four are to choose.

## When they are worked out

When someone opens the app or the screen, if anything of the home changed since the last time, or a new day came (`BadgesService.fresh`). Nothing runs in the background. A home with 4000 transactions, 3000 trades and 40 planned months takes about half a second.

The first time everything from the past comes at once, as one message. Later ones come as they are earned, several in one message.

## Not yet

- "Karta pod kontrolą" from the design is not in the catalogue: the app does not know which account is a credit card.
- An account has one owner or is shared by the whole home, so there is no account of two people out of three.
