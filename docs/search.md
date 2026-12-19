# Search

One field on every screen, "search or ask". It opens with the button above the content, with **Ctrl+K** (**⌘K** on a Mac), and on a phone from the "More" menu.

## What it finds

| Group | Looks in | Leads to |
|---|---|---|
| Screens | names from the menu, also without Polish letters | the screen |
| Transactions | description, payee, category, note and tags | Transactions filtered by the same words and the day |
| Shares | symbol and name of shares with operations | the share |
| Envelopes | name | Envelopes with this one open |
| Loans | name and bank | the loan |
| Ask Bilans | the last item, when the chat is on | the chat, which asks at once |

- Every word must be found; case does not matter.
- Data is searched from 2 characters, 5 results in a group. The screen a result leads to shows the rest.
- Groups of pillars that are off do not show.

## Who sees what

`GET /api/search?q=…` follows the same access rule as the screens ([architecture.md](architecture.md)): transactions and shares only from accounts seen in full, loans also with the balance only, envelopes of the home (a child only their own). "Whose money" narrows results like lists.

## Keyboard and screen reader

- The field is a `combobox` and the results a `listbox` with groups; `aria-activedescendant` points to the chosen one.
- Arrows choose, Ctrl+Home and Ctrl+End jump to the ends, Enter opens, Esc closes.
- A screen reader hears the number of results after every change.
