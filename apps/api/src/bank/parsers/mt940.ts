import {
  clean,
  type Draft,
  finish,
  normalizeAccount,
  parseAmount,
  parseDate,
  type Statement,
} from './common.js';

export const isMt940 = (text: string) => /^:20:/m.test(text) && /^:61:/m.test(text);

const TITLE = ['20', '21', '22', '23', '24', '25', '26'];
const NAME = ['27', '28', '32', '33'];

const date6 = (s: string) => `20${s.slice(0, 2)}-${s.slice(2, 4)}-${s.slice(4, 6)}`;

function balanceOf(value: string): { sign: number; date: string; currency: string; amount: number } | null {
  const m = /^([CD])(\d{6})([A-Z]{3})([\d,.]+)/.exec(value.trim());
  const amount = m && parseAmount(m[4], ',');
  if (!m || amount === null) return null;
  return { sign: m[1] === 'D' ? -1 : 1, date: date6(m[2]), currency: m[3], amount };
}

function details(text: string): Pick<Draft, 'description' | 'counterparty' | 'counterAccount'> {
  const flat = text.replace(/\r?\n/g, '');
  const sep = /([~<^])\d{2}/.exec(flat)?.[1];
  if (!sep) return { description: clean(text), counterparty: '', counterAccount: '' };
  const fields = new Map<string, string>();
  for (const part of flat.split(sep).slice(1)) {
    const code = part.slice(0, 2);
    if (/^\d{2}$/.test(code)) fields.set(code, (fields.get(code) ?? '') + part.slice(2));
  }
  const join = (codes: string[]) => clean(codes.map((c) => fields.get(c) ?? '').join(''));
  return {
    description: join(TITLE) || clean(fields.get('00')),
    counterparty: join(NAME),
    counterAccount: normalizeAccount(fields.get('38') ?? ''),
  };
}

export function parseMt940(text: string): Statement {
  const fields: { tag: string; value: string }[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^:(\w{2,3}):(.*)$/.exec(line);
    if (m) fields.push({ tag: m[1], value: m[2] });
    else if (fields.length && line.trim() && !/^-}?$/.test(line.trim())) {
      fields[fields.length - 1].value += `\n${line}`;
    }
  }
  let account: string | null = null;
  let currency = '';
  let closing: Statement['closingBalance'] = null;
  const drafts: Draft[] = [];
  let previous = '';
  for (const { tag, value } of fields) {
    if (tag === '25') account ??= normalizeAccount(value.split('\n')[0]) || null;
    else if ((tag === '60F' || tag === '60M') && !currency) currency = balanceOf(value)?.currency ?? '';
    else if (tag === '62F' || tag === '62M') {
      const b = balanceOf(value);
      if (b) closing = { amount: b.sign * b.amount, date: b.date };
    } else if (tag === '61') {
      const m = /^(\d{6})(\d{4})?(RC|RD|C|D)[A-Z]?(\d+,\d*)/.exec(value);
      const amount = m && parseAmount(m[4], ',');
      drafts.push({
        date: m && parseDate(date6(m[1])),
        amount: m && amount !== null ? (m[3] === 'D' || m[3] === 'RC' ? -amount : amount) : null,
        description: '',
        counterparty: '',
        counterAccount: '',
        balance: null,
      });
    } else if (tag === '86' && previous === '61') Object.assign(drafts[drafts.length - 1], details(value));
    previous = tag;
  }
  return finish(
    { bank: 'mt940', bankName: 'MT940', format: 'mt940', account, label: '', currency: currency || 'PLN' },
    drafts,
    closing,
  );
}
