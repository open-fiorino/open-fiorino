# History of a loan

The list of operations of a loan as one Polish bank exports it. Checked on a real file; the file does not say which bank it is.

1. In internet banking open the loan and its list of operations.
2. Pick the whole period and download the CSV.

- Layout: `Data księgowania;Typ operacji;Wartość;Kapitał do spłaty`, the newest first, amounts with spaces and `PLN`.
- `WYPŁATA KREDYTU` is a tranche (`payout`), `SPŁATA RATY` an installment, `SPŁATA PROWIZJI/UBEZPIECZENIA` a fee the bank added to the principal (`fee`, with no money moved).
- What is left to repay after each row goes to `balances`, in the order of the operations.
- The parts of an installment (principal and interest) are not in the file.
