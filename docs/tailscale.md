# Tailscale beside the app

[Tailscale](https://tailscale.com) is a private network of your own devices. With it the app is at an HTTPS address such as `https://openfiorino.<network>.ts.net`, on your phone and laptop also outside home, and for nobody else. No port of your router opens and no proxy is needed.

`compose.yml` has the [official container](https://tailscale.com/kb/1282/docker) beside the app, off until you turn it on. It needs a free Tailscale account, and the Tailscale app on each device that opens OpenFiorino.

## In the Tailscale console, once

In the [admin console](https://login.tailscale.com/admin):

1. **DNS:** turn on [MagicDNS](https://tailscale.com/kb/1081/magicdns), then **Enable HTTPS** under "HTTPS Certificates" ([how](https://tailscale.com/kb/1153/enabling-https)). The name of the machine and the name of your network then go into public logs of certificates, so do not put anything private in `TAILSCALE_NAME`.
2. **Machines**, after the sign-in below: in the menu of the machine `openfiorino` pick **Disable key expiry**. Otherwise its key ends after 180 days by default and the app is unreachable until you sign in again ([key expiry](https://tailscale.com/kb/1028/key-expiry)).

## Turn it on

1. Add to `.env` beside `compose.yml`:

   ```bash
   COMPOSE_PROFILES=tailscale
   ```

2. `docker compose up -d`. The image `tailscale/tailscale` is downloaded once; it takes about 25 MB of memory.
3. Sign in: `docker compose logs tailscale` shows a link (`To authenticate, visit: https://login.tailscale.com/a/…`). Open it and add the machine to your network. The container waits for it for 24 hours.

   Instead of the link you may put a key from the console ([auth keys](https://tailscale.com/kb/1085/auth-keys)) in `TAILSCALE_AUTHKEY`. It is used only at the first start; you can remove it afterwards.

4. Find the address: `docker compose exec tailscale tailscale serve status` shows it in full, such as `https://openfiorino.tail1234.ts.net`. The first visit may take up to a minute while the certificate is made.
5. Tell the app where it is, in `.env`, and `docker compose up -d` again:

   ```bash
   PUBLIC_URL=https://openfiorino.tail1234.ts.net
   TRUST_PROXY=1
   ```

   `PUBLIC_URL` makes links of the `openfiorino` command and passkeys work at that address. `TRUST_PROXY=1` lets the limits of sign-in see each device, not only the Tailscale container. Passkeys made at another address do not work at the new one ([sign-in.md](sign-in.md)).

   Keep `OPENFIORINO_BIND=127.0.0.1` with `TRUST_PROXY=1`: with `0.0.0.0` a device at home that opens the port directly can fake its address in `X-Forwarded-For` and slip past the limits of sign-in.

6. An AI agent connects at the address of the app followed by `/api/mcp`, such as `https://openfiorino.tail1234.ts.net/api/mcp` ([mcp.md](mcp.md)).

The machine keeps its name and its place in your network in the volume `tailscale`: after `docker compose up -d`, an update and a restart you do not sign in again. `docker compose down -v` deletes it with the data of the app.

Other settings in `.env`: `TAILSCALE_NAME` (the name of the machine, `openfiorino`) and `TAILSCALE_VERSION` (the image, `stable`). You may change the name at any time: after `docker compose up -d` the machine and its address are renamed without a new sign-in. Then set `PUBLIC_URL` to the new address too.

## Turn it off

1. Remove `tailscale` from `COMPOSE_PROFILES` in `.env`.
2. `docker compose rm -sf tailscale`. Without it the container keeps running and the address stays open, with Funnel to the whole internet: Compose leaves a service of a profile that is no longer on alone.
3. Set `PUBLIC_URL` back to the address you use now, then `docker compose up -d`.

Check: `docker compose ps --all` does not list `tailscale`.

To forget the machine remove it in the console and the volume with `docker volume rm openfiorino_tailscale`.

To close only Funnel and keep the private address: `TAILSCALE_FUNNEL=false` in `.env`, then `docker compose up -d`.

## Funnel: open to the internet

[Funnel](https://tailscale.com/kb/1223/funnel) makes the same address reachable by anybody on the internet, without Tailscale. The app holds the finances of a household, so it is off. To turn it on:

1. In the console, in the policy file (**Access controls**), give the machine the attribute `funnel`:

   ```json
   "nodeAttrs": [{ "target": ["autogroup:member"], "attr": ["funnel"] }]
   ```

2. `TAILSCALE_FUNNEL=true` in `.env`, then `docker compose up -d`.

Then the sign-in screen of the app is open to everyone: keep `SIGNUP=first` or `closed`, use long passwords or passkeys, and turn on two-step sign-in. What changes: [SECURITY.md](../SECURITY.md#what-leaves-the-server).

## When something does not work

| What | What to do |
|---|---|
| No link in the log | `docker compose ps`: is `tailscale` running? Without `COMPOSE_PROFILES=tailscale` in `.env` it is not started. |
| The link changed | The container restarted; use the newest link in the log. |
| The address does not open | The device must have the Tailscale app on and be signed in to the same network. `docker compose exec tailscale tailscale status` should show it. |
| A warning about the certificate, or no HTTPS | MagicDNS and HTTPS must be on in the console (above); then `docker compose restart tailscale`. |
| The address stops working after a few months | Key expiry is on for the machine: sign in by the link in the log and disable key expiry. |
| Passkeys or links of the `openfiorino` command lead elsewhere | `PUBLIC_URL` still names the old address, for example after a change of `TAILSCALE_NAME`. |
| A second machine `openfiorino-1` appeared | The volume `tailscale` was deleted; remove the old machine in the console. |

How Serve works: [tailscale serve](https://tailscale.com/kb/1312/serve). The variables of the container: [Docker](https://tailscale.com/kb/1282/docker).
