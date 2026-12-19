import { day, plural } from '../../ui';

export interface Status {
  enabled: boolean;
  model: string | null;
  consent: boolean;
  perDay: number;
  used: number;
  maxQuestion: number;
}

export interface Source {
  label: string;
  link: string;
  from?: string;
  to?: string;
  count?: number;
}

export interface Message {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  sources: Source[];
  createdAt: string;
}

export interface Thread {
  id: number;
  title: string;
  messages: Message[];
}

export interface ThreadItem {
  id: number;
  title: string;
  updatedAt: string;
  questions: number;
}

export const PROMPTS = [
  'Ile wydaliśmy w tym miesiącu?',
  'Ile zostało w kopertach?',
  'Ile zostało do spłaty kredytu?',
  'Jakie mamy salda kont?',
];

/** Lines of an answer, without empty ones; the answer is plain text. */
export const paragraphs = (text: string) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

/** Period of a source in words: one day, a range, or from/until a date. */
export function period(s: Source): string {
  if (s.from && s.to) return s.from === s.to ? day(s.from) : `${day(s.from)} – ${day(s.to)}`;
  if (s.from) return `od ${day(s.from)}`;
  if (s.to) return `do ${day(s.to)}`;
  return s.count === undefined ? 'stan na dziś' : 'cały okres';
}

/** "Okres · liczba transakcji" under a source of an answer. */
export function sourceText(s: Source): string {
  const parts = [period(s)];
  if (s.count !== undefined) parts.push(plural(s.count, 'transakcja', 'transakcje', 'transakcji'));
  return parts.join(' · ');
}

export function usageText(s: Status): string {
  const left = Math.max(s.perDay - s.used, 0);
  return `Na dziś zostało ${plural(left, 'pytanie', 'pytania', 'pytań')} z ${s.perDay}.`;
}

/** A source link split for `routerLink` and `queryParams`. */
export function route(link: string): { path: string; query: Record<string, string> } {
  const [path, query = ''] = link.split('?');
  return { path, query: Object.fromEntries(new URLSearchParams(query)) };
}
