import { ChangeDetectionStrategy, Component, inject, input, model, output, signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api } from '../../core/api';
import { tr } from '../../core/i18n';
import { attempt, type Note } from '../../core/submit';
import { Dialog, Notice } from '../../ui';
import type { Rule } from '../transactions/model';
import { RulesList } from '../transactions/rules-list';
import type { EnvelopeView } from './model';

/** Words of the home that lead to no envelope, such as those of income or of payments. */
export function otherWords(rules: Rule[], envelopes: EnvelopeView[]): Rule[] {
  const inside = new Set(envelopes.flatMap((e) => e.categories.map((c) => c.id)));
  return rules.filter((r) => !inside.has(r.categoryId));
}

/** The words outside envelopes in a window; one removed stops leading anywhere. */
@Component({
  selector: 'app-other-words',
  imports: [Dialog, Notice, RulesList, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'envelopes.otherWords' | transloco" [(open)]="open">
      <p class="meta">{{ 'envelopes.otherWordsLead' | transloco }}</p>
      @if (note(); as n) {
        <ui-notice [kind]="n.kind">{{ n.text }}</ui-notice>
      }
      @if (words().length) {
        <app-rules-list [rules]="words()" [editable]="canWrite()" (remove)="remove($event)" />
      } @else {
        <p>{{ 'envelopes.noOtherWords' | transloco }}</p>
      }
    </ui-dialog>
  `,
})
export class OtherWords {
  private readonly api = inject(Api);
  readonly open = model(false);
  readonly words = input<Rule[]>([]);
  readonly canWrite = input(false);
  readonly changed = output<void>();
  protected readonly note = signal<Note | null>(null);

  protected async remove(id: number) {
    const word = this.words().find((w) => w.id === id)?.pattern ?? '';
    const done = tr('envelopes.shopRemoved', { name: word });
    if (await attempt(this.note, () => this.api.delete(`bank/rules/${id}`), done)) this.changed.emit();
  }
}
