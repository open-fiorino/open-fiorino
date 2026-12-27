# Answers: the web app and the server agree

The web app types each answer of the server by hand (`model.ts` and beside the read). `scripts/check-answers.mjs`, a part of `npm run lint` and so of `npm run check:fast`, checks that every one of those types fits what the code of the server returns.

## What it does

1. Finds every GET route in `apps/api/src/**/*.controller.ts`: the path of `@Controller` and `@Get`, and the method.
2. Finds every read of the web app: a call of `get`, `getPage` or `Api.get` from `core/api.ts`, with its address and the type it gives the screen.
3. Matches the address to a route, as Nest would: a literal word wins over a parameter.
4. Asks the TypeScript compiler, in strict mode, whether the answer of the route, as it arrives after JSON (a `Date` becomes a string), can be given to the type of the read.

The web app never imports code of the server; only the check sees both.

## What fails it

| Message | What to do |
|---|---|
| `answer.x: the server does not send it` | the field was renamed or dropped on one side: rename it on the other |
| `answer.x: the server sends null, the web app expects …` | the server may send nothing there: let the web type say `\| null` and show the gap on the screen |
| `the server types it loosely as …` or `… as any` | the server answers an untyped row (`db.query` without a type, `lists.page` without `T`): give the row its exact type |
| `no GET route of the server answers '…'` | the address is wrong, or the route is not a GET |
| `the check cannot tell which address this read asks` | build the address in the read, from a string, a template, a constant or a `computed` of one |
| `give the read of '…' the type it shows` | the read has no type (`unknown`, `any`) |

The server is right, unless its type is only too loose: then the server's type is made exact. Never pass the check with `as` or `any`.

## Adding an answer

Nothing to register: a new read is checked by itself once it is written as `get<T>(() => ({ url: '…' }))`, `getPage<T>(…)` or `api.get<T>('…')`. A read the check cannot match to a route fails it.

Out of the check: bodies of writes, answers of MCP tools and of the chat model, and answers while the app runs.
