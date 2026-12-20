# PKO BP

Layout confirmed on a real file with 1599 operations by [pko-statistics](https://github.com/OldValencia/pko-statistics), November 2026. Not checked by us. The way to the file comes from unofficial sources.

- CSV `,`, Windows-1250, days `YYYY-MM-DD`, amounts like `+2400.00`.
- From the description on, columns without a name hold `Label: value`.
- The title of a card payment is only numbers, so the kind of the operation describes it and the place is the other side.
- The sign of the amount says the direction, not the kind.
- `Blokada` has no day and comes back later as a plain operation, so it is left out.
- The file does not hold the number of the account: the app asks.
