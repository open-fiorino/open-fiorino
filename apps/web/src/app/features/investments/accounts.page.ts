import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { Auth } from '../../core/auth';
import { Features } from '../../core/features';
import { tr } from '../../core/i18n';
import { urlState } from '../../core/url-state';
import { Button, Card, Empty, Icon, Notice } from '../../ui';
import { RemovedNotice, RemoveDialog, type Thing } from '../removal/removal';
import { Limits } from '../tax/limits';
import { AccountDialog } from './account-dialog';
import { AccountGroups } from './account-groups';
import { type Account, WRAPPERS } from './model';
import { InvestmentsStore } from './store';

/** Every account with its value, where they are added, named and removed, then the limits of the tax-free ones. */
@Component({
  selector: 'app-accounts-page',
  imports: [
    AccountDialog,
    AccountGroups,
    Button,
    Card,
    Empty,
    Icon,
    Limits,
    Notice,
    RemovedNotice,
    RemoveDialog,
    TranslocoPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    <app-removed-notice kind="broker" (restored)="store.reload()" />
    @if (message()) {
      <ui-notice kind="success">{{ message() }}</ui-notice>
    }
    @if (stated()) {
      <ui-notice>
        {{ 'investments.statedExplained' | transloco }}
      </ui-notice>
    }
    <ui-card
      [heading]="'investments.accounts' | transloco"
      [lead]="store.accounts().length ? ('investments.accountsLead' | transloco) : ''"
    >
      @if (canWrite()) {
        <button
          uiCardActions
          uiButton="secondary"
          [small]="true"
          type="button"
          (click)="url.set({ edit: '', new: 'regular' })"
        >
          <ui-icon name="plus" [size]="18" />{{ 'investments.addAccount' | transloco }}
        </button>
      }
      @if (store.accounts().length) {
        <app-account-groups
          [accounts]="store.accounts()"
          [selected]="store.account()"
          [currency]="store.unit()"
          [editable]="true"
          (pick)="open($event)"
          (edit)="url.set({ edit: '' + $event.id, new: '' })"
        />
      } @else {
        <ui-empty
          small
          scene="accounts"
          [heading]="'investments.noAccounts' | transloco"
          [text]="'investments.noAccountsText' | transloco"
        />
      }
    </ui-card>
    @if (features.on('tax')) {
      <app-limits />
    }
    @if (canWrite()) {
      <app-account-dialog
        [account]="edited()"
        [kind]="kind()"
        [(open)]="editing"
        (saved)="saved($event)"
        (remove)="remove($event)"
      />
    }
    @if (picked(); as t) {
      <app-remove-dialog [thing]="t" [(open)]="removing" (removed)="message.set(''); store.reload()" />
    }
  `,
})
export class AccountsPage {
  protected readonly store = inject(InvestmentsStore);
  protected readonly features = inject(Features);
  protected readonly canWrite = inject(Auth).canWrite;
  private readonly router = inject(Router);
  /** The open window: `?edit=4` changes an account, `?new=ike` adds one of that kind. */
  protected readonly url = urlState({ edit: '', new: '' });
  protected readonly kind = computed(() => WRAPPERS.find((w) => w.value === this.url().new)?.value ?? null);
  protected readonly edited = computed(
    () =>
      (this.store.p()?.accounts ?? []).find((a) => a.canChange && String(a.id) === this.url().edit) ?? null,
  );
  protected readonly editing = signal(false);
  protected readonly message = signal('');
  protected readonly picked = signal<Thing | null>(null);
  protected readonly removing = signal(false);
  protected readonly stated = computed(() => this.store.accounts().some((a) => a.stated));

  private added = false;

  constructor() {
    effect(() => {
      if (this.edited() || this.kind()) this.editing.set(true);
    });
    // Closed: the address no longer asks for it.
    effect(() => {
      if (!this.editing() && untracked(() => this.edited() || this.kind())) {
        this.url.set({ edit: '', new: '' });
        if (!this.added) this.store.waiting.set(false);
        this.added = false;
      }
    });
  }

  protected open(id: number) {
    void this.router.navigate(['/investments'], { queryParams: { account: id } });
  }

  protected saved(added: boolean) {
    this.added = added;
    this.message.set(added ? tr('investments.accountAdded') : tr('common.changesSaved'));
    this.store.reload();
  }

  protected remove(a: Account) {
    this.picked.set({ kind: 'broker', id: a.id, name: a.name });
    this.removing.set(true);
  }
}
