import { Location } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Art, Button, Donut, Icon, type IconName, Meter, Pill } from '../../ui';

interface Pillar {
  id: string;
  accent: 'saving' | 'investing' | 'debts';
  name: string;
  title: string;
  text: string;
  image: string;
  width: number;
  height: number;
  alt: string;
}

const PILLARS: Pillar[] = [
  {
    id: 'oszczedzanie',
    accent: 'saving',
    name: 'Oszczędzanie',
    title: 'Koperty pokazują, ile jeszcze możecie wydać',
    text: 'Plan na miesiąc po kategoriach. Wydatki z wyciągu same trafiają do kopert, a przekroczenie widać od razu. Na start Bilans proponuje plan ze średniej z trzech miesięcy.',
    image: 'koperty',
    width: 1032,
    height: 1004,
    alt: 'Ekran Koperty z przykładowymi danymi: plan, wydane i koperty stałe oraz codzienne.',
  },
  {
    id: 'inwestowanie',
    accent: 'investing',
    name: 'Inwestowanie',
    title: 'Dzień po dniu: kiedy portfel był na plusie, a kiedy na minusie',
    text: 'Historia rachunku od maklera razem z każdym zakupem i sprzedażą. Ceny akcji i kursy NBP pobierają się same. Wynik dla całego portfela, rachunku (także IKE, IKZE, OKI i PPK) albo jednej spółki, również po inflacji. PIT-38 za wybrany rok.',
    image: 'inwestycje',
    width: 960,
    height: 733,
    alt: 'Wykres zysku i straty portfela z przykładowymi danymi, z zaznaczonymi zakupami i sprzedażami.',
  },
  {
    id: 'kredyty',
    accent: 'debts',
    name: 'Zobowiązania',
    title: 'Saldo, rata i harmonogram rok po roku',
    text: 'Nadpłaty i zmiany oprocentowania zostają w historii kredytu. Kalkulator pokazuje, co da nadpłata, zanim zlecicie ją w banku.',
    image: 'kredyt',
    width: 1032,
    height: 1102,
    alt: 'Ekran kredytu z przykładowymi danymi: do spłaty, podział raty na kapitał i odsetki, wykres salda.',
  },
];

const PROMISES = ['Bez haseł do banku', 'Dane zostają u Was', 'Około 80 MB pamięci'];

const HOME: { icon: IconName; title: string; text: string }[] = [
  {
    icon: 'users',
    title: 'Zapraszacie linkiem',
    text: 'Domownik zakłada swoje konto i dołącza do domu. Dostęp odbierzecie jednym kliknięciem.',
  },
  {
    icon: 'eye',
    title: 'Sami decydujecie, co widać',
    text: 'Każde konto pokazujecie w całości, tylko jako saldo albo wcale.',
  },
  {
    icon: 'lock',
    title: 'Dziecko widzi swoje',
    text: 'Role mówią, kto zarządza budżetem, kto tylko patrzy, a kto ma kieszonkowe.',
  },
];

const SAFETY: { icon: IconName; title: string; text: string }[] = [
  {
    icon: 'receipt',
    title: 'Bez haseł do banku',
    text: 'Pobieracie wyciąg w banku i wgrywacie plik. Bilans tylko czyta, niczego nie zleca.',
  },
  {
    icon: 'home',
    title: 'Dane zostają u Was',
    text: 'Na zewnątrz idą tylko symbole walorów, wyszukiwane nazwy spółek i zakresy dat, po ceny i kursy walut, oraz zapytanie o wskaźnik inflacji. Nie ma telemetrii.',
  },
  {
    icon: 'key',
    title: 'Hasła',
    text: 'Hasła zapisane jako scrypt z osobną solą. Po pięciu złych próbach logowanie na to konto czeka minutę.',
  },
  {
    icon: 'trash',
    title: 'Wasze dane, Wasza decyzja',
    text: 'W Ustawieniach pobierzecie wszystko jako JSON albo usuniecie konto razem z danymi.',
  },
];

const IMPORTS: { icon: IconName; text: string }[] = [
  { icon: 'file', text: 'Historia rachunku od maklera: plik XTB, Bossy albo dowolny CSV' },
  { icon: 'receipt', text: 'Wyciąg z banku: CSV z sześciu banków, MT940 albo dowolny CSV' },
  { icon: 'home', text: 'Kredyt wpisany z umowy' },
  { icon: 'edit', text: 'Agent AI przez MCP dopisze dawne transakcje' },
];

const QUESTIONS: { q: string; a: string }[] = [
  {
    q: 'Czy muszę podać hasło do banku?',
    a: 'Nie. Pobieracie wyciąg w banku (CSV albo MT940) i wgrywacie go w Imporcie. Ponowne wgranie niczego nie dubluje.',
  },
  {
    q: 'Czy koperty to osobne konta?',
    a: 'Nie. Pieniądze zostają tam, gdzie są. Koperta to plan wydatków na miesiąc dla wybranych kategorii.',
  },
  {
    q: 'Czy domownik zobaczy moje wydatki?',
    a: 'Tylko te, które pokażesz. Przy każdym koncie wybierasz: pełny podgląd, samo saldo albo ukryte. Prezent też da się ukryć.',
  },
  {
    q: 'Czy Bilans wyśle za mnie PIT-38?',
    a: 'Nie. Pokazuje kwoty do przepisania w zeznaniu, z wydrukiem i plikiem CSV.',
  },
  {
    q: 'Czy Bilans doradza, co kupić?',
    a: 'Nie. Pokazuje dane i niczego nie doradza. Nie jest powiązany z żadnym maklerem, Yahoo ani NBP.',
  },
  {
    q: 'Czego potrzebuję, żeby go uruchomić?',
    a: 'Komputera albo serwera NAS z Dockerem. Całość zajmuje około 80 MB pamięci RAM.',
  },
];

/** The page for visitors: what Bilans does and how to start. Only reachable while sign-up is open. */
@Component({
  selector: 'app-welcome-page',
  imports: [Art, Button, Donut, Icon, Meter, Pill, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './welcome.page.html',
  styleUrl: './welcome.page.css',
  host: { '(click)': 'jump($event)' },
})
export class WelcomePage {
  private readonly location = inject(Location);
  protected readonly pillars = PILLARS;
  protected readonly promises = PROMISES;
  protected readonly home = HOME;
  protected readonly safety = SAFETY;
  protected readonly imports = IMPORTS;
  protected readonly questions = QUESTIONS;
  protected readonly register = { konto: 'nowe' };

  /** In-page links scroll and move focus themselves: a router navigation on the hash would reset the scroll. */
  protected jump(e: MouseEvent) {
    const link = (e.target as Element).closest('a[href^="/witaj#"]');
    if (!link || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const id = link.getAttribute('href')!.split('#')[1];
    const target = document.getElementById(id);
    if (!target) return;
    e.preventDefault();
    target.scrollIntoView({
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
    target.focus({ preventScroll: true });
    this.location.replaceState(`/witaj#${id}`);
  }
}
