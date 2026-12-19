export interface Question {
  q: string;
  a: string;
}

/** Questions and answers of the help; they say what the app does today, so change them with it. */
export const HELP: Question[] = [
  {
    q: 'Czy Bilans ma dostęp do mojego konta w banku?',
    a: 'Nie. Bilans nie zna haseł do banku i nie zleca przelewów. Dane pochodzą z plików wgranych w Imporcie, z wpisów ręcznych i, gdy podłączysz skrzynkę, z załączników z jednego jej folderu, czytanych tylko do odczytu.',
  },
  {
    q: 'Jak wgrać wyciąg z banku albo historię od maklera?',
    a: 'Otwórz Import i wybierz plik: wyciąg CSV z jednego z sześciu banków, MT940 albo dowolny CSV ze wskazaniem kolumn; od maklera plik, który Import rozpozna sam (np. XTB), albo dowolny CSV ze wskazaniem kolumn. Ponowne wgranie tego samego pliku niczego nie dubluje.',
  },
  {
    q: 'Gdzie wpisać hasło do PDF z potwierdzeniem?',
    a: 'W Imporcie, w karcie „Sejf haseł do PDF”. Hasła są szyfrowane, nie wracają do przeglądarki i nie trafiają do eksportu. Sejf działa, gdy administrator ustawi klucz BILANS_SECRET_KEY.',
  },
  {
    q: 'Jak przypisać wydatek do koperty?',
    a: 'Koperta zbiera wydatki z wybranych kategorii. Nadaj wydatkowi kategorię w Transakcjach albo zapisz regułę „zawsze tak”, a w Kopertach przypisz tę kategorię do koperty.',
  },
  {
    q: 'Co zrobić, gdy koperta jest ponad plan?',
    a: 'W Kopertach użyj „Dołóż z …”: przenosi plan z innej koperty w tym samym miesiącu, więc suma planu się nie zmienia.',
  },
  {
    q: 'Jak ukryć prezent przed domownikiem?',
    a: 'Otwórz wydatek w Transakcjach i w części „Kto widzi” wybierz osoby. Ta osoba zobaczy co miesiąc jeden wiersz „Wydatki osobiste” bez sklepu i opisu. Zakup odkryje się sam we wskazanym dniu albo gdy odkryjesz go ręcznie.',
  },
  {
    q: 'Kto widzi moje konta i transakcje?',
    a: 'Na ekranie Domownicy ustawisz dla każdego konta i osoby: pełny podgląd, tylko saldo albo ukryte. Dziecko widzi swoje konta, a cudze najwyżej jako saldo.',
  },
  {
    q: 'Jak działają przypomnienia?',
    a: 'Pokazują się w swoim dniu w karcie „Do zrobienia” na Pulpicie i jako liczba przy nazwie działu w menu. Każde można odłożyć na jutro albo zamknąć. Bilans nie wysyła maili ani powiadomień. To, o czym przypominamy, wybierasz w ustawieniach filaru (zębatka przy jego nazwie w menu), a własne dopisujesz w części Własne przypomnienia.',
  },
  {
    q: 'Dlaczego nie widzę przypomnienia o IKE albo racie kredytu?',
    a: 'Przypomnienie pokazuje się tylko, gdy jego filar jest włączony: IKE, IKZE i zeznanie roczne należą do Inwestowania, stałe płatności i wyciągi do Oszczędzania, raty do Kredytów. Sprawdź też, czy ten rodzaj nie jest wyłączony.',
  },
  {
    q: 'Jak policzyć PIT-38?',
    a: 'Włącz dodatek Podatki i otwórz ekran Podatki. Bilans liczy sprzedaże metodą FIFO po kursach NBP, odlicza straty z lat ubiegłych i porównuje wynik z PIT-8C. To wyliczenie pomocnicze, nie doradztwo podatkowe.',
  },
  {
    q: 'Jak wyłączyć część aplikacji, której nie używam?',
    a: 'W Ustawieniach, w części „Filary i dodatki”; Podatki i Firmy w ustawieniach ich filaru. Wyłączony filar znika z menu, z Pulpitu i z przypomnień, ale dane zostają i wrócą po włączeniu.',
  },
  {
    q: 'Jak pobrać albo usunąć swoje dane?',
    a: 'W Ustawieniach, w karcie „Twoje dane”: „Pobierz JSON” daje plik ze wszystkim, co widzisz w całości. Usunięcie konta wymaga hasła; wspólne konta zostają dla domowników.',
  },
  {
    q: 'Jak włączyć dwuetapowe logowanie?',
    a: 'W Ustawieniach, w karcie „Dwuetapowe logowanie”, kliknij „Włącz”, zeskanuj kod QR aplikacją z kodami na telefonie i wpisz kod. Zapisz kody zapasowe: przydadzą się, gdy zgubisz telefon.',
  },
  {
    q: 'Jak połączyć Bilans z agentem AI?',
    a: 'W Ustawieniach, w karcie „Agent AI (MCP)”, utwórz token: „Tylko odczyt” albo z prawem zapisu. Agent działa jako Ty i widzi to samo co Ty.',
  },
];

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/g, 'l');

/** Questions with every word of `query` in the question or the answer, without minding Polish letters. */
export function searchHelp(list: Question[], query: string): Question[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  return list.filter((x) => {
    const text = fold(`${x.q} ${x.a}`);
    return words.every((w) => text.includes(w));
  });
}
