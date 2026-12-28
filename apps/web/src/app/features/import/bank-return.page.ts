import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api, errorText } from '../../core/api';
import { Header } from '../../shell/header';
import { Button, Card, Notice, Skeleton } from '../../ui';

/**
 * Where a bank sends the person back. The code from the address opens the consent; accounts known from before are
 * fetched at once, as a bank gives its whole history only for a short time after the consent.
 */
@Component({
  selector: 'app-bank-return-page',
  imports: [Button, Card, Header, Notice, RouterLink, Skeleton, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    <app-header [heading]="'bankSync.heading' | transloco" />
    <ui-card>
      @if (error()) {
        <ui-notice kind="error">{{ error() }}</ui-notice>
        <div class="row">
          <a uiButton routerLink="/import" [queryParams]="back" replaceUrl>{{
            'bankSync.backToBanks' | transloco
          }}</a>
        </div>
      } @else {
        <p role="status">{{ (fetching() ? 'bankSync.fetchingLong' : 'bankSync.opening') | transloco }}</p>
        <ui-skeleton [block]="120" />
      }
    </ui-card>
  `,
  styles: `
    p {
      margin: 0;
    }
  `,
})
export class BankReturnPage {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  protected readonly back = { source: 'connect' };
  protected readonly error = signal('');
  protected readonly fetching = signal(false);

  constructor() {
    const query = inject(ActivatedRoute).snapshot.queryParamMap;
    const state = query.get('state');
    if (state) void this.finish(state, query.get('error') ? null : query.get('code'));
    // Opened by a reminder, not by a bank.
    else void this.router.navigate(['/import'], { queryParams: this.back, replaceUrl: true });
  }

  private async finish(state: string, code: string | null) {
    try {
      const { id, waiting } = await this.api.post<{ id: number; waiting: boolean }>('bank-sync/finish', {
        state,
        ...(code ? { code } : {}),
      });
      if (!waiting) {
        this.fetching.set(true);
        // What went wrong with it stands at the connection.
        await this.api.post(`bank-sync/connections/${id}/fetch`).catch(() => undefined);
      }
      await this.router.navigate(['/import'], { queryParams: this.back, replaceUrl: true });
    } catch (e) {
      this.error.set(errorText(e));
    }
  }
}
