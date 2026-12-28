# How it is counted

Investments first; the money to distribute among envelopes at the end ([Money to distribute](#money-to-distribute)).

Code: `apps/api/src/investments/engine.ts`. The portfolio is in PLN or in the chosen currency (below).

- **Value** on a day: shares × the last closing price × the last average NBP rate.
- **Cost**: what really left the account for the shares held, with commission and conversion.
- **Result of shares held**: value − cost.
- **Result**: the above + profit of finished sales + dividends − withheld tax and fees.
- **No prices**: until the source has prices of a share, its value moves evenly from the price of one trade to the next, and the chart says which shares it concerns.
- **Sold**: every sale on its own (FIFO on the account) with cost, days of purchase and result, also when the share was bought again. Without commissions and dividends.
- **Percent**: the result of the chosen period ÷ own money at work in it; for shares held alone, result ÷ their cost. Formulas, sources and examples: [returns.md](returns.md).
- **Yearly average**: XIRR from the days and amounts of purchases, sales and dividends, from a full year on.

## After inflation

The switch shows the result above the growth of prices.

- Source: the monthly HICP index for Poland from Eurostat (`prc_hicp_minr`, 2025 = 100), fetched once a day into `price_index`.
- Every purchase, sale and dividend is converted from the index of its month to the index of the month of the given day. The value of shares does not change.
- A month Eurostat has not published takes the last known index.
- With constant prices the result is the same as without the switch.
- Without data from Eurostat the switch is off.
- The yearly average stays without inflation, so it is not shown with the switch on.

## Currency

The switch at the top of Investments changes all amounts at once and is remembered on the device.

- **PLN, USD, EUR**: every purchase, sale and dividend is converted at the NBP rate of its day and the value at the rate of the given day, so the result contains the change of the rate. The rate between two foreign currencies is the quotient of their NBP rates.
- **Original**: every share in the currency it is quoted in, without the effect of the rate. Sums are in PLN.
- Without NBP rates of the chosen currency the screen shows PLN, never a conversion at a made-up rate.

In the quote currency:

- **Cost**: shares × price of the trade. A split changes the number of shares, not the cost.
- **Value**: shares × closing price, without conversion. Quotes in pence are counted in pounds.
- **Dividends, withheld tax and fees**: the amount on the account converted at the rate of the day (typed or NBP).
- **After inflation** works only in PLN, because the index is Polish.

### Rate of a trade

Every operation has a price currency, a rate to the currency of the account and a source of the rate, taken in this order:

1. typed with the trade,
2. following from the amount paid on the account (amount ÷ (shares × price)), as in a broker file,
3. the average NBP rate of the day.

The cost in PLN is the amount in the account currency at this rate, converted to PLN at the NBP rate of the day. PIT-38 does not use this rate ([taxes.md](taxes.md)).

### Result from the price and from the rate

For a foreign share the result of shares held in PLN has two parts:

- **from the price**: the result in the quote currency × today's NBP rate,
- **from the rate**: the rest.

Example: 10 shares at 100 USD with a rate of 4.00 cost 4000 zł. The price stands still and the rate grows to 4.40: the result is 0 in dollars and +400 zł in PLN, all of it from the rate.

## Comparison with the market

The dashed line shows what the same money would give in a market fund.

- **Market fund**: Vanguard FTSE All-World (VWCE.DE) by default; the home can pick another symbol of the price source in use.
- **Purchase**: for the same amount in PLN, on the same day, the fund is bought at the closing price and the NBP rate of that day.
- **Sale**: the fund is sold for the same amount, at most what there is.
- **Market result**: value of the fund + money from sales − money spent on purchases. In a chosen period the fund first gets the value of the portfolio at its start, then the same purchases and sales. The time-weighted rates of the portfolio and the fund stand beside it. A portfolio of the market fund alone, bought at closing prices without commission, gives the same line.
- The line is shown for the result with sales and dividends, in PLN, without inflation, and only when the fund has prices since the start of the period.

## Mix of the portfolio

- **Classes**: shares, funds, bonds, cash. The class comes from the price source, without it from the name. The home can change it.
- **Shares of the whole** are rounded to 0.1% by the largest remainder, so they always make 100%.
- **Plan**: class shares in whole percent, 100 together. Deviation is share − plan in percentage points.
- **Free cash** of an account is the sum of all its operations. It is counted only with a complete history: there is a deposit, nothing was sold above purchases and the sum is not negative.
- **Regions**: a company has the region of its exchange. A fund and a bond have the region typed by the home, otherwise unknown. Cash has none.

## Dividends

- By month: before tax, in PLN at the NBP rate of the day of payment.
- The list: amount before tax, the tax withheld on the same day for the same company, and the rate (tax ÷ amount). Several payments of one company on a day share the tax by size.

### Dividends per share

The price source gives them, so they are kept once for the whole server (`dividends`): the first day without the right to a dividend and the amount for one of today's shares, in the currency of the quotes. They only suggest and estimate; results, wealth and taxes take payouts from the history alone (`investments/dividends.ts`).

- Checked on 90 Warsaw companies in 2025 and 2026 against a public list: of 159 dividends in złoty 149 agreed, 6 differed and 4 were missing.
- A dividend declared in another currency comes in złoty at a rate of Yahoo's own; EODHD gives it in its own currency, and then it is left out. So the amount of a Warsaw listing whose ISIN is not Polish, or is not known, is marked approximate.
- There are no announced dividends and no days of payment.
- A home sees those since its own first trade of a share, and those of the last 12 months, which every share has. Older ones would tell that somebody else had the share before.

**Missing payouts.** A suggestion comes 60 days after the day without the right, for shares held on an account the evening before, when no payout of the share came there in those 60 days. The amount of such a payout does not matter. Shares are counted with splits. A payout added from a suggestion remembers its dividend (`ex_date`), and a payout in a broker's file from that day until 60 days later, or a week after the typed day, takes its place. "Not received" hides the suggestion for the home. Only a person who may change the account gets suggestions.

**Next 12 months.** Dividends of the last 12 months for one share × shares held now, before tax, at the latest NBP rate. Shares the price source does not know are named and left out.

## Splits

Prices are kept converted to today's shares, and a broker file has numbers of the day of the trade. So shares from before a split are multiplied by its ratio. When the price of the trade matches the converted price, the file is taken as already corrected.

## No price

Quotes are fetched from 45 days before the first trade on the server, as far back as the charts of a share and of a trade look (`LEAD_DAYS`). So a chart starts by the trades of the home alone and does not tell that somebody else had the share earlier.

A price typed in by the home is used, without one the price of the last trade, and the share is marked ([prices.md](prices.md)). Another symbol can be set with "Fix the price source".

## Periods of profit and loss

A period shorter than 5 trading days joins its neighbour. The last one always stays.

## Accounts known only by value (PPK)

An account without trades has entries "value of the whole account" for a day. A value holds from its day to the next entry. The entry is also the cost, so the result of the portfolio does not change: growth contains deposits of the employer and the state, and without them profit cannot be told apart. The account shows the change since the first entry, "with deposits".

## Treasury bonds

Treasury bonds are valued by the interest tables of the Ministry of Finance ([bonds.md](bonds.md)). Interest paid out (ROR, DOR, COI) is income of the position, like a dividend, and on the day of redemption bonds sell themselves.

## What is not counted

Tax on profits (separately: [taxes.md](taxes.md)), the CFD result and interest on free funds. The last two are named below the chart.

## Money to distribute

Code: `apps/api/src/envelopes/engine.ts`. Amounts are in grosze.

- **To distribute** = income + passed from the month before − amounts of envelopes − payments − jars, then plus and minus what was moved.
- **Income**: positive transactions without own transfers. In the present month the usual one (the average of at most 3 full months) counts until at least half of it comes; in a month to come at least the usual one.
- **Payments**: each counts its usual amount until it is charged, then the real one. Spending in the category "Stałe opłaty" that belongs to no payment is added.
- **Left in an envelope** = its amount + carried from the month before − spent.
- **Passed to the next month** = to distribute + what is left in envelopes that give it back − overspent − spent without an envelope. An envelope that keeps its rest carries it itself. While a month lasts, nothing is given back yet, but what is overspent is gone at once.
- The count starts at the month of the first envelope or jar (`households.plan_from`).

An example, the same as in `envelopes/engine.spec.ts`:

| | December | January |
|---|---|---|
| Income | 10,000 | 10,000 |
| Food, gives back | 2,000, spent 1,800 | 2,000 |
| Health, keeps | 300, spent 100 | 300 + 200 carried |
| Eating out, gives back | 500, spent 650 | 500 |
| Payments | 4,000 | 4,000 |
| Jars | 1,500 | 1,500 |
| Without an envelope | 120 | |
| Passed from before | 0 | 1,700 + 200 − 150 − 120 = 1,630 |
| **To distribute** | **1,700** | **1,700 + 1,630 = 3,330** |

## Money paid in

- On Investments the view "Value" shows the value of the accounts with their free cash beside the money paid in: deposits less withdrawals, each at the NBP rate of its day (`investments/paid-in.ts`). The gap between the lines is the result together with interest on cash and CFD.
- A withdrawal from one account and a deposit of the same money on another within 3 days is a move, not a deposit. In another currency the amounts may differ from the NBP rate by 3%.
- An account without a deposit in its history, with more sold than bought or with cash below zero does not say what was paid in. The screen names it and shows the value against the cost instead.

## Passive income and costs

- Income: dividends and interest received, with the tax taken the same day for the same security or for free cash, shared by size (`investments/payouts.ts`). Interest of treasury bonds counted by the app is there too.
- Costs: fees with a security are commissions, the rest other fees; interest the holder paid stands apart. Refunds lower them. Tax is shown beside, outside the sum.
- Share of turnover: costs divided by purchases and sales, without redemptions of bonds. The cost of currency exchange hidden in a broker's rate is not known, so it is not counted.

## Investment goal

One goal for a home: an amount by a month (`investments/goal.ts`). Everybody sees it against the investments they see; a child does not.

- **Today**: all investments seen, also as a balance only, with PPK and without free cash. "Whose money" does not narrow it.
- **Pace**: deposits less withdrawals of the last 12 months ÷ 12, or ÷ the months of a shorter history, at least one. Moves between own accounts are left out, as in "Money paid in". With an account whose history has no deposits the pace is not known and the amount has to be typed. PPK does not say what was paid in, so it is not in the pace.
- **Later**: `value × (1 + i)ⁿ + monthly × ((1 + i)ⁿ − 1) ÷ i`, where `i = (1 + yearly)^(1/12) − 1` and payments come at the end of each month, from the next one on. The yearly return is 0% until typed.
- **Needed**: the monthly payment that gives exactly the amount in the chosen month, rounded up to a grosz.

## Dashboard

Whole amounts are counted in grosze and rounded only on the screen. "This month" is the month of the day the browser sends.

- **Left to spend** = the amounts of all envelopes with what they kept − what they spent. Regular payments, installments and jars are not in it, so an installment changes neither the number nor the pace.
- **Spent day by day** = spending from envelopes added up from the 1st to today; what is dated later counts today. Even pace on day *d* = amounts × *d* / days of the month.
- **Too fast** = spent ÷ amounts is more than 5 percentage points above days gone ÷ days of the month.
- **Without envelopes** = all spending but regular payments, beside the whole month before. A purchase hidden from the person is on no day.
- **Lower spending** (the strip of things to do) = spending counted as without envelopes, also in a home with envelopes, of the last whole month against the one before; the month in progress never counts, as its bills have not all come. Only accounts seen in full, without own transfers and possible duplicates. Said when it is at least 5% and at least 50 zł lower; higher spending is never said. Silent when an account seen in full has no transaction in either month, its last statement is older than 30 days, or a purchase in another currency has no NBP rate (`lowerSpending` in `dashboard/engine.ts`).
- **Before the next income** = payments and installments due from tomorrow to the day before the next known income within 30 days; to the end of the month when none is known. An amount in another currency counts at today's rate.
- **Change on accounts** = the sum of this month's transactions on accounts seen in full that have a balance, at today's rate. It is unknown, not zero, in a month without transactions.
- **Line of accounts** = the balance of today less what came later, at the end of each of 12 months. It begins where the statements of every account do; an account that began at zero does not hold the others back.
- **Change in investments** = the total result today − the total result at the end of the month before. A deposit or a withdrawal is no result. The line is the value at the ends of months.
- **Last session and whole result of investments** = `day` and `total` with `share` of the totals of Investments, so both are the same there. While every held share is priced only by its purchase, the whole result and the month are unknown, not zero.
- **Change in loans** = − (principal of this month's installments up to today + overpayments of this month), of loans seen in full. The line is what was owed at the ends of months.
