import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api } from '../../core/api';
import { tr } from '../../core/i18n';
import { Submit } from '../../core/submit';
import { Actions, Button, Card, Check, Field, FileDrop, Form, HowTo, LinkBox, UiInput } from '../../ui';
import { appIdOf } from './bank-sync-model';

/** The person's own key of Enable Banking. Nothing is asked there before they agree and save it. */
@Component({
  selector: 'app-bank-key',
  imports: [
    Actions,
    Button,
    Card,
    Check,
    Field,
    FileDrop,
    Form,
    FormsModule,
    HowTo,
    LinkBox,
    TranslocoPipe,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card [heading]="'bankSync.heading' | transloco">
      <ui-how-to uiCardActions [heading]="'bankSync.howKey' | transloco" scene="accounts" [steps]="steps">
        <p class="meta">{{ 'bankSync.howKeyNote' | transloco }}</p>
        <a href="https://enablebanking.com/cp/applications" target="_blank" rel="noopener">{{
          'bankSync.openPanel' | transloco
        }}</a>
      </ui-how-to>
      <form [uiForm]="form" (submitted)="save()">
        <div class="return">
          <strong>{{ 'bankSync.returnTo' | transloco }}</strong>
          <ui-link-box [link]="returnTo()" />
        </div>
        <ui-file-drop
          [heading]="'bankSync.dropKey' | transloco"
          [hint]="fileName() || ('bankSync.keyHint' | transloco)"
          accept=".pem,.key"
          (files)="take($event)"
        />
        <ui-field [label]="'bankSync.appId' | transloco">
          <input uiInput name="appId" autocomplete="off" spellcheck="false" required [(ngModel)]="appId" />
        </ui-field>
        <ui-check
          [label]="'bankSync.agree' | transloco"
          [hint]="'bankSync.agreeText' | transloco"
          [(checked)]="agreed"
        />
        <ui-actions>
          <button uiButton [busy]="form.busy()">{{ 'common.save' | transloco }}</button>
          @if (saved()) {
            <button uiButton="link" type="button" (click)="closed.emit(false)">
              {{ 'common.cancel' | transloco }}
            </button>
          }
        </ui-actions>
      </form>
    </ui-card>
  `,
  styles: `
    .return {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    strong {
      font-weight: 500;
    }
  `,
})
export class BankKey {
  private readonly api = inject(Api);
  readonly returnTo = input.required<string>();
  /** The application saved before, when the key is being changed. */
  readonly saved = input<string | null>(null);
  /** True after a save. */
  readonly closed = output<boolean>();
  protected readonly steps = [tr('bankSync.keyStep1'), tr('bankSync.keyStep2'), tr('bankSync.keyStep3')];
  protected readonly form = new Submit();
  protected readonly appId = linkedSignal(() => this.saved() ?? '');
  protected readonly agreed = signal(false);
  protected readonly fileName = signal('');
  private privateKey = '';

  protected async take([file]: File[]) {
    if (!file) return;
    this.form.reset();
    // A key takes a few kilobytes; anything longer is another file.
    if (file.size > 20_000) return this.form.fail(tr('bankSync.notKey'));
    this.privateKey = await file.text();
    this.fileName.set(file.name);
    const id = appIdOf(file.name);
    if (id) this.appId.set(id);
  }

  protected async save() {
    if (!this.privateKey) return this.form.fail(tr('bankSync.addKeyFile'));
    if (!this.agreed()) return this.form.fail(tr('bankSync.agreeFirst'));
    const body = { appId: this.appId().trim(), privateKey: this.privateKey, agreed: true };
    if (!(await this.form.run(() => this.api.put('bank-sync/key', body)))) return;
    this.privateKey = '';
    this.closed.emit(true);
  }
}
