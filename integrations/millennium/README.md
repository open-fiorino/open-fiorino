# Bank Millennium

Layout confirmed on a real file of about 3000 rows by [ha-budget-app](https://github.com/miczu71/ha-budget-app), October 2026. Not checked by us. Where to get it: [Bank Millennium](https://www.bankmillennium.pl/pierwszykrokonline/poznaj-millenet).

- CSV `,`, UTF-8, days `YYYY-MM-DD`, a decimal point, the newest first.
- Money out stands in `Obciążenia`, already with a minus; money in stands in `Uznania`.
- Accounts and cards together, each saved on its own. The number of a card is covered and a card has no balance.
- The same card may come twice under two numbers. A row that repeats one of another card (days, description and amount) is left out and the app says how many.
- A hard space parts the name of the other side from its address; only the name is kept.
