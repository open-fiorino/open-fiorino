import { day, plural } from '../../ui';
import { tr } from '../../core/i18n';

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

export const KINDS: Record<Kind, string> = {
  idea: tr('feedback.idea'),
  bug: tr('feedback.bug'),
  question: tr('feedback.question'),
};
export const KIND_FILTER: Record<Kind, string> = {
  idea: tr('feedback.ideas'),
  bug: tr('feedback.bugs'),
  question: tr('feedback.questions'),
};
export const STATUSES: Record<Status, { label: string; tone: 'neutral' | 'warn' | 'ok' }> = {
  new: { label: tr('feedback.new'), tone: 'neutral' },
  planned: { label: tr('feedback.planned'), tone: 'neutral' },
  doing: { label: tr('feedback.inProgress'), tone: 'warn' },
  done: { label: tr('common.done'), tone: 'ok' },
};
export const TITLE_LABEL: Record<Kind, string> = {
  idea: tr('feedback.ideaPlaceholder'),
  bug: tr('feedback.bugPlaceholder'),
  question: tr('feedback.questionPlaceholder'),
};

/** "przed chwilą", "3 godziny temu", "wczoraj", "5 dni temu", then the date. */
export function ago(iso: string, now: Date): string {
  const minutes = Math.floor((now.getTime() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return tr('feedback.justNow');
  if (minutes < 60) return tr('feedback.minutesAgo', { count: plural(minutes, 'feedback.minuteCount') });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return tr('feedback.hoursAgo', { count: plural(hours, 'feedback.hourCount') });
  const days = Math.floor(hours / 24);
  if (days === 1) return tr('feedback.yesterday');
  if (days < 30) return tr('feedback.daysAgo', { count: plural(days, 'common.dayCount') });
  return day(iso);
}

export const voteLabel = (i: Item) =>
  `${i.voted ? tr('feedback.withdrawVote') : tr('feedback.vote')}: ${i.title}, ${plural(i.votes, 'feedback.voteCount')}`;
