import { computed, inject, Injectable, linkedSignal, signal } from '@angular/core';
import type { IconName } from '../ui';
import { Api } from './api';
import { tr } from './i18n';
import { remembered } from './remembered';

export type FeatureId = 'saving' | 'investing' | 'loans' | 'reports' | 'tax' | 'business';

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
  /** An add-on of one pillar: shown only while the pillar is on. */
  pillar?: 'saving' | 'investing' | 'loans';
}

const FEATURES: Feature[] = [
  {
    id: 'saving',
    kind: 'pillar',
    label: tr('core.savingName'),
    text: tr('core.savingText'),
    icon: 'envelope',
  },
  {
    id: 'investing',
    kind: 'pillar',
    label: tr('core.investingName'),
    text: tr('core.investingText'),
    icon: 'results',
  },
  {
    id: 'loans',
    kind: 'pillar',
    label: tr('core.debtsName'),
    text: tr('core.debtsText'),
    icon: 'loans',
  },
  {
    id: 'reports',
    kind: 'addon',
    label: tr('core.reportsName'),
    text: tr('core.reportsText'),
    icon: 'reports',
  },
  {
    id: 'tax',
    kind: 'addon',
    pillar: 'investing',
    label: tr('core.taxName'),
    text: tr('core.taxText'),
    icon: 'taxes',
  },
  {
    id: 'business',
    kind: 'addon',
    pillar: 'loans',
    label: tr('core.businessName'),
    text: tr('core.businessText'),
    icon: 'briefcase',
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

/**
 * An entry of the menu that depends on the saving method of the household, or on badges being shown.
 * `budget`: any budget, not none; `bills`: payments, part of any budget and an add-on without one.
 */
export type Method = 'envelopes' | '503020' | 'budget' | 'jars' | 'bills' | 'badges';

export interface Layout {
  features: Record<FeatureId, FeatureState>;
  dashboard: DashboardLayout | null;
  saving: { budget: 'envelopes' | '503020' | 'none'; jars: boolean; bills: boolean };
  badges: boolean;
}

/** The signed-in person's pillars, add-ons and dashboard layout, shared by the whole app. */
@Injectable({ providedIn: 'root' })
export class Features {
  private readonly api = inject(Api);
  /** The last menu of this person stands until the server answers. */
  readonly layout = linkedSignal<number | null, Layout | null>({
    source: () => this.user(),
    computation: (user) => (user === null ? null : remembered.get<Layout>(user, 'layout')),
  });
  /** Set by `Auth`, which knows who is signed in. */
  readonly user = signal<number | null>(null);
  private turn = 0;
  private writes: Promise<unknown> = Promise.resolve();
  readonly proposals = computed(() => FEATURES.filter((f) => this.layout()?.features[f.id]?.propose));

  /** Whether a screen or card of a feature shows; things without a feature always do. */
  on(id: FeatureId | undefined): boolean {
    return !id || !!this.layout()?.features[id]?.on;
  }

  /** Whether the household uses a method; anything without one always shows. */
  uses(method: Method | undefined): boolean {
    if (method === 'badges') return this.layout()?.badges ?? true;
    const saving = this.layout()?.saving;
    if (!method || !saving) return true;
    if (method === 'budget') return saving.budget !== 'none';
    if (method === 'jars' || method === 'bills') return saving[method] ?? true;
    return saving.budget === method;
  }

  /** The household keeps a budget: envelopes or 50/30/20. */
  readonly budgeting = computed(() => this.uses('budget'));
  /** Payments show: with any budget, and without one when ticked. */
  readonly bills = computed(() => this.uses('bills'));

  async load(): Promise<void> {
    try {
      this.keep(await this.api.get<Layout>('layout'));
    } catch {
      // The menu keeps what it showed; the next navigation asks again.
    }
  }

  /** Changes a saving method of the household, such as the budget, and loads the menu again. */
  async setSaving(patch: { budget?: 'envelopes'; bills?: boolean }): Promise<void> {
    await this.api.put('savings', patch);
    await this.load();
  }

  async set(patch: Partial<Record<FeatureId, boolean>>): Promise<void> {
    this.keep(await this.api.patch<Layout>('layout/features', patch));
  }

  async later(id: FeatureId): Promise<void> {
    this.keep(await this.api.post<Layout>(`layout/features/${id}/later`));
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
      if (turn === this.turn) this.keep(saved);
    } catch (e) {
      if (turn === this.turn) this.layout.set(before);
      throw e;
    }
  }

  private keep(layout: Layout) {
    this.layout.set(layout);
    const user = this.user();
    if (user !== null) remembered.set(user, 'layout', layout);
  }

  forget(): void {
    this.user.set(null);
    this.layout.set(null);
  }
}
