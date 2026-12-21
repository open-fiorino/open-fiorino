# Load tests

Is the app still fast when many homes share one server? Two commands answer it on invented data, in a database of their own whose name must end with `_load`.

```bash
npm run db && npm run build
npm run load:seed -- 10000                      # makes the homes: about 5 minutes and 12 GB of disk
npm run load:visit -- --people 10 --seconds 30  # ten people at once open screens without a pause
```

- `LOAD_DATABASE_URL` points to another Postgres, `LOAD_PORT` picks the port (4480).
- The user of the database must be a superuser, because foreign keys are not checked while copying; they are afterwards.
- The small numbers of Postgres in `compose.yml` are for one home. For thousands give it at least `shared_buffers=2GB`.
- To look around, start the app on that database and sign in as `home17-rodzina@load.example.com` with the password `correct-horse`.

## Measured in December 2026

10,000 homes with 16,506 people, 24 million transactions and 3 million trades, on a computer with 24 threads, Postgres with `shared_buffers=2GB`, one process of the app. The second row of each pair is after the work described in [architecture.md](architecture.md#speed-with-many-homes).

| People at once | | Half of the screens under | 95% under | Screens a second |
|---|---|---|---|---|
| 1 | before | 170 ms | 641 ms | 2 |
| | after | 18 ms | 39 ms | 27 |
| 10 | before | 955 ms | 1,622 ms | 6 |
| | after | 37 ms | 87 ms | 41 |
| 50 | before | 4,761 ms | 10,411 ms | 6 |
| | after | 40 ms | 147 ms | 39 |

With the present envelopes a home's whole year is counted at once; on the same data half of the visits to Envelopes take under 22 ms and to Budget under 50 ms with one person at once, 71 and 109 ms with ten.

"At once" is without any pause between screens, so 50 of them are many more real people. The limit is the one process of the app, not the database. The first visit of a home on a day works out its badges for about 0.1 s; at most two homes do it at once, so with many people the news of badges come late, but no screen waits for them.

## What is in it

`homes.mts` makes three homes through the API, like a person would: one person; two adults with a business; two adults, a child and a business. Each has 24 months of statements, envelopes, jars, regular payments, three brokerage accounts with four years of trades, taxes, two loans, badges, reminders and a conversation. One home hides an account and purchases from another adult. `clone.mjs` copies them in SQL: ids move by a step found from the foreign keys, small purchases differ, statements lie on the disk month by month as they would come.

A new table is copied by itself. When the script cannot tell to which home its rows belong, or finds a column with ids and no foreign key, it stops and says where to name it. `e2e/load-seed.spec.ts` copies 20 homes in every check.

`visit.mjs` opens the screens of `screens.json`; add new requests of a screen there. The first screen of every person is the dashboard, and the first one of a day also works out badges.
