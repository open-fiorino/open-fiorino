import { ChangeDetectionStrategy, Component, computed, inject, output, signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api, get, latest } from '../../core/api';
import { tr } from '../../core/i18n';
import { Submit } from '../../core/submit';
import { Button, Card, Check, Notice } from '../../ui';

interface Proposal {
  declined: boolean;
  items: { id: string; name: string; fixed: boolean; categories: { id: number; name: string }[] }[];
}

/** A home from before one envelope was one category is asked once which categories to join. */
@Component({
  selector: 'app-join-proposal',
  imports: [Button, Card, Check, Notice, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (shown()) {
      <ui-card [heading]="'envelopes.joinHeading' | transloco" [lead]="'envelopes.joinLead' | transloco">
        @for (i of data()!.items; track i.id) {
          <ui-check
            [label]="names(i.categories) + ' → ' + i.name"
            [checked]="!left().includes(i.id)"
            (checkedChange)="toggle(i.id, $event)"
          />
        }
        @if (act.message()) {
          <ui-notice kind="error">{{ act.message() }}</ui-notice>
        }
        <div class="row">
          <button uiButton type="button" [busy]="act.busy()" [disabled]="!picked().length" (click)="join()">
            {{ 'envelopes.join' | transloco }}
          </button>
          <button uiButton="link" type="button" (click)="decline()">
            {{ 'envelopes.joinDecline' | transloco }}
          </button>
        </div>
      </ui-card>
    }
  `,
  styles: `
    :host {
      display: contents;
    }
  `,
})
export class JoinProposal {
  private readonly api = inject(Api);
  protected readonly act = new Submit();
  readonly saved = output<{ text: string; undo: () => Promise<unknown> }>();

  private readonly answer = get<Proposal>(() => ({ url: 'envelopes/join' }));
  protected readonly data = latest(this.answer);
  protected readonly shown = computed(() => !!this.data()?.items.length && !this.data()!.declined);
  protected readonly left = signal<string[]>([]);
  protected readonly picked = computed(() =>
    (this.data()?.items ?? []).map((i) => i.id).filter((id) => !this.left().includes(id)),
  );
  protected readonly names = (cs: { name: string }[]) => cs.map((c) => c.name).join(', ');

  protected toggle(id: string, on: boolean) {
    this.left.update((l) => (on ? l.filter((x) => x !== id) : [...l, id]));
  }

  protected async join() {
    if (!(await this.act.run(() => this.api.post('envelopes/join', { items: this.picked() })))) return;
    this.answer.reload();
    this.saved.emit({
      text: tr('envelopes.joined'),
      undo: async () => {
        await this.api.post('envelopes/join/undo');
        this.answer.reload();
      },
    });
  }

  protected async decline() {
    if (await this.act.run(() => this.api.post('envelopes/join/decline'))) this.answer.reload();
  }
}
