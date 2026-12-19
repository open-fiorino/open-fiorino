import { inject, Injectable, signal } from '@angular/core';
import { Api } from './api';

export type ReminderKind = 'own' | 'ike' | 'pit' | 'payment' | 'statement';

export const REMINDER_KINDS: { id: ReminderKind; label: string; text: string }[] = [
  { id: 'own', label: 'Własne przypomnienia', text: 'W dniu, który wybierzesz.' },
  {
    id: 'ike',
    label: 'Limity IKE i IKZE',
    text: '2 tygodnie przed końcem roku, gdy masz IKE albo IKZE. Filar Inwestowanie.',
  },
  {
    id: 'pit',
    label: 'Zeznanie roczne (PIT)',
    text: '2 tygodnie przed terminem złożenia zeznania. Filar Inwestowanie.',
  },
  {
    id: 'payment',
    label: 'Płatności i raty',
    text: '3 dni przed stałą płatnością (Oszczędzanie) albo ratą kredytu (Kredyty).',
  },
  {
    id: 'statement',
    label: 'Stare wyciągi',
    text: 'Gdy najnowszy wyciąg z konta ma ponad 30 dni. Filar Oszczędzanie.',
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

  async setOff(off: ReminderKind[]): Promise<void> {
    await this.api.put('reminders/kinds', { off });
    await this.load(true);
  }

  forget(): void {
    this.state.set(null);
    this.loadedAt = 0;
  }
}
