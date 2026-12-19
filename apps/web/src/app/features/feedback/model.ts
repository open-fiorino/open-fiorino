import { day, plural } from '../../ui';

export type Kind = 'idea' | 'bug' | 'question';
export type Status = 'new' | 'planned' | 'doing' | 'done';

export interface Item {
  id: number;
  kind: Kind;
  title: string;
  body: string;
  public: boolean;
  status: Status;
  reply: string;
  createdAt: string;
  votes: number;
  voted: boolean;
  mine: boolean;
}

export interface Summary {
  admin: boolean;
  public: number;
  mine: number;
  private: number;
}

export const KINDS: Record<Kind, string> = { idea: 'Pomysł', bug: 'Błąd', question: 'Pytanie' };
export const KIND_FILTER: Record<Kind, string> = { idea: 'Pomysły', bug: 'Błędy', question: 'Pytania' };
export const STATUSES: Record<Status, { label: string; tone: 'neutral' | 'warn' | 'ok' }> = {
  new: { label: 'Nowe', tone: 'neutral' },
  planned: { label: 'Planujemy', tone: 'neutral' },
  doing: { label: 'W pracy', tone: 'warn' },
  done: { label: 'Gotowe', tone: 'ok' },
};
export const TITLE_LABEL: Record<Kind, string> = {
  idea: 'Twój pomysł w jednym zdaniu',
  bug: 'Co nie działa?',
  question: 'O co chcesz zapytać?',
};

/** "przed chwilą", "3 godziny temu", "wczoraj", "5 dni temu", then the date. */
export function ago(iso: string, now: Date): string {
  const minutes = Math.floor((now.getTime() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return 'przed chwilą';
  if (minutes < 60) return `${plural(minutes, 'minutę', 'minuty', 'minut')} temu`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${plural(hours, 'godzinę', 'godziny', 'godzin')} temu`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'wczoraj';
  if (days < 30) return `${plural(days, 'dzień', 'dni', 'dni')} temu`;
  return day(iso);
}

export const voteLabel = (i: Item) =>
  `${i.voted ? 'Cofnij głos' : 'Zagłosuj'}: ${i.title}, ${plural(i.votes, 'głos', 'głosy', 'głosów')}`;
