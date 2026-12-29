import { inject, Injectable, signal } from '@angular/core';
import { Auth } from '../core/auth';
import { Features } from '../core/features';
import { currentOf, featuresOf, groupOf, type NavGroup, type Pillar } from './nav';

/** What the sheet over the bottom menu of a phone lists: a pillar first, every pillar or the rest of the menu. */
export type Sheet = Pillar | 'pillars' | 'rest';

const KEY = 'openfiorino.last-screens';
type Visits = Partial<Record<Pillar | 'pillar', string>>;

/**
 * Where one was in each pillar during this visit, for the menu of a computer and of a phone; and on a phone which
 * sheet is open.
 */
@Injectable({ providedIn: 'root' })
export class Phone {
  private readonly auth = inject(Auth);
  private readonly features = inject(Features);
  private readonly query = matchMedia('(max-width: 960px)');
  /** The menu stands at the bottom, not at the side. */
  readonly on = signal(this.query.matches);
  readonly sheet = signal<Sheet | null>(null);
  /** The pillar of the last screen in one. */
  readonly pillar = signal<Pillar | null>(null);

  constructor() {
    this.query.addEventListener('change', (e) => this.on.set(e.matches));
  }

  /** The screen left in a pillar, while it is on and in the menu; else the first one of the pillar. */
  open(group: NavGroup): string {
    const last = group.pillar && this.read()[group.pillar];
    return last && featuresOf(last).every((f) => this.features.on(f)) && currentOf(last, group.items)
      ? last
      : group.items[0]!.path;
  }

  visit(url: string) {
    const visits = this.read();
    this.pillar.set((visits.pillar as Pillar | undefined) ?? null);
    const group = groupOf(url);
    if (!group?.pillar) return;
    this.pillar.set(group.pillar);
    try {
      sessionStorage.setItem(
        this.key(),
        JSON.stringify({ ...visits, [group.pillar]: url, pillar: group.pillar }),
      );
    } catch {
      // Without storage a pillar opens at its first screen.
    }
  }

  private key() {
    return `${KEY}.${this.auth.user()?.id}`;
  }

  private read(): Visits {
    try {
      return JSON.parse(sessionStorage.getItem(this.key()) ?? '{}');
    } catch {
      return {};
    }
  }
}
