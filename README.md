# OpenFiorino

Household finances on your own computer or NAS. The main feature: upload your account history from a broker, or type the trades in, and see **day by day when your shares were in profit and when at a loss**, with every purchase and sale on the chart.

The app speaks Polish and English: it opens in the language of the browser, and everyone can choose one in their account. It knows Polish banks, brokers and taxes. Code and documentation are in English.

![Profit and loss chart with purchases marked](docs/chart.webp)

- Broker history: XTB (XLSX, CSV, MHTML), Bossa (CSV) and Interactive Brokers (Flex Query), the last two still being tried on real files, and any CSV with columns you point to. The broker is recognized by itself and uploading a file again duplicates nothing.
- Accounts at any broker: regular, IKE, IKZE, OKI and PPK. A PPK may have only its value on a day.
- Polish treasury bonds of every kind sold to people (OTS, ROR, DOR, TOS, COI, EDO, ROS, ROD): give the series, the number and the day of purchase, and the value, interest and redemption follow the Ministry of Finance tables every day.
- Past share prices come from a source you choose (Yahoo Finance, or EODHD with your own key), and you can type a price in for any day. A new server starts without a source; see [docs/prices.md](docs/prices.md). NBP exchange rates are fetched by themselves. Splits are taken into account.
- The result in money and percent, for the whole portfolio, an account or one company, also after inflation. One switch shows everything in the quote currency, PLN, USD or EUR.
- Comparison with the market (the same purchases put in a world fund), the mix of the portfolio against your own plan, currencies and regions, dividends by month with the tax. The mix can be shared as a picture or as text, in percentages only; how the portfolio went (with the market if you like), one purchase and one year month by month as a picture, in percentages unless amounts are switched on each time.
- Budget of the month: the pace of spending, categories against the usual, payees, and where money came from and went.
- Loans: balance, installment, schedule by year, overpayments, rate changes, periodically fixed and variable rates with a forecast, grace period, the bank's balance, overpayment fee, calculators for an overpayment and an annex, and a payoff plan for all loans. Who repays, the account and day of the installment, and from the statement whether this month's one went through.
- Bank statements (CSV from six banks, MT940 or any CSV): transactions with categories, "always so" rules and transfers between your own accounts recognized.
- Accounts: all bank accounts with their balances and the month on one screen; each account with its balance over time and the balance after every transaction.
- Dashboard: how much is left to spend this month and at what pace, things to do, payments ahead, and what changed on accounts, in investments and in loans.
- Bills and payments: regular payments found in statements or added by hand, a 30-day calendar, a balance forecast, warnings about higher prices.
- Sole traders (JDG): how much can safely be paid out, the reserve for taxes and ZUS on the scale, linear tax and lump sum, due dates and leases. The business account stays outside the household budget.
- Envelopes: income divided among coloured envelopes, regular payments and jars, moving money by dragging, amounts proposed from a 3-month average, and shops that go to their envelope by themselves.
- Saving: envelopes or 50/30/20 as the budget, plus jars for goals (the way to a goal can be shared as a picture), "pay yourself first" and the 52-week challenge, with a preview on your own data before turning one on.
- Yearly reports: where the growth of savings and investments came from, income and spending by month, categories against the year before, loan interest by year; CSV and print. The change of net wealth in the year can be shared as a picture, in percentages unless amounts are switched on.
- Retirement accounts: IKE and IKZE limits since 2020 with sources, a planned deposit with a preview, the IKZE tax relief, PPK deposits by payer, OKI from 2027 and the tax dates of the year.
- PIT-38 for a chosen year: sales with their purchases (FIFO) and NBP rates, losses of past years, foreign dividends, comparison with PIT-8C, CSV and print.
- MCP server: your own AI agent answers questions about your data, and with a writing token adds transactions (also from screenshots), changes categories and envelopes, and records overpayments and rate changes.
- Transactions straight from a bank every day, read-only, with your own free key of Enable Banking. Off until you add it; needs `OPENFIORINO_SECRET_KEY` and an address with HTTPS ([docs/bank-sync.md](docs/bank-sync.md)). Not tried with a real bank yet.
- Statements from a mailbox: OpenFiorino reads one folder over IMAP, read-only, and imports CSV, MT940 and XLSX attachments and trade confirmations in PDF (the XTB layout for now), also with a password from the vault. Needs `OPENFIORINO_SECRET_KEY`.
- Household: invitations by a link valid for 7 days, roles, access withdrawn at once on every device, who sees which account, a preview of what another person sees, hidden purchases.
- A crest of five rules of a good investor and moments worth remembering, for habits, not for wealth; an invitation to a home shows only what you switch on.
- Two-step sign-in, a list of devices, download of all your data as JSON, removal of the account.
- Reminders with a date of your own, and about deposit limits, tax returns, payments, installments, envelopes and old statements; help with search.
- Search across the whole app (Ctrl+K or ⌘K).
- Your data stays with you. Everything takes about 80 MB of memory.

## Installation

You need:

- A computer or NAS with [Docker](https://docs.docker.com/get-started/get-docker/) and Docker Compose 2, and git.
- 2 GB of free memory and about 3 GB of disk to build the app. Running, it takes about 100 MB of memory with its database.

1. Get the code:

   ```bash
   git clone https://github.com/open-fiorino/open-fiorino.git openfiorino
   cd openfiorino
   ```

2. Start it. The first start builds the app and takes from half a minute on a fast computer to several minutes on a NAS:

   ```bash
   docker compose up -d
   ```

3. Open <http://localhost:4400> and create an account. It becomes the administrator and closes sign-up, so nobody else can join without you.
4. Name your home, pick what to start with and upload the first file. Every step can be skipped.

You invite your household with a link from the Household screen. Just looking? Upload `integrations/xtb/examples/cash.xlsx` on the Import screen: invented trades at real prices.

An AI agent can install it for you: open it in this folder and ask it to follow [AGENTS.md](AGENTS.md).

### NAS and home network

By default the app answers only on this computer. To open it to your home network:

1. `cp .env.example .env`
2. In `.env` set `OPENFIORINO_BIND=0.0.0.0` and `PUBLIC_URL=http://<address of the server>:4400`.
3. Set your own `POSTGRES_PASSWORD` only before the first start; later see the table below.
4. `docker compose up -d`, then open `http://<address of the server>:4400` on another device.

Every setting is described in [.env.example](.env.example). To run a chosen version from a ready image, without the code, see [docs/image.md](docs/image.md).

Do not expose the app straight to the internet. For access from outside use a VPN or a proxy with HTTPS; see [SECURITY.md](SECURITY.md).

### When something does not work

| What you see | What to do |
|---|---|
| The page does not open | `docker compose ps` should say `healthy` for both services; `docker compose logs app` says why not |
| The build ends with `Killed` or code 137 | there was less than 2 GB of free memory; stop other programs and try again |
| `port is already allocated` | set another `OPENFIORINO_PORT` in `.env` and start again |
| `auth_failed` in the log, the app keeps restarting | `POSTGRES_PASSWORD` was changed after the first start. Put the old one back, or give the database the new one: `docker compose exec db psql -U openfiorino -c "ALTER USER openfiorino PASSWORD 'new'"`, then `docker compose restart app` |
| It works here, not on another device | `OPENFIORINO_BIND` is still `127.0.0.1`, or a firewall blocks the port |
| Somebody cannot sign in | `docker compose exec app openfiorino link <e-mail>` prints a one-time link ([docs/administration.md](docs/administration.md)) |

To remove the app: `docker compose down`. With `-v` it also deletes all your data.

### Update and backup

```bash
git pull && docker compose up -d --build                           # update; the app copies the database first
docker compose exec -T app openfiorino backup > openfiorino.dump   # a copy of everything to keep elsewhere
```

The app copies its database every day and before an update, into the volume `backups`, and keeps the last 14 daily copies (`BACKUPS_KEPT`). They lie on the same disk, so they do not help when it dies: copy them elsewhere too ([docs/administration.md](docs/administration.md#copies-made-by-the-app)).

An installation from before the name OpenFiorino moves by a copy and a restore: [docs/administration.md](docs/administration.md#moving-from-bilans).

To restore a copy: `docker compose stop app`, then `docker compose run --rm -T app openfiorino restore --yes < openfiorino.dump` (or `restore <name> --yes` with a name from `openfiorino backups`) and `docker compose start app`. How to make copies every night and what is not in them: [docs/administration.md](docs/administration.md#backup-and-restore).

The `openfiorino` command lists accounts and helps people who cannot sign in, for example without the phone and the backup codes: [docs/administration.md](docs/administration.md).

## Working on the code

You need Node 24 or newer and Docker.

```bash
npm install
npm run dev     # database, API and the app with reload: http://localhost:4401
npm run check   # style, tests, build and browser tests
```

Before the first `npm run check` get the browser for tests: `npx playwright install chromium --only-shell`. How to send a change: [CONTRIBUTING.md](CONTRIBUTING.md).

The chart above comes from `npm run build && npm run shots`, made of invented data.

| Document | About |
|---|---|
| [CHANGELOG.md](CHANGELOG.md) | what is new, with recordings |
| [AGENTS.md](AGENTS.md) | instructions for AI agents: installing the app and working on the code |
| [CONTRIBUTING.md](CONTRIBUTING.md) | how to report and send a change, code rules, shared pieces, how to add a screen, a list or a language |
| [docs/architecture.md](docs/architecture.md) | what the app is made of |
| [docs/design.md](docs/design.md) | type, colours, shapes and which piece to use |
| [docs/calculations.md](docs/calculations.md) | valuation day by day, FIFO, splits, currencies |
| [docs/returns.md](docs/returns.md) | rates of return: formulas and sources |
| [docs/budget.md](docs/budget.md) | the month of the household |
| [docs/loans.md](docs/loans.md) | schedule, overpayments, variable rates, grace period, annex, payoff plan |
| [docs/brokers.md](docs/brokers.md) | brokers, account types, import adapters and how to add one |
| [docs/bonds.md](docs/bonds.md) | treasury bonds: valuation, rates, early redemption |
| [docs/xtb-format.md](docs/xtb-format.md) | layouts of XTB files |
| [docs/bank-statements.md](docs/bank-statements.md) | statements, duplicates, rules, own transfers |
| [docs/dashboard.md](docs/dashboard.md) | where the numbers of the dashboard come from |
| [docs/reminders.md](docs/reminders.md) | kinds of reminders, their days and pillars |
| [docs/envelopes.md](docs/envelopes.md) | amounts, money to distribute, moving money, shops, the first start |
| [docs/saving-methods.md](docs/saving-methods.md) | 50/30/20, jars, pay yourself first, 52 weeks |
| [docs/reports.md](docs/reports.md) | yearly reports |
| [docs/things.md](docs/things.md) | a home, a car and other things in net wealth |
| [docs/deposits.md](docs/deposits.md) | term deposits: interest after tax, transfers, the end |
| [docs/bills.md](docs/bills.md) | regular payments: finding, calendar, matching |
| [docs/businesses.md](docs/businesses.md) | sole traders: safe payout, reserve, leases |
| [docs/retirement-accounts.md](docs/retirement-accounts.md) | IKE, IKZE, PPK and OKI |
| [docs/taxes.md](docs/taxes.md) | PIT-38 |
| [docs/household.md](docs/household.md) | invitations, roles, who sees what, hidden purchases |
| [docs/administration.md](docs/administration.md) | the `openfiorino` command: accounts, access given back, backup and restore |
| [docs/sign-in.md](docs/sign-in.md) | two-step sign-in and devices |
| [docs/search.md](docs/search.md) | search across the app |
| [docs/mcp.md](docs/mcp.md) | connecting your own AI agent: tokens, scopes, tools |
| [docs/bank-sync.md](docs/bank-sync.md) | transactions straight from a bank with one's own Enable Banking key |
| [docs/mail-import.md](docs/mail-import.md) | statements from a mailbox, password vault |
| [docs/access-tests.md](docs/access-tests.md) | how access is tested, route by route |
| [docs/answers.md](docs/answers.md) | how the types of the web app are checked against the answers of the server |
| [docs/decisions.md](docs/decisions.md) | decisions and what they rest on |

OpenFiorino shows data and advises nothing. It is not connected with any bank or broker, Enable Banking, Yahoo, EODHD, GPW or NBP.

## Licence

[AGPL-3.0](LICENSE): use it, change it and share it for free. Whoever gives a changed version to others, also only as a service over a network, has to offer them its code under the same licence.
