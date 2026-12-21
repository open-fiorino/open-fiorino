# Signing in

## Ways of signing in

`SIGN_IN_METHODS` lists the ways this server allows, separated by commas. Screens show only those, and the server refuses the others also when somebody calls it directly.

| Name | What it is | Needs |
|---|---|---|
| `password` | e-mail and password, with two-step sign-in for those who want it | nothing; on by default |
| `passkey` | a fingerprint, a face or a PIN of a phone, a computer or a hardware key | `PUBLIC_URL` with HTTPS and a domain, or `localhost` |

To switch one off safely:

1. `docker compose run --rm app bilans accounts` shows the ways of each account.
2. Ask the people who have only that one to add another in Your account.
3. Change `SIGN_IN_METHODS` and start the app. It does not start when somebody would be left without any way, and its log names the accounts by id. `SIGN_IN_CUT_OFF=allow` starts it anyway, for accounts nobody uses, with a warning in the log each time.

An account that never had a way, waiting for its first link, stops nothing. A person cannot remove their last way that is on.

## Confirm it is you

- Changing the password or the e-mail, two-step sign-in on and off, a new MCP token, removing the account, moving to another home and a new role for a child ask for a confirmation in one window: the password or a passkey.
- It lasts 5 minutes and belongs to one session, so another device needs its own. Signing in counts as one. An MCP token can neither give nor use it.
- Five wrong passwords in a row block it for a minute; refused passkeys count to the limit of the address.
- An account without a password asks the administrator of the server for a one-time link.

## Passkeys

- Switch them on with `SIGN_IN_METHODS=password,passkey`. People add them in Your account, "Sposoby logowania"; each has a name, the day it was added and the last use. The same window sets or removes the password.
- Signing in asks for no e-mail: the device shows the passkeys it has for this address. It always checks the finger, the face or the PIN, so a passkey stands for both steps and no code follows.
- A new account, an invitation to a home or to the app and a one-time link offer a passkey first and a password beside it. The account and its passkey are made together: giving up in the browser leaves no account and does not use up the link. After such a start the app suggests once to add a second way.
- A passkey belongs to the host in `PUBLIC_URL`. At another address of the same server, such as its IP, the screen gives the right one instead of the button. After a change of the host old passkeys do not work, and the app does not start when somebody has nothing else: let people add a password first.
- A lost device: sign in another way and remove its passkey. Without another way ask the administrator of the server for a one-time link.
- The server keeps the public part of a key, its count of signatures and its name. The private part never leaves the device.

## Two-step sign-in

- It is turned on in Settings. The browser draws the QR code; the key goes to no outside service.
- The code is TOTP (RFC 6238): SHA-1, 6 digits, 30 seconds. Any code app works, such as Aegis, Google Authenticator or 1Password.
- Turning it on needs a confirmation and a code from the app. The server gives the key only before that; later it is neither in the API nor in the export.
- Settings then show 10 backup codes once. The database holds only their hashes. Each works once.
- Signing in: the password first, then the code. The password alone opens no session.
- A code from the app works once: the server remembers the last time step used. It also accepts one step earlier and later, for a phone clock that is off.
- Five wrong codes in a row block checking for that account for a minute, as with the password.
- Turning it off needs a confirmation and a code (from the app or a backup one).

### Access restored by the administrator

Someone without the phone and backup codes asks the administrator of the server, who turns two-step sign-in off ([administration.md](administration.md)):

```bash
docker compose exec app bilans two-factor off ola@example.com
```

The person signs in with the password alone and can turn it on again. Old backup codes are deleted; open sessions stay.

## A forgotten password

The app sends no mail. The administrator of the server makes a one-time link with `bilans link <e-mail>` and sends it, and the person sets a new password or adds a passkey on its page ([administration.md](administration.md#one-time-links)).

## Devices

- Settings show open sessions: browser and system (from `User-Agent`) the time of signing in and of the last use, saved at most once an hour. One unused for 14 days ends.
- Each can be closed on its own. "Sign out everywhere" closes all, this one included. A box, ticked by default, also ends the MCP tokens; the same box is beside a change of password.

## E-mail address

- Changing it needs a confirmation. An address taken by another account, regardless of case, is refused.
