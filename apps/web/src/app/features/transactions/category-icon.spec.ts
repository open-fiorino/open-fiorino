import { categoryIcon } from './category-icon';

describe('categoryIcon', () => {
  it('knows the categories the app starts with', () => {
    const names = [
      'Jedzenie i zakupy',
      'Restauracje',
      'Transport',
      'Mieszkanie i rachunki',
      'Zdrowie',
      'Rozrywka',
      'Subskrypcje',
      'Ubrania',
      'Dzieci',
      'Prezenty',
      'Wynagrodzenie',
      'Inne',
    ];
    expect(names.map(categoryIcon)).toEqual([
      'shopping',
      'food',
      'transport',
      'home',
      'health',
      'fun',
      'fun',
      'clothes',
      'children',
      'gift',
      'earnings',
      'other',
    ]);
  });

  it('looks at beginnings of words, not at letters inside them', () => {
    expect(categoryIcon('Nasz pies')).toBe('pets');
    expect(categoryIcon('Opiesek')).toBe('other');
    expect(categoryIcon('')).toBe('other');
  });
});
