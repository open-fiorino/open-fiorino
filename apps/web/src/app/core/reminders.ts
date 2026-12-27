import { inject, Injectable, signal } from '@angular/core';
import { Api } from './api';
import type { FeatureId } from './features';
import { today } from './today';
import { tr } from './i18n';

export type ReminderKind =
  'own' | 'ike' | 'pit' | 'payment' | 'statement' | 'envelope' | 'loan' | 'rate' | 'price';

/** Reminders made from data, each switched on the screen it is about: "Przypominaj, gdy…". */
export const REMINDER_KINDS: { id: ReminderKind; feature: FeatureId; label: string; text: string }[] = [
  {
    id: 'envelope',
    feature: 'saving',
    label: tr('core.remindEnvelope'),
    text: tr('core.remindEnvelopeText'),
  },
  { id: 'payment', feature: 'saving', label: tr('core.remindBill'), text: tr('core.remindBillText') },
  {
    id: 'statement',
    feature: 'saving',
    label: tr('core.remindStatement'),
    text: tr('core.remindStatementText'),
  },
  {
    id: 'ike',
    feature: 'investing',
    label: tr('core.remindRelief'),
    text: tr('core.remindReliefText'),
  },
  {
    id: 'pit',
    feature: 'investing',
    label: tr('core.remindTax'),
    text: tr('core.remindTaxText'),
  },
  {
    id: 'price',
    feature: 'investing',
    label: tr('core.remindPrice'),
    text: tr('core.remindPriceText'),
  },
  { id: 'loan', feature: 'loans', label: tr('core.remindLoan'), text: tr('core.remindBillText') },
  {
    id: 'rate',
    feature: 'loans',
    label: tr('core.remindFixedRate'),
    text: tr('core.remindFixedRateText'),
  },
];

export interface DueReminder {
  key: string;
  kind: ReminderKind;
  text: string;
  /** The short name of its row on the dashboard and the words of its second line. */
  title: string;
  note: string | null;
  /** The day it is about. */
  date: string | null;
  amount: number | null;
  /** The day it showed first. */
  day: string;
  link: string | null;
  action: string | null;
  /** Opened from the menu already. */
  seen: boolean;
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

/** Reminders of the signed-in person for today, shared by the menu, the dashboard and the settings. */
@Injectable({ providedIn: 'root' })
export class Reminders {
  private readonly api = inject(Api);
  readonly state = signal<RemindersState | null>(null);
  /** Why the last reading failed, for `app-failure`. */
  readonly error = signal<unknown>(undefined);
  readonly reload = () => this.load(true);
  private loadedAt = 0;

  /** Asks again unless it did a moment ago; `force` after a change. */
  async load(force = false): Promise<void> {
    if (!force && Date.now() - this.loadedAt < 30_000) return;
    this.loadedAt = Date.now();
    try {
      this.state.set(await this.api.get<RemindersState>('reminders', { day: today() }));
      this.error.set(undefined);
    } catch (e) {
      this.loadedAt = 0;
      this.error.set(e);
    }
  }

  /** Ends a reminder; `reload` false leaves the list as it is until the caller loads it. */
  async close(key: string, reload = true): Promise<void> {
    await this.api.post('reminders/close', { key });
    if (reload) await this.load(true);
  }

  /** Brings back a reminder ended a moment ago. */
  async reopen(key: string): Promise<void> {
    await this.api.post('reminders/reopen', { key });
    await this.load(true);
  }

  /** Takes them off the counters of the menu; a failure only leaves the number there. */
  async see(keys: string[]): Promise<void> {
    if (!keys.length) return;
    this.state.update(
      (s) => s && { ...s, due: s.due.map((r) => (keys.includes(r.key) ? { ...r, seen: true } : r)) },
    );
    await this.api.post('reminders/seen', { keys }).catch(() => undefined);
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
