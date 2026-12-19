# Bossa (DM BOŚ)

Checked on real files of both kinds. Files are CSV with `;`, Windows-1250, decimal comma.

## Financial history (`financial`)

Everything that moved money: trades, deposits, dividends, interest, redemptions of bonds. This file alone is enough.

1. Sign in at bossa.pl, open Portfel → Historia finansowa.
2. Set the range since the account was opened.
3. Tick "Eksportuj do CSV" and click Wykonaj.

- Layout: `data;tytuł operacji;szczegóły;kwota`, the newest first, days without hours. A layout with `papier;isin;ilość;cena` columns is read as well (from public descriptions).
- A trade is one netted amount with `NAME (ISIN) 10 x 50.00 PLN nr …` in the details. What is above shares times price is the commission. For a listed bond it also holds accrued interest, so `fee` stays out.
- Dividends, interest and redemptions name the security only in the title, sometimes longer than in trades. The one similar name of the file is taken.

## Securities history (`securities`)

Trades only, with their time and the commission in its own column. It completes the financial history; a trade in both files is saved once.

1. Sign in at bossa.pl, open Portfel → Historia papierów.
2. Set the range since the account was opened.
3. Tick "Eksportuj do CSV" and click Wykonaj.

- Layout: `data;papier;isin;ilość;-;cena;wartość;prowizja;po prowizji`, sometimes with `waluta`. The column `-` holds `K` or `S`.

## Neither file says

- The number of the account or its kind (regular, IKE, IKZE): the app asks.
