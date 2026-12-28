import { ChangeDetectionStrategy, Component, computed, inject, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api, get, latest } from '../../core/api';
import { Failure } from '../../core/failure';
import { Submit } from '../../core/submit';
import { Actions, Button, Card, Field, Form, Notice, Skeleton, UiInput } from '../../ui';
import { BankConnection } from './bank-connection';
import { BankKey } from './bank-key';
import { type BankSyncInfo, goToBank } from './bank-sync-model';

/** Transactions straight from banks: first the person's own key, then a consent at each bank. */
@Component({
  selector: 'app-bank-sync',
  imports: [
    Actions,
    BankConnection,
    BankKey,
    Button,
    Card,
    Failure,
    Field,
    Form,
    FormsModule,
    Notice,
    Skeleton,
    TranslocoPipe,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    @if (shown(); as s) {
      @if (!s.enabled || !s.https) {
        <ui-card [heading]="'bankSync.heading' | transloco">
          <ui-notice kind="warning">
            {{ (s.enabled ? 'bankSync.needsHttps' : 'bankSync.secretMissing') | transloco }}
          </ui-notice>
        </ui-card>
      }
      @if (s.enabled && s.https && (!s.appId || changingKey())) {
        <app-bank-key [returnTo]="s.returnTo" [saved]="s.appId" (closed)="keySaved($event)" />
      } @else if (s.appId) {
        @for (c of s.connections; track c.id) {
          <app-bank-connection [connection]="c" (changed)="changed($event)" />
        }
        @if (s.enabled && s.https) {
          <ui-card
            [heading]="(s.connections.length ? 'bankSync.anotherBank' : 'bankSync.pickBank') | transloco"
          >
            @if (banks.value(); as list) {
              <form class="inline" [uiForm]="form" (submitted)="go()">
                <ui-field [label]="'bankSync.bank' | transloco">
                  <select uiInput name="bank" required [(ngModel)]="bank">
                    @for (b of list; track b.name) {
                      <option [value]="b.name">{{ b.name }}</option>
                    }
                  </select>
                </ui-field>
                <ui-actions>
                  <button [uiButton]="s.connections.length ? 'secondary' : 'primary'" [busy]="form.busy()">
                    {{ 'bankSync.goToBank' | transloco }}
                  </button>
                </ui-actions>
              </form>
            } @else if (banks.error()) {
              <app-failure small [of]="banks" />
            } @else {
              <ui-skeleton />
            }
          </ui-card>
        }
        <ui-card [heading]="'bankSync.key' | transloco">
          <p class="meta id">{{ 'bankSync.appId' | transloco }}: {{ s.appId }}</p>
          <form [uiForm]="keyForm" (submitted)="removeKey()">
            <ui-actions>
              @if (confirming()) {
                <button uiButton="danger" [busy]="keyForm.busy()">
                  {{ 'bankSync.confirmRemoveKey' | transloco }}
                </button>
              } @else {
                @if (s.enabled && s.https) {
                  <button uiButton="secondary" type="button" (click)="changingKey.set(true)">
                    {{ 'bankSync.changeKey' | transloco }}
                  </button>
                }
                <button uiButton="link" type="button" (click)="confirming.set(true)">
                  {{ 'bankSync.removeKey' | transloco }}
                </button>
              }
            </ui-actions>
          </form>
        </ui-card>
      }
    } @else if (info.error()) {
      <ui-card [heading]="'bankSync.heading' | transloco"><app-failure small [of]="info" /></ui-card>
    } @else {
      <ui-card><ui-skeleton /></ui-card>
    }
  `,
  styles: `
    .id {
      margin: 0;
      overflow-wrap: anywhere;
    }
  `,
})
export class BankSync {
  private readonly api = inject(Api);
  /** After transactions came, so the list of uploads can refresh. */
  readonly imported = output<void>();
  protected readonly info = get<BankSyncInfo>(() => ({ url: 'bank-sync' }));
  protected readonly shown = latest(this.info);
  protected readonly ready = computed(() => {
    const s = this.shown();
    return !!s?.enabled && s.https && !!s.appId;
  });
  protected readonly banks = get<{ name: string }[]>(() =>
    this.ready() ? { url: 'bank-sync/banks' } : undefined,
  );
  protected readonly bank = signal('');
  protected readonly form = new Submit();
  protected readonly keyForm = new Submit();
  protected readonly changingKey = signal(false);
  protected readonly confirming = signal(false);

  protected async go() {
    await this.form.run(() => goToBank(this.api, this.bank()));
  }

  protected keySaved(saved: boolean) {
    this.changingKey.set(false);
    if (!saved) return;
    this.info.reload();
    this.banks.reload();
  }

  protected changed(came: boolean) {
    this.info.reload();
    if (came) this.imported.emit();
  }

  protected async removeKey() {
    if (!(await this.keyForm.run(() => this.api.delete('bank-sync/key')))) return;
    this.confirming.set(false);
    this.info.reload();
  }
}
