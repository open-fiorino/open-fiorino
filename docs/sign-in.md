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

Someone without the phone and backup codes asks the administrator of the server, who turns two-step sign-in off in the database (put in the address):

```bash
docker compose exec -T db psql -U bilans bilans -c \
  "UPDATE users SET totp_secret = NULL, totp_pending_secret = NULL, totp_last_step = NULL WHERE lower(email) = lower('ola@example.com')"
```

`UPDATE 1` means it worked. The person signs in with the password alone and can turn it on again; old backup codes stop working.

## Devices

- Settings show open sessions: browser and system (from `User-Agent`) the time of signing in and of the last use, saved at most once an hour. One unused for 14 days ends.
- Each can be closed on its own. "Sign out everywhere" closes all, this one included. A box, ticked by default, also ends the MCP tokens; the same box is beside a change of password.

## E-mail address

- Changing it needs the password. An address taken by another account, regardless of case, is refused.
