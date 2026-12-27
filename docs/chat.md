# Ask OpenFiorino (chat)

A question in plain words, an answer with numbers counted by the app. The screen is `/ask`.

## Turning it on

The chat is off by default. The administrator of the server sets in `.env`:

| Variable | Meaning |
|---|---|
| `CHAT_API_KEY` | Anthropic API key; without it the chat is off |
| `CHAT_MODEL` | name of a Claude model, `claude-haiku-5-5` by default |
| `CHAT_DAILY_LIMIT` | questions of one person a day, 30 by default |

Without a key the screen suggests connecting your own agent over MCP ([mcp.md](mcp.md)).

## How it works

1. Before the first question the person reads what leaves the server and agrees. The consent can be withdrawn.
2. OpenFiorino sends the model the question, up to 10 earlier messages of the conversation and the list of tools.
3. The model picks reading tools. OpenFiorino runs them as the person who asks, through the same services as the screens, and sends the results back.
4. The model describes the result. Below the answer, "How it was counted" shows the sources: which list, what period, how many transactions, and a link to the screen with the same numbers. The app writes the sources, not the model.
5. When `sum_by_month` counted months, a bar chart (this year beside the year before, the current month hatched as in progress) and a table of months follow. The app writes their numbers from the result of the tool; with several such results the last one stays.

## Tools

The same as the reading tools of MCP: `list_accounts`, `get_portfolio`, `list_transactions`, `list_bank_accounts`, `search_bank_transactions`, `sum_by_month`, `get_envelopes`, `list_loans`, `get_loan`, `list_things`, `simulate_overpayment`, `check_annex`, `get_yearly_report`. The chat has no writing tool, no `list_categories` (needed only for writing) and no `find_instrument` (a question to Yahoo). A name outside the list is answered with "there is no such tool", so an instruction hidden in a transaction changes nothing.

## Who sees what

- Tools see what the person who asks sees: a `balance` account without transactions, a hidden one not at all ([architecture.md](architecture.md)).
- Only the person who had a conversation sees it, nobody else in the home, administrators included. It can be deleted.
- Conversations are in the person's data export and disappear with their account.

## Limits

- A question: up to 500 characters. An answer of the model: up to 800 tokens, saved up to 4000 characters.
- At most 5 rounds of tools for a question; the result of one tool is cut to 20,000 characters.
- Questions a day are counted apart from conversations, so deleting one does not reset the count.

## The model provider

The model is behind the class `ChatModel` (`apps/api/src/chat/model.ts`). The first version is Claude through the Messages API (`POST /v1/messages`, header `anthropic-version: 2023-06-01`), without an extra library. Another provider is a new class. Tests use `FakeModel` (`CHAT_PROVIDER=fake`), without the network.
