# Integrations: files from brokers and banks

An integration reads the files of one broker or bank and gives them back as JSON in one format. It lives in `integrations/<broker>/` and reaches the app with the next version. Nothing is downloaded while the app runs.

```
integrations/
  kit/            the format (format.ts) and helpers for reading (read.ts)
  bossa/
    index.ts      the integration: its id, kinds of files, detect and parse
    *.ts          the parsers
    pl.json       texts of the import screen, in Polish
    en.json       the same in English; words of the bank's site and file stay Polish, in quotes
    README.md     where to get each file and what is odd in it
    examples/     invented files, `<kind>*.csv` or `.xlsx`, each with the expected JSON beside it
  index.ts        the list
```

## What a parser gets and gives

- It gets a file already read: its name and sheets of cells (`ReadFile`). Reading CSV, XLSX and Windows-1250 is the app's job.
- It gives `Parsed`, plain JSON:

```json
{
  "account": { "number": null, "currency": "PLN" },
  "assets": { "PLPKN0000018": { "name": "FOREST", "isin": "PLPKN0000018" } },
  "operations": [
    {
      "type": "buy",
      "date": "2026-03-02T09:15:00",
      "changes": [
        { "asset": "PLPKN0000018", "amount": 10 },
        { "currency": "PLN", "amount": -1004.0 }
      ],
      "price": 100.0,
      "fee": 4.0,
      "ref": "123",
      "source": "2",
      "label": "K"
    },
    {
      "type": "dividend",
      "date": "2026-06-10",
      "about": "PLPKN0000018",
      "changes": [{ "currency": "PLN", "amount": 81.0 }],
      "tax": 19.0,
      "ref": "124",
      "source": "3",
      "label": "Dywidenda"
    }
  ],
  "balances": [{ "date": "2026-06-30", "currency": "PLN", "amount": 1250.0 }],
  "unrecognized": [{ "source": "7", "text": "Korekta" }]
}
```

- `changes` say what came (+) and went (−): money of a currency or units of an asset. Their sum is the state of the account, so the app compares it with `balances`.
- `fee` and `tax` are parts of the money already in `changes`, never signed. An operation the file books in a row of its own (`fee`, `tax`) is an operation of its own.
- `date` without a time means the file has only days. The same trade from another file of the broker, with a time, then wins.
- `ref` must be the same for the same row in every export: the broker's number, or `rowRefs()` from the kit. The app uses it to tell duplicates.
- `party` says who is on the other side of an operation of a bank account.
- A bank file with several accounts lists them in `accounts`, and `on` of an operation is the key of one. `balance` is what was left after the operation.
- Rows left out on purpose are counted in `skipped`: `pending`, `rejected` or `repeated`.
- For bank statements `findTable` and `statement` of the kit do the common part: finding the header, tidying cells, refs and unreadable rows.
- `source` is the row in the file (`12`, or `Sheet!12`), `label` the kind in the words of the file.
- A row that is not understood goes to `unrecognized`. Never guess and never drop it silently.
- The same format holds bank accounts (`income`, `expense`), loans and currency exchange (`exchange` with two changes of money).

The parser does not count profit, does not look for prices, does not know duplicates and does not write anything. All that is shared code of the app (`apps/api/src/imports/`).

## Several kinds of files

One integration may read a few kinds (Bossa has two). Each has its own `detect` (0 to 1) and `parse`, and a `target`: a brokerage account (`broker`), a bank account (`bank`) or a loan (`loan`). Pekao has one of each of the last two. They work alone and together, in any order, on one account.

## Safety

- A parser imports only its own files and `../kit/index.js`. No network, disk, database, environment, other packages or code made from text. `integrations.spec.ts` checks every file for that.
- `checkParsed` checks the JSON before anything is saved: dates, numbers, signs, refs, assets.
- A file never says for sure what kind of account it is (regular, IKE, IKZE), so the app asks the person.

## Adding one

1. Copy a folder such as `integrations/bossa/`, change the id and add it to `integrations/index.ts`. A new broker also needs a line in `apps/api/src/investments/brokers.ts`.
2. Put an invented example of each kind in `examples/`. No real people, account numbers or amounts from someone's file.
3. Run `npm test`. The first run writes the expected JSON beside the example. Read it line by line, then commit it.
4. Set `checked` to who read the layout from a real file and when: `{ by: 'us', month: '2026-12' }`, `by: 'others'` for authors of other open projects (with links in the README), or `null` while it follows descriptions. The screen says which. `looks` in `pl.json` and `en.json` tells how to recognise the file.
5. Write in the README where to click to get the file and what is unusual in it.

Interactive Brokers still has the older kind of adapter in `apps/api/src/imports/adapters/ibkr/`.
