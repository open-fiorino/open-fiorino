# Running from an image

The app is one image and one PostgreSQL 18 database. The image holds everything it needs, so the machine that runs it needs neither the code nor Node.

## Making it

```bash
npm run image      # openfiorino:<version of package.json>
```

It refuses when something is not committed and when the version is already made from another commit, so a version always means the same code. The standard labels of the image tell both, and so does the app:

```bash
docker image inspect --format '{{json .Config.Labels}}' openfiorino:0.1.0
docker run --rm openfiorino:0.1.0 openfiorino version
```

Published versions are in the [registry of the repository](https://github.com/open-fiorino/open-fiorino/pkgs/container/openfiorino), for amd64 and arm64. In the `compose.yml` below write `ghcr.io/open-fiorino/openfiorino:0.1.0` as the image; then nothing has to be built.

To move the image to another machine without a registry: `docker save openfiorino:0.1.0 | ssh nas docker load`.

## Running it

In an empty folder make `compose.yml`:

```yaml
name: openfiorino
services:
  app:
    image: openfiorino:0.1.0
    restart: unless-stopped
    depends_on:
      db:
        condition: service_healthy
    env_file: .env
    environment:
      DATABASE_URL: postgres://openfiorino:${POSTGRES_PASSWORD}@db:5432/openfiorino
    ports: ['127.0.0.1:4400:4400']
    read_only: true
    cap_drop: [ALL]
    security_opt: ['no-new-privileges:true']
    mem_limit: 800m
    volumes: ['backups:/backups']
  db:
    image: postgres:18-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: openfiorino
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
      POSTGRES_DB: openfiorino
    volumes: ['db:/var/lib/postgresql']
    healthcheck:
      test: ['CMD', 'pg_isready', '-U', 'openfiorino', '-h', '127.0.0.1']
      interval: 5s
      retries: 30
volumes:
  db:
  backups:
```

and `.env` beside it:

```bash
POSTGRES_PASSWORD=<letters and digits, chosen once>
PUBLIC_URL=http://localhost:4400
```

Then `docker compose up -d` and open the address. The first account closes sign-up for others.

## Settings

All of them are variables of the environment. [.env.example](../.env.example) describes those people change: who may sign up and how they sign in, the provider, the chat, the mailbox, outside rates. A line there may be left out or empty for its default, apart from `SIGN_IN_METHODS`, which may not be empty. `OPENFIORINO_BIND`, `OPENFIORINO_PORT` and `POSTGRES_PASSWORD` there belong to the `compose.yml` of the code, not to the app.

| Only for the image | Meaning |
|---|---|
| `DATABASE_URL` | the database: `postgres://<user>:<password>@<host>:<port>/<name>`; characters such as `@` or `/` in the password have to be percent-encoded |
| `PORT`, `HOST` | where the app listens inside the container: 4400 on every address |
| `OPENFIORINO_SECRET_KEY_FILE` | a file with the key instead of `OPENFIORINO_SECRET_KEY`, for Docker secrets |
| `PRICE_API_KEY_FILE` | the same for `PRICE_API_KEY` |
| `NODE_OPTIONS` | memory of Node; the image gives it 256 MB |
| `BACKUP_DIR` | the folder of the daily copies: `/backups` in the image, for a volume; empty or not writable means no copies |
| `NODE_EXTRA_CA_CERTS` | certificates of an authority at home, for a provider of sign-in |
| `OPENFIORINO_COMMIT` | set in the image for `openfiorino version`; leave it |

A setting that cannot work stops the start with one sentence in `docker compose logs app`.

## Port, health and commands

- The container listens on 4400 with plain HTTP. HTTPS belongs to a proxy in front of it; then set `TRUST_PROXY` ([SECURITY.md](../SECURITY.md)).
- `GET /api/health` answers `{"ok":true}` when the app and the database work, and says nothing about the version. The image checks it by itself every 30 seconds.
- Nothing is written in the container but the copies of the database in `/backups`, so its file system may be read-only. Give `/backups` a volume of its own; without it the app makes no copies and says so once ([administration.md](administration.md#copies-made-by-the-app)).
- The commands of the administrator run beside the app: `docker compose exec app openfiorino help` ([administration.md](administration.md)).

## Updating

1. Put the new version in `compose.yml` and run `docker compose up -d`.
2. Before migrations change the database the app copies it into `/backups`; when that copy fails it does not start and changes nothing. `docker compose logs app` names the copy and the migrations.
3. The app brings the database up to date before it starts to listen.

A `compose.yml` without the volume `backups` gets no copy: make one by hand first, `docker compose exec -T app openfiorino backup > before.dump`.

An installation from before the name OpenFiorino moves differently: [administration.md](administration.md#moving-from-bilans).

Migrations go only forward. An older app refuses a newer database and changes nothing in it. To go back, put the earlier version in `compose.yml` and restore the copy made before the update (`openfiorino backups` names it):

```bash
docker compose stop app
docker compose run --rm app openfiorino restore <name> --yes    # or: run --rm -T app openfiorino restore --yes < before.dump
docker compose up -d
```

A migration that fails leaves the database as it was before that migration, and the app does not start.

## What may change between versions

The version is `major.minor.patch`. While it begins with 0, a new middle number may change any of this.

| Number | What it may bring |
|---|---|
| patch | corrections; nothing to do |
| minor | new screens, settings with defaults, migrations |
| major | a setting removed or with another meaning, another version of PostgreSQL, another port; what to do is written in the message of the version tag |

Kept within a major version: names of settings, the port, the address of health, the commands and their codes at the end, and that a copy made by an earlier version can be restored.
