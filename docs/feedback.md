# Feedback

Ideas, bugs and questions sent from the app.

## Who sees what

- **The administrator** is the first account on the server. On a home server they are "the team": they answer and set the status.
- **Everyone on the server** (public): every account on this server sees it, without the author's name, and can vote.
- **The administrator only** (private): seen by the author and the administrator. There is no voting.
- No API answer names the author, the administrator's included. The field `mine` tells only the asker that an item is theirs.
- The rules are in the shared access code: `apps/api/src/common/access.ts` (`seesFeedback`); lists take them through `ScopeSql.feedback`.

## Rules

- One vote a person; a second click withdraws it.
- Status: new, planned, in progress, done. The administrator's answer shows below the item.
- At most 10 items an hour from one account; the eleventh gets a 429 with an explanation.
- While a title is typed, up to 3 public items with similar words appear. The first five letters of each word longer than three letters count, because Polish words change their endings.
- Removing an account removes its items and votes.

## API

| Route | What it does |
|---|---|
| `GET /api/feedback` | a list: `public`, `mine`, `kind`, `status`, `q`, `sort=-votes` or `-created` |
| `GET /api/feedback/summary` | numbers for the tabs and whether the asker is the administrator |
| `GET /api/feedback/similar?title=…` | similar public items |
| `POST /api/feedback` | `{ kind, title, body, public }` |
| `PUT` / `DELETE /api/feedback/:id/vote` | a vote and its withdrawal |
| `PATCH /api/feedback/:id` | `{ status, reply }`, administrator only |
