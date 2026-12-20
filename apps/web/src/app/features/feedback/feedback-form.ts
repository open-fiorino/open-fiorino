import { ChangeDetectionStrategy, Component, computed, inject, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, errorText, get } from '../../core/api';
import { Submit } from '../../core/submit';
import { Actions, Button, Card, Field, Form, Icon, type Option, Segmented, UiInput } from '../../ui';
import { type Item, type Kind, KINDS, TITLE_LABEL, voteLabel } from './model';
import { debounce } from '../../core/debounce';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

const VISIBILITY: Option<boolean>[] = [
  { value: true, label: tr('feedback.everyone') },
  { value: false, label: tr('feedback.adminOnly') },
];

/** "Napisz do nas": kind, title with similar reports to vote on instead, details and who sees it. */
@Component({
  selector: 'app-feedback-form',
  imports: [TranslocoPipe, Actions, Button, Card, Field, Form, FormsModule, Icon, Segmented, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card [heading]="'feedback.writeToUs' | transloco">
      <form [uiForm]="form" (submitted)="send()">
        <ui-segmented [label]="'common.kind' | transloco" [options]="kinds" [(value)]="kind" />
        <ui-field [label]="titleLabel()">
          <input uiInput name="title" required minlength="5" maxlength="120" [(ngModel)]="title" />
        </ui-field>
        @if (similar.value()?.length) {
          <div class="similar" role="group" [attr.aria-label]="'feedback.similar' | transloco">
            <p>{{ 'feedback.similarText' | transloco }}</p>
            @for (s of similar.value(); track s.id) {
              <button
                uiButton="secondary"
                [small]="true"
                type="button"
                [attr.aria-pressed]="s.voted"
                [attr.aria-label]="voteLabel(s)"
                (click)="vote(s)"
              >
                <span class="count num"><ui-icon name="vote" [size]="16" />{{ s.votes }}</span>
                <span class="text">{{ s.title }}</span>
              </button>
            }
          </div>
        }
        <ui-field [label]="'feedback.describe' | transloco" [hint]="'feedback.describeHint' | transloco">
          <textarea uiInput name="body" rows="4" maxlength="2000" [(ngModel)]="body"></textarea>
        </ui-field>
        <div class="who">
          <ui-segmented
            [label]="'feedback.whoSees' | transloco"
            [options]="visibility"
            [(value)]="isPublic"
          />
          <p class="meta">
            {{ isPublic() ? ('feedback.publicHint' | transloco) : ('feedback.privateHint' | transloco) }}
          </p>
        </div>
        <ui-actions class="wide">
          <button uiButton type="submit" [busy]="form.busy()">
            {{ isPublic() ? ('feedback.publish' | transloco) : ('feedback.sendToAdmin' | transloco) }}
          </button>
        </ui-actions>
      </form>
    </ui-card>
  `,
  styles: `
    form {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .similar {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 12px;
      border-radius: var(--radius);
      background: var(--info-soft);
    }
    .similar p {
      margin: 0;
      font-size: var(--type-m);
    }
    .similar button {
      justify-content: flex-start;
      gap: 10px;
      text-align: left;
      height: auto;
      min-height: 44px;
    }
    .similar button[aria-pressed='true'] .count {
      color: var(--focus);
    }
    .count {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      flex: none;
      font-weight: 500;
    }
    .text {
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .who {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .who p {
      margin: 0;
    }
  `,
})
export class FeedbackForm {
  private readonly api = inject(Api);
  readonly sent = output<Item>();
  readonly voted = output<void>();
  protected readonly voteLabel = voteLabel;
  protected readonly kinds: Option<Kind>[] = Object.entries(KINDS).map(([value, label]) => ({
    value: value as Kind,
    label,
  }));
  protected readonly visibility = VISIBILITY;
  protected readonly form = new Submit();
  protected readonly kind = signal<Kind>('idea');
  protected readonly title = signal('');
  protected readonly body = signal('');
  protected readonly isPublic = signal(true);
  protected readonly titleLabel = computed(() => TITLE_LABEL[this.kind()]);
  private readonly typed = signal('');

  protected readonly similar = get<Item[]>(() =>
    this.typed().length >= 4 ? { url: 'feedback/similar', query: { title: this.typed() } } : undefined,
  );

  constructor() {
    debounce(this.title, this.typed, 300);
  }

  protected async vote(item: Item) {
    try {
      await (item.voted
        ? this.api.delete(`feedback/${item.id}/vote`)
        : this.api.put(`feedback/${item.id}/vote`, {}));
    } catch (e) {
      this.form.fail(errorText(e));
    }
    this.similar.reload();
    this.voted.emit();
  }

  protected async send() {
    let item: Item | undefined;
    const body = { kind: this.kind(), title: this.title(), body: this.body(), public: this.isPublic() };
    if (!(await this.form.run(async () => (item = await this.api.post<Item>('feedback', body))))) return;
    this.title.set('');
    this.body.set('');
    this.form.success.set(item!.public ? tr('feedback.thanksPublic') : tr('feedback.thanksPrivate'));
    this.sent.emit(item!);
  }
}
