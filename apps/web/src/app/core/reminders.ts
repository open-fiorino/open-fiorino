import { inject, Injectable, signal } from '@angular/core';
import { Api } from './api';
import type { FeatureId } from './features';

export type ReminderKind = 'own' | 'ike' | 'pit' | 'payment' | 'statement' | 'envelope' | 'loan' | 'rate';

/** Reminders made from data, each a sub-option of its pillar in the settings: "Przypominaj, gdy…". */
export const REMINDER_KINDS: { id: ReminderKind; feature: FeatureId; label: string; text: string }[] = [
  {
    id: 'envelope',
    feature: 'saving',
    label: 'koperta przekroczy plan',
    text: 'Do końca miesiąca albo do dołożenia z innej koperty.',
  },
  { id: 'payment', feature: 'saving', label: 'zbliża się stała płatność', text: '3 dni wcześniej.' },
  {
    id: 'statement',
    feature: 'saving',
    label: 'wyciąg z konta jest stary',
    text: 'Gdy najnowszy ma ponad 30 dni.',
  },
  {
    id: 'ike',
    feature: 'investing',
    label: 'kończy się czas na wpłaty na IKE i IKZE',
    text: '2 tygodnie przed końcem roku, gdy masz takie konto.',
  },
  {
    id: 'pit',
    feature: 'investing',
    label: 'zbliża się termin zeznania rocznego (PIT)',
    text: '2 tygodnie wcześniej.',
  },
  { id: 'loan', feature: 'loans', label: 'zbliża się rata kredytu', text: '3 dni wcześniej.' },
  {
    id: 'rate',
    feature: 'loans',
    label: 'kończy się okres stałego oprocentowania',
    text: '60 dni wcześniej, żeby zdążyć zapytać bank o nową stopę.',
  },
];

export interface DueReminder {
  key: string;
  kind: ReminderKind;
  text: string;
  /** The day it showed first. */
  day: string;
  link: string | null;
  action: string | null;
}

export interface OwnReminder {
  id: number;
  title: string;
  day: string;
  /** Set when a screen offered it, e.g. `term:2026-12-31`. */
  source: string | null;
}

export interface RemindersState {
  due: DueReminder[];
  own: OwnReminder[];
  off: ReminderKind[];
}

export const localDay = (offset = 0) =>
  new Date(Date.now() + offset * 86_400_000).toLocaleDateString('sv-SE');

/** Reminders of the signed-in person for today, shared by the menu, the dashboard and the settings. */
@Injectable({ providedIn: 'root' })
export class Reminders {
  private readonly api = inject(Api);
  readonly state = signal<RemindersState | null>(null);
  private loadedAt = 0;

  /** Asks again unless it did a moment ago; `force` after a change. */
  async load(force = false): Promise<void> {
    if (!force && Date.now() - this.loadedAt < 30_000) return;
    this.loadedAt = Date.now();
    try {
      this.state.set(await this.api.get<RemindersState>('reminders', { day: localDay() }));
    } catch {
      this.loadedAt = 0;
    }
  }

  async snooze(key: string): Promise<void> {
    await this.api.post('reminders/snooze', { key, day: localDay() });
    await this.load(true);
  }

  async close(key: string): Promise<void> {
    await this.api.post('reminders/close', { key });
    await this.load(true);
  }

  async create(r: { title: string; day: string; source?: string }): Promise<void> {
    await this.api.post('reminders', r);
    await this.load(true);
  }

  async remove(id: number): Promise<void> {
    await this.api.delete(`reminders/${id}`);
    await this.load(true);
  }

  /** Switches one kind on or off. */
  async turn(kind: ReminderKind, on: boolean): Promise<void> {
    const off = this.state()?.off ?? [];
    await this.setOff(on ? off.filter((k) => k !== kind) : [...off, kind]);
  }

  private async setOff(off: ReminderKind[]): Promise<void> {
    await this.api.put('reminders/kinds', { off });
    await this.load(true);
  }

  forget(): void {
    this.state.set(null);
    this.loadedAt = 0;
  }
}
