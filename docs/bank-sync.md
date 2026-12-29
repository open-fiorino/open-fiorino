# Transactions straight from a bank

A person can connect their own bank accounts through [Enable Banking](https://enablebanking.com) and fetch transactions and balances every day or with a click, instead of uploading files. It only reads: no part of it can order a payment. Files and the mailbox work as before, beside it.

> Checked against a pretended provider made from the [documentation of the API](https://enablebanking.com/docs/api/reference/). No real bank was tried yet, so after the first fetch compare a few transactions and the balance with the bank.

## What is needed

| What | Why |
|---|---|
| `OPENFIORINO_SECRET_KEY` | it seals the person's key; without it the option says why it is off |
| `PUBLIC_URL` with HTTPS | the bank sends the person back to it. It need not be open to the internet: only the browser of the person goes there, so an address inside a VPN such as Tailscale is enough |
| an own application at Enable Banking | its restricted mode reads only accounts linked in its panel beforehand, for individual, non-commercial use ([linked accounts](https://enablebanking.com/docs/api/linked-accounts/)). Check its terms and any cost when you sign up |

Everyone at home has a key of their own, like a mailbox: the restricted mode is for one's own accounts. Nobody else at home sees the connection; the transactions are seen like any others on their account.

## Setting it up

1. Import, "Połącz z bankiem" (first and marked "Polecane" when the two settings above are ready and Saving is on; otherwise after the banks, without the mark). Copy the return address shown there: `PUBLIC_URL` followed by `/import/bank`.
2. Sign in at [enablebanking.com](https://enablebanking.com/sign-in/) and open [API applications](https://enablebanking.com/cp/applications). Add an application for **Production**.
3. Let the browser generate the key. Paste the return address into the redirect URLs, exactly as shown. The form also asks for a description, an e-mail for data protection and addresses of a privacy policy and terms; the restricted mode does not check them.
4. **Register**. The browser downloads the private key, a file named after the Application ID, such as `aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.pem`.
5. At the new application pick **Activate by linking accounts** and link your accounts at each bank. Only these are ever given.
6. Back in OpenFiorino drop the file, tick the consent and save. The key is checked with Enable Banking at that moment, not earlier.
7. Pick the bank, agree on its page, and say where the transactions of each account go. An account with the same number is proposed; others become new accounts or are left out.

Linking accounts at Enable Banking (5) and the consent for the app (7) are two different things, and both are needed.

## Fetching

- The first fetch takes the longest history the bank gives, right after the consent: many banks give all of it only for about an hour, later the last 90 days.
- Each next one asks from 10 days before the last, as card payments are booked late. After a longer break it asks from there too, or for as much as the bank still has.
- Only booked transactions are saved. Pending ones change or disappear, so they come once they are booked.
- Everything of an account is read before anything is saved. An error leaves the account as it was.
- The balance is the booked one when the bank gives it, else the one available, which counts blockades and credit.
- Transactions go the way of a file: the same categories, rules, own transfers and rules of hiding. A fetch that brought something is on the list of uploads and can be undone there.
- When the person clicks, the bank gets the address and the kind of their browser, as [it asks for](https://enablebanking.com/docs/faq): such fetches are not counted into its daily limit.

## Every day

- A connection fetches by itself once a day, a day after the last time; "Pobieraj codziennie" on its card turns it off. "Pobierz teraz" always works and moves the next time by a day too.
- The server looks every 15 minutes for connections whose time has come. Without the person there the bank is not told that somebody is, so its limit counts; it is often four times a day.
- After a failure it tries again after 1, 3 and 8 hours, then once a day; after a limit of the bank not sooner than in 6 hours. An ended consent is not tried again until it is renewed.
- It stops while the person's access is withdrawn or their role may not add files, and leaves out an account they may no longer add to.
- There is a reminder ([reminders.md](reminders.md)) from 7 days before the end of the consent until it is renewed, and after 3 days without a good fetch. Accounts that fetch by themselves are left out of the reminder about old statements.

## The same payment from a file and from the bank

A file and the bank describe a payment in different words, so the usual fingerprint does not find it ([bank-statements.md](bank-statements.md#duplicates)). Rows are matched one to one (`bank/match.ts`):

1. by the number the bank gave the transaction,
2. by the same text,
3. between a file and the bank, by the account, the day and the amount; the day of booking counts when the day of the operation fits nothing.

Two equal payments of a day stay two. A row found in a file gets the number of the bank, so the next fetch knows it for sure. A row a person removed does not come back from either side. One typed by hand is never matched: it is marked as a possible duplicate.

## The end of a consent

A consent lasts as long as the bank allows, at most 180 days. "Odnów zgodę" leads to the bank again; the accounts stay joined and the missing days are fetched at once.

| Message | What to do |
|---|---|
| The consent no longer works | renew it |
| The bank allows no more fetches | wait about 6 hours |
| The bank answered with an error | try later; the panel of Enable Banking has a log of questions |
| Enable Banking does not accept the key | check the Application ID and the file, or add a new key |
| The return address is missing | paste it at the application, exactly as shown |
| The application waits to be activated, or the bank gave no accounts | link the accounts in the panel |

Disconnecting a bank ends its session at Enable Banking. Removing the key does so for every bank and deletes the key. Transactions stay.

## In the code

- `bank-sync/source.ts`: the abstract `BankSource`; `enable-banking.ts` is its only real version. Another provider is another class.
- `bank-sync/engine.ts`: what the provider gives turned into a statement, and the time of the next fetch, without a network or a clock.
- `testing/enable-banking-server.ts`: the pretended provider for tests, used with `FAKE_BANKS`.
- The return from the bank is a screen, not a route of the API: the session cookie is strict and does not come with a jump from another site. `state` is a random value that works once, for 30 minutes and for the person who left (`auth/steps.ts`).
