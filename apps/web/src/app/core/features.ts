import { computed, inject, Injectable, signal } from '@angular/core';
import type { IconName } from '../ui';
import { Api } from './api';

export type FeatureId = 'saving' | 'investing' | 'loans' | 'reports' | 'tax' | 'business' | 'chat';

/**
 * One description of every pillar and add-on, read by the menu, the start, the settings and the dashboard.
 * A screen or a dashboard card names the feature it belongs to; without one it is always there.
 */
export interface Feature {
  id: FeatureId;
  kind: 'pillar' | 'addon';
  label: string;
  /** One sentence: what it gives. */
  text: string;
  icon: IconName;
  /** An add-on of one pillar: switched in that pillar's settings and shown only while the pillar is on. */
  pillar?: 'saving' | 'investing' | 'loans';
}

export const FEATURES: Feature[] = [
  {
    id: 'saving',
    kind: 'pillar',
    label: 'Oszczędzanie',
    text: 'Wydatki z wyciągów, koperty, skarbonki i metody odkładania.',
    icon: 'envelope',
  },
  {
    id: 'investing',
    kind: 'pillar',
    label: 'Inwestowanie',
    text: 'Portfel u dowolnego maklera, wynik dzień po dniu i operacje na rachunkach.',
    icon: 'chart',
  },
  {
    id: 'loans',
    kind: 'pillar',
    label: 'Zobowiązania',
    text: 'Kredyty z harmonogramem i nadpłatami oraz stałe rachunki.',
    icon: 'home',
  },
  {
    id: 'reports',
    kind: 'addon',
    label: 'Raporty',
    text: 'Roczne podsumowanie majątku, wpływów, wydatków i kredytów.',
    icon: 'bars',
  },
  {
    id: 'tax',
    kind: 'addon',
    pillar: 'investing',
    label: 'Podatki',
    text: 'PIT-38 z rachunków maklerskich, liczony po kursach NBP.',
    icon: 'receipt',
  },
  {
    id: 'business',
    kind: 'addon',
    pillar: 'loans',
    label: 'Firmy',
    text: 'Rezerwa na podatki i ZUS oraz bezpieczna wypłata z firmy.',
    icon: 'briefcase',
  },
  {
    id: 'chat',
    kind: 'addon',
    label: 'Zapytaj Bilans',
    text: 'Pytania o własne liczby zadawane zwykłymi słowami.',
    icon: 'chat',
  },
];

export const PILLARS = FEATURES.filter((f) => f.kind === 'pillar');
export const ADDONS = FEATURES.filter((f) => f.kind === 'addon');
export const feature = (id: FeatureId) => FEATURES.find((f) => f.id === id)!;

export interface FeatureState {
  on: boolean;
  /** Switched off, but data came in since. */
  propose: boolean;
}

export interface DashboardLayout {
  order: string[];
  hidden: string[];
}

export interface Layout {
  features: Record<FeatureId, FeatureState>;
  dashboard: DashboardLayout | null;
}

/** The signed-in person's pillars, add-ons and dashboard layout, shared by the whole app. */
@Injectable({ providedIn: 'root' })
export class Features {
  private readonly api = inject(Api);
  readonly layout = signal<Layout | null>(null);
  private turn = 0;
  private writes: Promise<unknown> = Promise.resolve();
  readonly proposals = computed(() => FEATURES.filter((f) => this.layout()?.features[f.id]?.propose));

  /** Whether a screen or card of a feature shows; things without a feature always do. */
  on(id: FeatureId | undefined): boolean {
    return !id || !!this.layout()?.features[id]?.on;
  }

  async load(): Promise<void> {
    try {
      this.layout.set(await this.api.get<Layout>('layout'));
    } catch {
      // The menu keeps what it showed; the next navigation asks again.
    }
  }

  async set(patch: Partial<Record<FeatureId, boolean>>): Promise<void> {
    this.layout.set(await this.api.patch<Layout>('layout/features', patch));
  }

  async later(id: FeatureId): Promise<void> {
    this.layout.set(await this.api.post<Layout>(`layout/features/${id}/later`));
  }

  /** Shows the new order at once; the server's answer follows. */
  async arrange(dashboard: DashboardLayout | null): Promise<void> {
    const before = this.layout();
    const turn = ++this.turn;
    if (before && dashboard) this.layout.set({ ...before, dashboard });
    try {
      // One write at a time, so the server keeps the last order; only the last answer is shown.
      const write = this.writes.then(() =>
        dashboard
          ? this.api.put<Layout>('layout/dashboard', dashboard)
          : this.api.delete<Layout>('layout/dashboard'),
      );
      this.writes = write.catch(() => undefined);
      const saved = await write;
      if (turn === this.turn) this.layout.set(saved);
    } catch (e) {
      if (turn === this.turn) this.layout.set(before);
      throw e;
    }
  }

  forget(): void {
    this.layout.set(null);
  }
}
