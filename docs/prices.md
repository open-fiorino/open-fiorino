# Prices of shares and funds

Whoever runs the server chooses where daily closes come from, with `PRICE_SOURCE` in `.env`. One source serves the whole server.

| `PRICE_SOURCE` | What it is | Needs |
|---|---|---|
| `off` | nobody is asked; people type prices in | nothing |
| `yahoo` | Yahoo Finance: many markets, long history, dividends and splits | nothing, but read about its terms below |
| `eodhd` | [EODHD](https://eodhd.com) with a key of your own | `PRICE_API_KEY`, or `PRICE_API_KEY_FILE` with the path of a file that holds it |

Without the setting a server that had people before this choice was added keeps Yahoo Finance, and a new one starts with `off`. An unknown name or a missing key stops the start with a sentence.

These have sources of their own and do not depend on the setting: bonds listed on Catalyst (the site of the Warsaw exchange), treasury bonds, NBP rates and inflation.

## Yahoo Finance

The terms of Yahoo do not allow collecting its data automatically. OpenFiorino asks for a few shares a few times a day for one home, but the decision and the responsibility are yours, which is why it is not the default. The log says so at each start.

## EODHD

Checked on 2026-12-25 on its pages, not with a real key:

- Plans and prices: [pricing](https://eodhd.com/pricing). End-of-day prices of the world cost about 20 USD a month for personal use. The free plan has 20 calls a day and one past year.
- Every question costs a call: prices 1, splits 1, dividends 1, search 1 ([limits](https://eodhd.com/financial-apis/api-limits)). A new share takes four, later one a day, and two more once a week or when the price jumps by over 20%.
- Markets of OpenFiorino it lists: all but Milan ([list of exchanges](https://eodhd.com/list-of-stock-markets)). Shares of Milan need a typed price.
- Closes are as traded; OpenFiorino applies the splits itself. `adjusted_close` is not used, as it counts dividends too.
- Quotes from London are in pence and dividends in pounds. A dividend paid in quite another currency than the quotes is left out of the suggestions.
- The personal plan is for you. Whether the other people of your home may look at the data is for you to check with EODHD.

When the calls of the day are used up, the rest of the shares wait for midnight GMT, the oldest first, and show "kurs czeka na limit źródła". After too many calls a minute they wait as long as the answer says, after a refused key six hours. A share the plan does not cover is marked and asked about again after a week, or at once after a change of the key.

The key goes only in the address of the question, as EODHD wants it. It is in no log, error, answer or export; the database keeps a hash of it, to notice a change.

## What happens to stored prices

- Nothing removes a stored day: not an empty answer, not a shorter history of another source, not an exhausted limit.
- After a change of the source stored prices stay until the new one answers for that share. Its days win, the older ones stay from the source before.
- A split that is new converts the days stored before it, once.
- Quotes in another currency cannot stand on one line with the stored ones, so then only the new ones stay.

## Typed prices

Whoever may change the account types a price for a day: the share's own screen, "Wpisz cenę". It is the price of one share as it was that day, in the main unit of its currency (pounds, not pence); a later split converts it.

- It belongs to the home and no other home sees it. It moves with the shares to another home, unless somebody there holds the same share.
- It fills days without a quote. On the same day the quote wins.
- Without a quote and a typed price the value moves between the prices of trades.
- Charts, results, alerts and the export count it. The daily change does not, as two typed prices are no session.

## Symbols

OpenFiorino writes `CDR.PL`; each source has its own way (`CDR.WA`, `CDR.WAR`), in `apps/api/src/prices/symbols.ts`. A symbol picked by hand remembers whose it is, and after a change of the source it is rewritten when its market is known.

## Another source

A class like `EodhdPrices` in `apps/api/src/prices`, a column in the table of markets, a name in `SOURCES`, and tests with invented answers. Say in this file what it costs, what its terms allow and when you checked.
