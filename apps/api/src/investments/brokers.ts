import { tr } from '../i18n/texts.js';

/** Brokers the app knows by name and the kinds of accounts they keep. The only list of them. */

export const ACCOUNT_TYPES = ['regular', 'ike', 'ikze', 'oki', 'ppk'] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

const ACCOUNT_TYPE_NAMES: Record<Exclude<AccountType, 'regular'>, string> = {
  ike: 'IKE',
  ikze: 'IKZE',
  oki: 'OKI',
  ppk: 'PPK',
};

export const accountTypeName = (type: AccountType) =>
  type === 'regular' ? tr('investments.accountRegular') : ACCOUNT_TYPE_NAMES[type];

export const BROKER_IDS = ['xtb', 'bossa', 'ing', 'mbank', 'pko', 'ibkr', 'other'] as const;
export type BrokerId = (typeof BROKER_IDS)[number];

export interface Broker {
  id: BrokerId;
  name: string;
  types: readonly AccountType[];
}

const POLISH: readonly AccountType[] = ['regular', 'ike', 'ikze', 'oki'];

export const BROKERS: readonly Broker[] = [
  { id: 'xtb', name: 'XTB', types: POLISH },
  { id: 'bossa', name: 'Bossa (DM BOŚ)', types: POLISH },
  { id: 'ing', name: 'ING Makler', types: POLISH },
  { id: 'mbank', name: 'mBank eMakler', types: POLISH },
  { id: 'pko', name: 'BM PKO BP', types: POLISH },
  { id: 'ibkr', name: 'Interactive Brokers', types: ['regular'] },
  {
    id: 'other',
    get name() {
      return tr('investments.brokerOther');
    },
    types: ACCOUNT_TYPES,
  },
];

export const brokerOf = (id: string) => BROKERS.find((b) => b.id === id) ?? BROKERS.at(-1)!;

/** "Inny" shows the name typed in for it. */
export const brokerLabel = (id: string, own: string | null) =>
  id === 'other' ? own || tr('investments.brokerOtherName') : brokerOf(id).name;
