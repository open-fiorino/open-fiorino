import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  model,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api } from '../../core/api';
import { Submit } from '../../core/submit';
import { Actions, Button, Dialog, Field, Form, UiInput } from '../../ui';
import { type Item, type Status, STATUSES } from './model';
import { TranslocoPipe } from '@jsverse/transloco';

/** The administrator sets the status and writes the answer the author will read. */
@Component({
  selector: 'app-answer-dialog',
  imports: [TranslocoPipe, Actions, Button, Dialog, Field, Form, FormsModule, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'feedback.reply' | transloco" [(open)]="open">
      @if (item(); as i) {
        <p class="title">
          <strong>{{ i.title }}</strong>
        </p>
        @if (i.body) {
          <p class="meta">{{ i.body }}</p>
        }
        <form [uiForm]="form" (submitted)="save(i)">
          <ui-field [label]="'feedback.status' | transloco">
            <select uiInput name="status" [(ngModel)]="status">
              @for (s of statuses; track s[0]) {
                <option [value]="s[0]">{{ s[1].label }}</option>
              }
            </select>
          </ui-field>
          <ui-field [label]="'feedback.answer' | transloco" [hint]="'feedback.answerHint' | transloco">
            <textarea uiInput name="reply" rows="4" maxlength="2000" [(ngModel)]="reply"></textarea>
          </ui-field>
          <ui-actions>
            <button uiButton type="submit" [busy]="form.busy()">
              {{ 'feedback.saveAnswer' | transloco }}
            </button>
            <button uiButton="secondary" type="button" (click)="open.set(false)">
              {{ 'common.cancel' | transloco }}
            </button>
          </ui-actions>
        </form>
      }
    </ui-dialog>
  `,
  styles: `
    form {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .title {
      margin: 0 0 4px;
      overflow-wrap: anywhere;
    }
    .meta {
      margin: 0 0 16px;
      white-space: pre-line;
      overflow-wrap: anywhere;
    }
  `,
})
export class AnswerDialog {
  private readonly api = inject(Api);
  readonly item = input<Item | null>(null);
  readonly open = model(false);
  readonly saved = output<void>();
  protected readonly statuses = Object.entries(STATUSES);
  protected readonly form = new Submit();
  protected readonly status = signal<Status>('new');
  protected readonly reply = signal('');

  constructor() {
    effect(() => {
      const i = this.item();
      if (!i) return;
      this.form.reset();
      this.status.set(i.status);
      this.reply.set(i.reply);
    });
  }

  protected async save(i: Item) {
    const body = { status: this.status(), reply: this.reply() };
    if (!(await this.form.run(() => this.api.patch(`feedback/${i.id}`, body)))) return;
    this.open.set(false);
    this.saved.emit();
  }
}
