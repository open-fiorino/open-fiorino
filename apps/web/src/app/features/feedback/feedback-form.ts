import { ChangeDetectionStrategy, Component, computed, effect, inject, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, errorText, get } from '../../core/api';
import { Submit } from '../../core/submit';
import { Actions, Button, Card, Field, Form, Icon, type Option, Segmented, UiInput } from '../../ui';
import { type Item, type Kind, KINDS, TITLE_LABEL, voteLabel } from './model';

const VISIBILITY: Option<boolean>[] = [
  { value: true, label: 'Wszyscy na serwerze' },
  { value: false, label: 'Tylko administrator' },
];

/** "Napisz do nas": kind, title with similar reports to vote on instead, details and who sees it. */
@Component({
  selector: 'app-feedback-form',
  imports: [Actions, Button, Card, Field, Form, FormsModule, Icon, Segmented, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card heading="Napisz do nas">
      <form [uiForm]="form" (submitted)="send()">
        <ui-segmented label="Rodzaj" [options]="kinds" [(value)]="kind" />
        <ui-field [label]="titleLabel()">
          <input uiInput name="title" required minlength="5" maxlength="120" [(ngModel)]="title" />
        </ui-field>
        @if (similar.value()?.length) {
          <div class="similar" role="group" aria-label="Podobne zgłoszenia">
            <p>Podobne już jest. Zagłosuj zamiast dublować:</p>
            @for (s of similar.value(); track s.id) {
              <button
                uiButton="secondary"
                [small]="true"
                type="button"
                [attr.aria-pressed]="s.voted"
                [attr.aria-label]="voteLabel(s)"
                (click)="vote(s)"
              >
                <span class="count num"><ui-icon name="up" [size]="16" />{{ s.votes }}</span>
                <span class="text">{{ s.title }}</span>
              </button>
            }
          </div>
        }
        <ui-field label="Opisz dokładniej" hint="Nie wpisuj kwot ani numerów kont.">
          <textarea uiInput name="body" rows="4" maxlength="2000" [(ngModel)]="body"></textarea>
        </ui-field>
        <div class="who">
          <ui-segmented label="Kto zobaczy" [options]="visibility" [(value)]="isPublic" />
          <p class="meta">
            {{
              isPublic()
                ? 'Inni na tym serwerze zobaczą je bez Twojego imienia i mogą zagłosować.'
                : 'Zobaczy je tylko administrator, czyli pierwsze konto. Dobre przy problemach z Twoimi danymi.'
            }}
          </p>
        </div>
        <ui-actions class="wide">
          <button uiButton type="submit" [busy]="form.busy()">
            {{ isPublic() ? 'Opublikuj' : 'Wyślij do administratora' }}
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
      border-radius: 12px;
      background: var(--info-soft);
    }
    .similar p {
      margin: 0;
      font-size: 0.875rem;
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
      font-weight: 700;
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
    effect((done) => {
      const text = this.title().trim();
      const timer = setTimeout(() => this.typed.set(text), 300);
      done(() => clearTimeout(timer));
    });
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
    this.form.success.set(
      item!.public
        ? 'Dziękujemy! Zgłoszenie jest na liście publicznej.'
        : 'Dziękujemy! Odpowiedź pojawi się w zakładce Moje.',
    );
    this.sent.emit(item!);
  }
}
