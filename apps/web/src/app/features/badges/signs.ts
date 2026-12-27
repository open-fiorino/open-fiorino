import { computed, inject, Injectable, signal } from '@angular/core';
import { Api } from '../../core/api';
import { Features } from '../../core/features';
import { today } from '../../core/today';
import { type SignId, type Signs, type SignsOn, signView } from './model';

/** Signs of rules and streaks of the signed-in person, shared by the screens they stand on and the dashboard. */
@Injectable({ providedIn: 'root' })
export class BadgeSigns {
  private readonly api = inject(Api);
  private readonly features = inject(Features);
  readonly state = signal<Signs | null>(null);
  /** Hidden on this screen a moment ago: their place offers "Cofnij". */
  private readonly undoable = signal<ReadonlySet<SignId>>(new Set());
  private loadedAt = 0;

  readonly on = computed<SignsOn | null>(() => {
    const s = this.state();
    return s && !s.off && this.features.uses('badges') ? s : null;
  });
  readonly anyHidden = computed(
    () => !!this.on()?.rules?.some((r) => r.hidden) || !!this.on()?.streaks.some((s) => s.hidden),
  );

  view(id: SignId) {
    return signView(this.on(), id, this.undoable());
  }

  /** Asks again unless it did a moment ago; `force` after a change. */
  async load(force = false): Promise<void> {
    if (!force && Date.now() - this.loadedAt < 30_000) return;
    this.loadedAt = Date.now();
    try {
      this.state.set(await this.api.get<Signs>('badges/signs', { day: today() }));
      this.undoable.set(new Set());
    } catch {
      this.loadedAt = 0;
    }
  }

  async hide(id: SignId): Promise<void> {
    this.undoable.update((all) => new Set([...all, id]));
    this.mark(id, true);
    await this.api.post('badges/hide', { sign: id });
  }

  /** Brings one sign back, or all of them without `id`. */
  async show(id?: SignId): Promise<void> {
    if (id) {
      this.mark(id, false);
      await this.api.post('badges/show', { sign: id });
      return;
    }
    await this.api.post('badges/show', {});
    await this.load(true);
  }

  private mark(id: SignId, hidden: boolean) {
    this.state.update((s) =>
      !s || s.off
        ? s
        : {
            ...s,
            rules: s.rules?.map((r) => (r.id === id ? { ...r, hidden } : r)) ?? null,
            streaks: s.streaks.map((t) => (t.id === id ? { ...t, hidden } : t)),
          },
    );
  }
}
