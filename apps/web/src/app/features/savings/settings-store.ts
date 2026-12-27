import { computed, inject, Injectable, signal } from '@angular/core';
import { Api, get } from '../../core/api';
import { Auth } from '../../core/auth';
import { Features } from '../../core/features';
import { tr } from '../../core/i18n';
import { Submit } from '../../core/submit';
import { today } from '../../core/today';
import { type AddOn, isBudget, type MethodId, type Methods, type Overview } from './model';

/** The methods of the home on the settings of Saving: what is on, changes with one undo. */
@Injectable()
export class SavingSettingsStore {
  private readonly api = inject(Api);
  private readonly features = inject(Features);
  readonly canWrite = inject(Auth).canWrite;
  readonly day = today();
  readonly data = get<Overview>(() => ({ url: 'savings', query: { day: this.day } }));
  readonly methods = computed(() => (this.data.hasValue() ? this.data.value()?.methods : undefined));
  /** Buttons outside a form: switching methods on and off, undo. */
  readonly act = new Submit();
  readonly message = signal('');
  /** Settings before the last change, for "Undo". */
  readonly previous = signal<Methods | null>(null);

  isOn(id: MethodId): boolean {
    const m = this.methods();
    if (!m) return false;
    return isBudget(id) ? m.budget === id : m[id as AddOn];
  }

  async change(body: Record<string, unknown>, message: string, state = this.act): Promise<boolean> {
    const before = this.methods() ?? null;
    if (!(await state.run(() => this.api.put('savings', body)))) return false;
    this.previous.set(before);
    this.message.set(message);
    this.data.reload();
    void this.features.load();
    return true;
  }

  async undo() {
    const p = this.previous();
    if (!p) return;
    const { payFirstDone: _a, week52Done: _b, week52Start, week52Down, ...rest } = p;
    const now = this.methods();
    const body = {
      ...rest,
      ...(week52Start && week52Start !== now?.week52Start ? { week52Start } : {}),
      ...(week52Down !== now?.week52Down ? { week52Down } : {}),
    };
    if (await this.act.run(() => this.api.put('savings', body))) {
      this.previous.set(null);
      this.message.set(tr('savings.previousRestored'));
      this.data.reload();
      void this.features.load();
    }
  }
}
