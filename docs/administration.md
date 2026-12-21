# Administration of the server

The app has a command for whoever runs the server. It needs no mail and no outside service, and it works beside the running app:

```bash
docker compose exec app bilans help
docker compose exec app bilans accounts
```

From the code: `npm run -s bilans -- accounts`, after `npm run build`.

| Command | What it does |
|---|---|
| `bilans accounts` | lists accounts: id, e-mail, name, home, role, two-step sign-in, withdrawn access, last use of a session; `--json` for scripts |
| `bilans two-factor off <e-mail>` | turns off two-step sign-in and deletes the backup codes; the password and sessions stay |
| `bilans <command> --help` | says more about one of them |

- Before anything that takes something away the command names the account and asks. `--yes` skips the question; without a terminal, as in a script, it is required.
- The result goes to standard output, the log and errors to standard error. The code at the end is 0 when it worked, 1 when it did not, 2 when the command was typed wrong.
- A change is noted on standard error in the same words as in the log of the server, with the id of the person. `docker compose logs` shows only the server, not what ran through `exec`.
- Commands change data only through the services of the app. They never change the shape of the database: with one of another version they stop and say so.
- No command prints a password, a hash, a key or a code.

## In the code

Commands are in `apps/api/src/cli`. A new one is a `Command` (its name, values, options, help and `run`) added to the list in `main.ts`. `CliModule` holds only the database and accounts, so nothing fetches prices or reads mail while a command runs. What it does to an account belongs to `auth/administration.ts`, which no route uses.
