import { tr } from '../i18n/texts.js';
import { COMPANIES, type Kind, KINDS } from './companies.js';

/** What people see of a kind of company: its name, and words in the name of an envelope it probably belongs to. */
const NAMES: Record<Kind, { name: string; words: string }> = {
  groceries: { name: tr('bank.kindGroceries'), words: 'jedzenie spozywcze zywnosc' },
  restaurants: { name: tr('bank.kindRestaurants'), words: 'restauracje knajpy miescie kawa obiady' },
  delivery: { name: tr('bank.kindDelivery'), words: 'dowoz dostawa pizza miescie' },
  fuel: { name: tr('bank.kindFuel'), words: 'paliwo auto samochod benzyna' },
  cityTransport: { name: tr('bank.kindCityTransport'), words: 'bilety komunikacja dojazdy autobus' },
  rail: { name: tr('bank.kindRail'), words: 'pociag pociagi kolej dojazdy podroze' },
  taxi: { name: tr('bank.kindTaxi'), words: 'taxi taksowki przejazdy' },
  parking: { name: tr('bank.kindParking'), words: 'parking parkingi auto samochod autostrady' },
  pharmacy: { name: tr('bank.kindPharmacy'), words: 'apteka leki lekarstwa' },
  drugstore: { name: tr('bank.kindDrugstore'), words: 'drogeria kosmetyki uroda chemia' },
  doctor: { name: tr('bank.kindDoctor'), words: 'lekarz lekarze dentysta leczenie' },
  energy: { name: tr('bank.kindEnergy'), words: 'prad energia media rachunki' },
  gas: { name: tr('bank.kindGas'), words: 'gaz ogrzewanie media rachunki' },
  water: { name: tr('bank.kindWater'), words: 'woda media rachunki' },
  phone: { name: tr('bank.kindPhone'), words: 'telefon telefony internet rachunki' },
  insurance: { name: tr('bank.kindInsurance'), words: 'ubezpieczenie ubezpieczenia polisa polisy' },
  housing: { name: tr('bank.kindHousing'), words: 'czynsz mieszkanie najem' },
  furniture: { name: tr('bank.kindFurniture'), words: 'meble wyposazenie wnetrze mieszkanie' },
  building: { name: tr('bank.kindBuilding'), words: 'remont budowa ogrod narzedzia' },
  electronics: { name: tr('bank.kindElectronics'), words: 'elektronika sprzet komputer gadzety' },
  clothes: { name: tr('bank.kindClothes'), words: 'ubrania ubranie odziez ciuchy buty moda' },
  children: { name: tr('bank.kindChildren'), words: 'dzieci dziecko zabawki' },
  pets: { name: tr('bank.kindPets'), words: 'zwierzeta zwierzaki pies kot weterynarz' },
  cinema: { name: tr('bank.kindCinema'), words: 'kino kultura wyjscia teatr' },
  sport: { name: tr('bank.kindSport'), words: 'sport silownia fitness' },
  books: { name: tr('bank.kindBooks'), words: 'ksiazki kultura edukacja' },
  games: { name: tr('bank.kindGames'), words: 'gry gaming' },
  streaming: { name: tr('bank.kindStreaming'), words: 'abonamenty subskrypcje filmy seriale muzyka' },
  software: { name: tr('bank.kindSoftware'), words: 'abonamenty subskrypcje programy aplikacje' },
  travel: { name: tr('bank.kindTravel'), words: 'podroze podroz wakacje urlop wyjazdy' },
  onlineShops: { name: tr('bank.kindOnlineShops'), words: 'internetowe online allegro' },
  flowers: { name: tr('bank.kindFlowers'), words: 'kwiaty prezenty' },
  taxes: { name: tr('bank.kindTaxes'), words: 'podatki podatek zus urzedy' },
  salary: { name: tr('bank.kindSalary'), words: '' },
  benefits: { name: tr('bank.kindBenefits'), words: '' },
};
const EXAMPLES = 6;

/** Kinds money is spent on, as people see them. */
export const SPENDING_KINDS = (Object.keys(KINDS) as Kind[])
  .filter((kind) => KINDS[kind].only !== 'income')
  .map((kind) => ({
    kind,
    name: NAMES[kind].name,
    words: NAMES[kind].words.split(' '),
    examples: COMPANIES.filter((c) => c.kind === kind)
      .slice(0, EXAMPLES)
      .map((c) => c.name),
  }))
  .sort((a, b) => a.name.localeCompare(b.name, 'pl'));
export type SpendingKind = (typeof SPENDING_KINDS)[number];
