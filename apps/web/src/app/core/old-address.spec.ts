import { currentAddress } from './old-address';

describe('currentAddress', () => {
  it('leads an old address to the same screen', () => {
    expect(currentAddress(['inwestycje', 'aktywa', '12'], { konto: '3' })).toBe(
      '/investments/assets/12?account=3',
    );
    expect(currentAddress(['inwestycje', 'rachunki'], {})).toBe('/investments/accounts');
    expect(currentAddress(['rachunki', 'saldo'], {})).toBe('/bills');
    expect(currentAddress(['budzet', 'przeplywy'], { miesiac: '2026-01' })).toBe('/budget?month=2026-01');
    expect(currentAddress(['inwestycje', 'sklad'], { konto: '3' })).toBe(
      '/investments/assets?view=mix&account=3',
    );
    expect(currentAddress(['ustawienia', 'oszczedzanie'], { metoda: '503020' })).toBe(
      '/savings?method=503020',
    );
    expect(currentAddress(['skarbonki'], {})).toBe('/savings/jars');
    expect(currentAddress(['zaproszenie', 'a/b'], {})).toBe('/invite/a%2Fb');
  });

  it('renames parameters and their values, and leaves what people typed', () => {
    expect(currentAddress(['kredyty', '4'], { widok: 'harmonogram' })).toBe('/loans/4?view=schedule');
    expect(currentAddress(['zapytaj'], { pytanie: 'ile na kino?' })).toBe('/ask?question=ile+na+kino%3F');
    expect(currentAddress(['transakcje'], { q: 'mapa' })).toBe('/transactions?q=mapa');
  });

  it('says that anything else is not there, never leads outside', () => {
    expect(currentAddress(['nothing'], {})).toBe('/not-found');
    expect(currentAddress(['constructor'], {})).toBe('/not-found');
    expect(currentAddress([], {})).toBe('/');
  });
});
