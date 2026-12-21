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
| `bilans link <e-mail>` | prints a one-time link with which the person sets a new password |
| `bilans add-account <e-mail> --name <name>` | makes an account with a home of its own, whatever `SIGNUP` says, and prints its first link |
| `bilans two-factor off <e-mail>` | turns off two-step sign-in and deletes the backup codes; the password and sessions stay |
| `bilans <command> --help` | says more about one of them |

- Before anything that takes something away the command names the account and asks. `--yes` skips the question; without a terminal, as in a script, it is required.
- The result goes to standard output, the log and errors to standard error. The code at the end is 0 when it worked, 1 when it did not, 2 when the command was typed wrong.
- A change is noted on standard error in the same words as in the log of the server, with the id of the person. `docker compose logs` shows only the server, not what ran through `exec`.
- Commands change data only through the services of the app. They never change the shape of the database: with one of another version they stop and say so.
- No command prints a password, a hash, a key or a code.

## One-time links

- A link works once and for an hour; a new one for the same person ends the earlier. Send it the way you trust: whoever opens it first may set the password. Opening the page does not use it, so a preview in a messenger does no harm.
- The page shows only a masked e-mail. With two-step sign-in on it also asks for a code; without the phone and the backup codes turn it off first.
- Setting the password signs the person in and ends all their other sessions and MCP tokens.
- An account without access in its home gets no link: the administrator of the home gives access back on the Household screen.
- An added account has no password until its link is used. To let someone into an existing home, invite them from Household instead.
- Links begin with `PUBLIC_URL`, the address people open the app at, such as `https://bilans.example.com`. Without it they lead to `http://localhost`, which works only on the server itself. Invitations take the address from the browser and do not need it.

## In the code

Commands are in `apps/api/src/cli`. A new one is a `Command` (its name, values, options, help and `run`) added to the list in `main.ts`. `CliModule` holds only the database and accounts, so nothing fetches prices or reads mail while a command runs. What it does to an account belongs to `auth/administration.ts`, which no route uses.
