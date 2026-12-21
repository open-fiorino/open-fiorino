import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api, get } from '../../core/api';
import { attempt, type Note } from '../../core/submit';
import { Notice } from '../../ui';
import type { Rule } from '../transactions/model';
import { RulesList } from '../transactions/rules-list';
import type { EnvelopeView } from './model';

/** Words of the home that lead to no envelope, such as those of income or of payments. */
@Component({
  selector: 'app-other-words',
  imports: [Notice, RulesList, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (words().length) {
      <section>
        <h3>{{ 'envelopes.otherWords' | transloco }}</h3>
        @if (note(); as n) {
          <ui-notice [kind]="n.kind">{{ n.text }}</ui-notice>
        }
        <app-rules-list [rules]="words()" [editable]="canWrite()" (remove)="remove($event)" />
      </section>
    }
  `,
  styles: `
    section {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
  `,
})
export class OtherWords {
  private readonly api = inject(Api);
  readonly envelopes = input<EnvelopeView[]>([]);
  readonly active = input(false);
  readonly canWrite = input(false);
  private readonly rules = get<Rule[]>(() => (this.active() ? { url: 'bank/rules' } : undefined));
  protected readonly words = computed(() => {
    const inside = new Set(this.envelopes().flatMap((e) => e.categories.map((c) => c.id)));
    return (this.rules.value() ?? []).filter((r) => !inside.has(r.categoryId));
  });
  protected readonly note = signal<Note | null>(null);

  protected async remove(id: number) {
    if (await attempt(this.note, () => this.api.delete(`bank/rules/${id}`))) this.rules.reload();
  }
}
