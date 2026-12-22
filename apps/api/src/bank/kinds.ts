import { type TextKey, tr } from '../i18n/texts.js';
import { COMPANIES, type Kind, KINDS } from './companies.js';

/** What people see of a kind of company: its name, and words in the name of an envelope it probably belongs to. */
const NAMES: Record<Kind, { name: TextKey; words: string }> = {
  groceries: { name: 'bank.kindGroceries', words: 'jedzenie spozywcze zywnosc' },
  restaurants: { name: 'bank.kindRestaurants', words: 'restauracje knajpy miescie kawa obiady' },
  delivery: { name: 'bank.kindDelivery', words: 'dowoz dostawa pizza miescie' },
  fuel: { name: 'bank.kindFuel', words: 'paliwo auto samochod benzyna' },
  cityTransport: { name: 'bank.kindCityTransport', words: 'bilety komunikacja dojazdy autobus' },
  rail: { name: 'bank.kindRail', words: 'pociag pociagi kolej dojazdy podroze' },
  taxi: { name: 'bank.kindTaxi', words: 'taxi taksowki przejazdy' },
  parking: { name: 'bank.kindParking', words: 'parking parkingi auto samochod autostrady' },
  pharmacy: { name: 'bank.kindPharmacy', words: 'apteka leki lekarstwa' },
  drugstore: { name: 'bank.kindDrugstore', words: 'drogeria kosmetyki uroda chemia' },
  doctor: { name: 'bank.kindDoctor', words: 'lekarz lekarze dentysta leczenie' },
  energy: { name: 'bank.kindEnergy', words: 'prad energia media rachunki' },
  gas: { name: 'bank.kindGas', words: 'gaz ogrzewanie media rachunki' },
  water: { name: 'bank.kindWater', words: 'woda media rachunki' },
  phone: { name: 'bank.kindPhone', words: 'telefon telefony internet rachunki' },
  insurance: { name: 'bank.kindInsurance', words: 'ubezpieczenie ubezpieczenia polisa polisy' },
  housing: { name: 'bank.kindHousing', words: 'czynsz mieszkanie najem' },
  furniture: { name: 'bank.kindFurniture', words: 'meble wyposazenie wnetrze mieszkanie' },
  building: { name: 'bank.kindBuilding', words: 'remont budowa ogrod narzedzia' },
  electronics: { name: 'bank.kindElectronics', words: 'elektronika sprzet komputer gadzety' },
  clothes: { name: 'bank.kindClothes', words: 'ubrania ubranie odziez ciuchy buty moda' },
  children: { name: 'bank.kindChildren', words: 'dzieci dziecko zabawki' },
  pets: { name: 'bank.kindPets', words: 'zwierzeta zwierzaki pies kot weterynarz' },
  cinema: { name: 'bank.kindCinema', words: 'kino kultura wyjscia teatr' },
  sport: { name: 'bank.kindSport', words: 'sport silownia fitness' },
  books: { name: 'bank.kindBooks', words: 'ksiazki kultura edukacja' },
  games: { name: 'bank.kindGames', words: 'gry gaming' },
  streaming: { name: 'bank.kindStreaming', words: 'abonamenty subskrypcje filmy seriale muzyka' },
  software: { name: 'bank.kindSoftware', words: 'abonamenty subskrypcje programy aplikacje' },
  travel: { name: 'bank.kindTravel', words: 'podroze podroz wakacje urlop wyjazdy' },
  onlineShops: { name: 'bank.kindOnlineShops', words: 'internetowe online allegro' },
  flowers: { name: 'bank.kindFlowers', words: 'kwiaty prezenty' },
  taxes: { name: 'bank.kindTaxes', words: 'podatki podatek zus urzedy' },
  salary: { name: 'bank.kindSalary', words: '' },
  benefits: { name: 'bank.kindBenefits', words: '' },
};
const EXAMPLES = 6;

/** Kinds money is spent on, by their key. */
export const SPENDING_KIND_KEYS = (Object.keys(KINDS) as Kind[]).filter(
  (kind) => KINDS[kind].only !== 'income',
) as [Kind, ...Kind[]];

/** Kinds money is spent on, as people see them. */
export const spendingKinds = () =>
  SPENDING_KIND_KEYS.map((kind) => ({
    kind,
    name: tr(NAMES[kind].name),
    words: NAMES[kind].words.split(' '),
    examples: COMPANIES.filter((c) => c.kind === kind)
      .slice(0, EXAMPLES)
      .map((c) => c.name),
  })).sort((a, b) => a.name.localeCompare(b.name, 'pl'));
export type SpendingKind = ReturnType<typeof spendingKinds>[number];
