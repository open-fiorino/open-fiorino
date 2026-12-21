# Signing in

## Two-step sign-in

- It is turned on in Settings. The browser draws the QR code; the key goes to no outside service.
- The code is TOTP (RFC 6238): SHA-1, 6 digits, 30 seconds. Any code app works, such as Aegis, Google Authenticator or 1Password.
- Turning it on needs the password and a code from the app. The server gives the key only before that; later it is neither in the API nor in the export.
- Settings then show 10 backup codes once. The database holds only their hashes. Each works once.
- Signing in: the password first, then the code. The password alone opens no session.
- A code from the app works once: the server remembers the last time step used. It also accepts one step earlier and later, for a phone clock that is off.
- Five wrong codes in a row block checking for that account for a minute, as with the password.
- Turning it off needs the password and a code (from the app or a backup one).

### Access restored by the administrator

Someone without the phone and backup codes asks the administrator of the server, who turns two-step sign-in off ([administration.md](administration.md)):

```bash
docker compose exec app bilans two-factor off ola@example.com
```

The person signs in with the password alone and can turn it on again. Old backup codes are deleted; open sessions stay.

## A forgotten password

The app sends no mail. The administrator of the server makes a one-time link with `bilans link <e-mail>` and sends it, and the person sets a new password on its page ([administration.md](administration.md#one-time-links)).

## Devices

- Settings show open sessions: browser and system (from `User-Agent`) the time of signing in and of the last use, saved at most once an hour. One unused for 14 days ends.
- Each can be closed on its own. "Sign out everywhere" closes all, this one included. A box, ticked by default, also ends the MCP tokens; the same box is beside a change of password.

## E-mail address

- Changing it needs the password. An address taken by another account, regardless of case, is refused.
