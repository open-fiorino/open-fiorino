import { inject, Injectable, signal } from '@angular/core';
import { Auth } from '../core/auth';
import { at, groupOf, type Pillar } from './nav';

/** What the sheet over the bottom menu of a phone lists: a pillar first, every pillar or the rest of the menu. */
export type Sheet = Pillar | 'pillars' | 'rest';

const KEY = 'bilans.last-screens';

/** The menu of a phone, shared by its bar and the header: which sheet is open and where one was in each pillar. */
@Injectable({ providedIn: 'root' })
export class Phone {
  private readonly auth = inject(Auth);
  private readonly query = matchMedia('(max-width: 960px)');
  /** The menu stands at the bottom, not at the side. */
  readonly on = signal(this.query.matches);
  readonly sheet = signal<Sheet | null>(null);

  constructor() {
    this.query.addEventListener('change', (e) => this.on.set(e.matches));
  }

  /** The screen left in a pillar, for as long as the visit lasts. */
  last(pillar: Pillar): string | null {
    return this.read()[pillar] ?? null;
  }

  visit(url: string) {
    const group = groupOf(url);
    if (!group?.pillar || (group.settings && at(url, group.settings.path))) return;
    try {
      sessionStorage.setItem(this.key(), JSON.stringify({ ...this.read(), [group.pillar]: url }));
    } catch {
      // Without storage a pillar opens at its first screen.
    }
  }

  private key() {
    return `${KEY}.${this.auth.user()?.id}`;
  }

  private read(): Partial<Record<Pillar, string>> {
    try {
      return JSON.parse(sessionStorage.getItem(this.key()) ?? '{}');
    } catch {
      return {};
    }
  }
}
