import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api } from '../../core/api';
import { tr } from '../../core/i18n';
import { attempt, type Note } from '../../core/submit';
import { Actions, Button, Card, Check, DayPipe, Facts, moment, Notice } from '../../ui';
import { BankAssign } from './bank-assign';
import { broughtText, type Connection, type Fetched, goToBank, nameOf, waiting } from './bank-sync-model';

/** One bank the person connected: its accounts, the last fetch and the end of the consent. */
@Component({
  selector: 'app-bank-connection',
  imports: [Actions, BankAssign, Button, Card, Check, DayPipe, Facts, Notice, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let c = connection();
    <ui-card [heading]="c.bank">
      @if (assigning()) {
        <app-bank-assign [connection]="c" [busy]="fetching()" (saved)="assigned()">
          @if (!waits()) {
            <button uiButton="link" type="button" (click)="changing.set(false)">
              {{ 'common.cancel' | transloco }}
            </button>
          }
        </app-bank-assign>
      } @else {
        <dl uiFacts>
          @for (a of c.accounts; track a.id) {
            <dt>{{ nameOf(a) }}</dt>
            <dd>{{ a.skipped ? ('bankSync.skipped' | transloco) : a.accountName }}</dd>
          }
          <dt>{{ 'bankSync.lastFetch' | transloco }}</dt>
          <dd>
            @if (c.fetchedAt; as at) {
              {{ moment(at) }}
              @if (!note()) {
                <span class="meta">{{ c.error || broughtText(c) }}</span>
              }
            } @else {
              {{ 'bankSync.notYet' | transloco }}
            }
          </dd>
          <dt>{{ 'bankSync.consentUntil' | transloco }}</dt>
          <dd>{{ c.expired ? ('bankSync.ended' | transloco) : (c.validUntil | day) }}</dd>
        </dl>
        @if (!c.expired) {
          <ui-check
            [label]="'bankSync.daily' | transloco"
            [checked]="c.automatic"
            (checkedChange)="setAutomatic($event)"
          />
        }
      }
      @if (note(); as n) {
        <ui-notice [kind]="n.kind">{{ n.text }}</ui-notice>
      } @else if (c.expired) {
        <ui-notice kind="warning">{{ 'bankSync.renewText' | transloco }}</ui-notice>
      }
      <ui-actions>
        @if (c.expired) {
          <button uiButton type="button" [busy]="leaving()" (click)="renew()">
            {{ 'bankSync.renew' | transloco }}
          </button>
        } @else if (!assigning()) {
          <button uiButton type="button" [busy]="fetching()" (click)="fetch()">
            {{ (fetching() ? 'bankSync.fetching' : 'bankSync.fetchNow') | transloco }}
          </button>
          <button uiButton="secondary" type="button" [busy]="leaving()" (click)="renew()">
            {{ 'bankSync.renew' | transloco }}
          </button>
          <button uiButton="link" type="button" (click)="changing.set(true)">
            {{ 'bankSync.changeAccounts' | transloco }}
          </button>
        }
        @if (confirming()) {
          <button uiButton="danger" type="button" (click)="disconnect()">
            {{ 'bankSync.confirmDisconnect' | transloco }}
          </button>
        } @else {
          <button uiButton="link" type="button" (click)="confirming.set(true)">
            {{ 'bankSync.disconnect' | transloco }}
          </button>
        }
      </ui-actions>
    </ui-card>
  `,
})
export class BankConnection {
  private readonly api = inject(Api);
  readonly connection = input.required<Connection>();
  /** After anything changed; true when transactions came. */
  readonly changed = output<boolean>();
  protected readonly nameOf = nameOf;
  protected readonly moment = moment;
  protected readonly broughtText = broughtText;
  protected readonly note = signal<Note | null>(null);
  protected readonly fetching = signal(false);
  protected readonly leaving = signal(false);
  protected readonly changing = signal(false);
  protected readonly confirming = signal(false);
  protected readonly waits = computed(
    () => !this.connection().expired && this.connection().accounts.some(waiting),
  );
  protected readonly assigning = computed(() => this.waits() || this.changing());

  protected async assigned() {
    await this.fetch();
    this.changing.set(false);
  }

  protected async fetch() {
    if (this.fetching()) return;
    this.fetching.set(true);
    this.note.set(null);
    let got: Fetched | null = null;
    await attempt(this.note, async () => {
      got = await this.api.post<Fetched>(`bank-sync/connections/${this.connection().id}/fetch`);
      const { error } = got;
      this.note.set({ kind: error ? 'error' : 'success', text: error || broughtText(got) });
    });
    this.fetching.set(false);
    this.changed.emit(!!(got as Fetched | null)?.rowsNew);
  }

  protected async renew() {
    this.leaving.set(true);
    if (!(await attempt(this.note, () => goToBank(this.api, this.connection().bank))))
      this.leaving.set(false);
  }

  protected async setAutomatic(automatic: boolean) {
    const url = `bank-sync/connections/${this.connection().id}`;
    const done = tr(automatic ? 'bankSync.dailyOn' : 'bankSync.dailyOff');
    await attempt(this.note, () => this.api.patch(url, { automatic }), done);
    // Also after a failure, so the box shows what is saved.
    this.changed.emit(false);
  }

  protected async disconnect() {
    this.confirming.set(false);
    const url = `bank-sync/connections/${this.connection().id}`;
    if (await attempt(this.note, () => this.api.delete(url))) this.changed.emit(false);
  }
}
