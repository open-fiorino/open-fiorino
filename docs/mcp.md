# AI agent (MCP)

OpenFiorino has an MCP server at `/mcp` (Streamable HTTP). Through it an agent answers questions about finances, adds transactions (for example from screenshots of a broker's app), tidies the budget and records changes of loans. The older address `/api/mcp` still works the same, so agents connected there need no change.

## Connecting

Open Twoje konto (`/settings/account`), the row "Agent AI (MCP)". Its window has the address of the server, how to connect, the list of your tokens and revoking. Create a token there and pick its scope; the app asks to confirm it is you first and shows a ready command for Claude Code:

```bash
claude mcp add --transport http openfiorino http://localhost:4400/mcp --header "Authorization: Bearer TOKEN"
```

Every role, a viewer and a child too, manages only their own tokens. The row shows how many tokens are active, or that none is connected. `/settings/account?open=agent` opens the window directly.

In another program give the same address and header. It must run on a computer that can reach OpenFiorino. Then show the screenshots and write: "Add these transactions to OpenFiorino".

## Scopes

| Scope | What it may do |
|---|---|
| Read only | every reading tool; it does not see writing tools, and its role in the home acts as a viewer |
| Read and write | the same and, for an administrator, writing tools |

Tokens from before scopes read and write, as they did. A scope cannot be changed; create a new token. In the API it is the field `scope` (`read` or `write`, `write` by default).

## Tools

Reading (every token):

| Tool | What it does |
|---|---|
| `list_accounts` | brokerage accounts |
| `get_portfolio` | what is held, cost and result; `quote` has the same in the quote currency and the result split into price and rate |
| `list_transactions` | saved brokerage operations, with filters and pages |
| `list_bank_accounts` | bank accounts with balances |
| `search_bank_transactions` | bank transactions with sums of spending and income |
| `sum_by_month` | bank spending or income by month of a year, beside the year before |
| `get_envelopes` | a month of envelopes, payments and jars: amounts, colours, spent, left, and the money to distribute |
| `list_loans` | loans: balance, next installment, who repays and the account |
| `list_deposits` | term deposits: today's value after tax, in PLN, status, terms, interest so far and the end |
| `list_things` | a home, a car and other things: today's value, whether it is an estimate, the purchase and the loan |
| `get_yearly_report` | the yearly report |
| `list_categories` | categories of bank transactions |
| `get_loan` | one loan: contract, this month's installment, recorded changes, state, sums and the whole schedule |
| `simulate_overpayment` | overpayment calculator, once or every month, after the bank's fee |
| `check_annex` | annex calculator |
| `find_instrument` | a symbol by the name of a company |

Writing ("read and write"):

| Tool | What it does |
|---|---|
| `create_account` | a new brokerage account |
| `add_transactions` | up to 200 brokerage transactions at once; takes the price currency (`currency`) and rate (`fxRate`) |
| `delete_transaction` | removes a brokerage transaction added by hand or by an agent |
| `add_cash_transaction` | a cash transaction, or on a given account; without a category the rules pick one |
| `set_transaction_category` | the category of a bank transaction; with `rule` also for similar ones, now and later |
| `move_envelope_money` | moves money of a month between envelopes, jars and the money to distribute |
| `add_loan_overpayment` | an overpayment already made; count a future one with `simulate_overpayment` |
| `add_loan_rate_change` | a new rate from a day |

Dry run: every writing tool except `create_account` and `delete_transaction` has `dryRun`, `true` by default. It checks everything as when saving and shows the effect but saves nothing; the answer has `saved: false`. Loan tools show the loan `before` and `after`, `set_transaction_category` the number of similar transactions that would change (`changed`).

An agent sees and changes the same as the token's owner: the same services, roles and levels.

The rate in `add_transactions` is how much of the account currency 1 unit of the price currency cost at the moment of the trade. Left out, it follows from `amount`, and without the amount it is the average NBP rate of the day. When price and account share a currency, leave it empty. The answer gives the rate and its source (`fxRate`, `fxSource`).

Safeguards: one error stops the whole batch, repeated transactions are skipped, and operations from a broker file cannot be removed. When you later upload a file with the same transactions, they replace those added by hand.
