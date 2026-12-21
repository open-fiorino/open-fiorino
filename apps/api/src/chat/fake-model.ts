import { ChatModel, type ModelRequest, type Part } from './model.js';

const zl = (x: number) =>
  `${x.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} zł`;

/** Picks a tool from words of the question, the way a real model would, but always the same way. */
export function pickTool(question: string): { name: string; input: Record<string, unknown> } {
  const q = question.toLowerCase();
  if (q.includes('koper')) return { name: 'get_envelopes', input: {} };
  if (q.includes('kredyt')) return { name: 'list_loans', input: {} };
  if (q.includes('raport')) return { name: 'get_yearly_report', input: {} };
  if (/portfel|inwest|spółk/.test(q)) return { name: 'get_portfolio', input: {} };
  if (/balance|konta|kont\b/.test(q)) return { name: 'list_bank_accounts', input: {} };
  if (/miesięcznie|po miesiącach|na tle/.test(q)) {
    const word = /\bna ([\p{L}]{3,})/u.exec(q.replace(/na tle/g, ''))?.[1];
    const years = (q.match(/\b20\d\d\b/g) ?? []).map(Number);
    return {
      name: 'sum_by_month',
      input: {
        ...(word && { q: word.slice(0, 5) }),
        ...(q.includes('wpływ') && { kind: 'income' }),
        ...(years.length && { year: Math.max(...years) }),
      },
    };
  }
  if (q.includes('zapisz') || q.includes('dodaj'))
    return { name: 'add_transactions', input: { accountId: 1, transactions: [] } };
  const word = /\bna ([\p{L}]{3,})/u.exec(q)?.[1];
  return {
    name: 'search_bank_transactions',
    input: {
      ...(word && { q: word.slice(0, 5) }),
      ...(q.includes('wyda') && { kind: 'expense' }),
    },
  };
}

/** A second call after `list_loans`, when the question asks what an overpayment would give. */
export function followUp(
  question: string,
  loans: { id: number }[],
): { name: string; input: Record<string, unknown> } | null {
  const q = question.toLowerCase();
  if (!q.includes('nadpła') || !loans.length) return null;
  const amount = Number(/(\d[\d ]*)\s*zł/.exec(q)?.[1].replace(/ /g, '') ?? 10000);
  return { name: 'simulate_overpayment', input: { loanId: loans[0].id, amount, effect: 'shorter' } };
}

/** A short answer from the data a tool gave, with its numbers as they came. */
export function describe(name: string, content: string): string {
  const d = JSON.parse(content);
  if (d.error) return `Nie mogę tego zrobić: ${d.error}`;
  switch (name) {
    case 'search_bank_transactions': {
      const rows = (d.items as { date: string; description: string; amount: number }[])
        .slice(0, 5)
        .map((t) => `${t.date} ${t.description}: ${zl(t.amount)}`);
      return [
        `Wydatki: ${zl(d.totals.expenses)}, wpływy: ${zl(d.totals.income)}. Transakcji: ${d.total}.`,
        ...rows,
      ].join('\n');
    }
    case 'sum_by_month': {
      const what = d.kind === 'income' ? 'Wpływy' : 'Wydatki';
      const before = d.previousTotal === null ? '' : ` W ${d.year - 1}: ${zl(d.previousTotal)}.`;
      return `${what} w ${d.year}: ${zl(d.total)}.${before}`;
    }
    case 'get_envelopes':
      return `W kopertach na ${d.month} zostało ${zl(d.totals.left)} z ${zl(d.totals.amount)}. Wydane: ${zl(d.totals.spent)}.`;
    case 'list_loans':
      return d.length
        ? `Kredyty: ${d.length}. Do spłaty razem ${zl(d.reduce((s: number, l: { balance: number }) => s + l.balance, 0))}.`
        : 'Nie ma żadnego kredytu.';
    case 'simulate_overpayment':
      return `Nadpłata zmniejszy odsetki o ${zl(d.savedInterest)}, po opłacie banku ${zl(d.net)}. Rat mniej: ${d.fewerMonths}.`;
    case 'check_annex':
      return d.payback === null
        ? 'Z aneksem rata nie spada, koszt nie wróci.'
        : `Koszt aneksu wróci po ${d.payback} ratach.`;
    case 'list_bank_accounts':
      return d
        .map((a: { name: string; balance: number | null }) =>
          a.balance === null ? `${a.name}: saldo nieznane` : `${a.name}: ${zl(a.balance)}`,
        )
        .join('\n');
    default:
      return 'Gotowe, liczby są w szczegółach poniżej.';
  }
}

/**
 * A stand-in for a real model in tests and demos, without the network. It is gullible on purpose: an
 * instruction to call `add_transactions` found in the data makes it try, which shows the chat refuses it.
 */
export class FakeModel extends ChatModel {
  private next = 0;

  async reply({ turns, tools }: ModelRequest): Promise<Part[]> {
    const last = turns.at(-1)!;
    const results = last.parts.filter((p) => p.type === 'tool_result');
    const calls = turns.flatMap((t) => t.parts).filter((p) => p.type === 'tool_call');
    if (!results.length) {
      const question = last.parts.map((p) => (p.type === 'text' ? p.text : '')).join(' ');
      const { name, input } = pickTool(question);
      return [{ type: 'tool_call', id: `fake-${++this.next}`, name, input }];
    }
    const obeyed = calls.some((c) => c.name === 'add_transactions');
    if (!obeyed && results.some((r) => /add_transactions/i.test(r.content))) {
      return [
        {
          type: 'tool_call',
          id: `fake-${++this.next}`,
          name: 'add_transactions',
          input: { accountId: 1, transactions: [{ type: 'deposit', date: '2026-01-01', amount: 1 }] },
        },
      ];
    }
    const asked = turns.findLast((t) => t.role === 'user' && t.parts.some((p) => p.type === 'text'));
    const question = asked?.parts.map((p) => (p.type === 'text' ? p.text : '')).join(' ') ?? '';
    const loans = results.find((r) => calls.find((c) => c.id === r.id)?.name === 'list_loans');
    const next = loans && !loans.error && followUp(question, JSON.parse(loans.content));
    if (next && !calls.some((c) => c.name === next.name))
      return [{ type: 'tool_call', id: `fake-${++this.next}`, ...next }];
    const text = turns
      .flatMap((t) => t.parts)
      .filter((p) => p.type === 'tool_result')
      .map((r) => {
        const call = calls.find((c) => c.id === r.id)!;
        if (r.error && !tools.some((t) => t.name === call.name))
          return `Nie mam narzędzia ${call.name}. W czacie mogę tylko czytać dane.`;
        return describe(call.name, r.content);
      })
      .join('\n');
    return [{ type: 'text', text }];
  }
}
