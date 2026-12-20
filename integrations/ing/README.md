# ING

Layout confirmed by [actual-importer](https://github.com/szymonprz/actual-importer), corrected for the present export in December 2026. Not checked by us. The name of the button in the bank is not known.

- CSV `;`, Windows-1250, about 18 lines above the header, a note at the end.
- The number of an account stands under `Wybrane rachunki:`. With several accounts the column `Konto` names the one of each operation; each account is saved on its own.
- Three columns are called `Waluta`: each belongs to the amount before it.
- Quotes inside a name are not doubled. The app's reader of CSV copes with it.
- A blockade has no amount of its own and is left out.
- The balance is in some variants only.
