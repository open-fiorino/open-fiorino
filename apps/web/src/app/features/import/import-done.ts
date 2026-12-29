import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { type Params, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { shownText } from '../../core/amounts';
import { tr } from '../../core/i18n';
import { Button, Details, Icon, Notice, plural, Scene } from '../../ui';

/** What came of one file: where its rows went, or why it could not be read. */
export interface FileOutcome {
  file: string;
  error?: string;
  saved?: {
    kind: 'broker' | 'bank' | 'loan';
    accountId: number;
    accountName: string;
    rowsNew: number;
    rowsDup: number;
    warnings: string[];
  };
}
type Saved = NonNullable<FileOutcome['saved']>;

/** The screen of an account, a brokerage account or a loan. */
const linkOf = (s: Saved): { path: string; query: Params } =>
  s.kind === 'loan'
    ? { path: `/loans/${s.accountId}`, query: { view: 'schedule' } }
    : s.kind === 'bank'
      ? { path: `/accounts/${s.accountId}`, query: {} }
      : { path: '/investments', query: { account: s.accountId } };

/** The whole screen after an import: what was added, then another file or the account it went to. */
@Component({
  selector: 'app-import-done',
  imports: [Button, Details, Icon, Notice, RouterLink, Scene, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section aria-live="polite" data-testid="import-done">
      <ui-scene name="imported" [size]="200" />
      <h2>{{ heading() }}</h2>
      <p>{{ text() }}</p>
      @if (saved().length > 1) {
        <ul>
          @for (s of saved(); track $index) {
            <li>
              <a [routerLink]="link(s).path" [queryParams]="link(s).query">{{ s.accountName }}</a>
              <span class="meta">{{ count(s) }}</span>
            </li>
          }
        </ul>
      }
      @for (f of failed(); track $index) {
        <ui-notice kind="error"
          ><strong>{{ f.file }}</strong
          ><br />{{ f.error }}</ui-notice
        >
      }
      <div class="buttons">
        <button uiButton="secondary" type="button" (click)="again.emit()">
          <ui-icon name="import" [size]="18" />{{ 'import.another' | transloco }}
        </button>
        <a uiButton [routerLink]="target().path" [queryParams]="target().query">{{ targetLabel() }}</a>
      </div>
      @if (warnings().length) {
        <ui-details [label]="'import.remarks' | transloco: { count: warnings().length }">
          @for (w of warnings(); track $index) {
            <p>{{ w }}</p>
          }
        </ui-details>
      }
    </section>
  `,
  styles: `
    section {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 14px;
      min-height: min(640px, calc(100dvh - 220px));
      padding: 24px 16px;
      text-align: center;
    }
    h2 {
      font-size: var(--type-2xl);
      overflow-wrap: anywhere;
    }
    p {
      max-width: 52ch;
      margin: 0;
      color: var(--text-2);
      overflow-wrap: anywhere;
    }
    ul {
      display: flex;
      flex-direction: column;
      gap: 6px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 2px 10px;
      overflow-wrap: anywhere;
    }
    ui-notice {
      width: min(560px, 100%);
      text-align: left;
    }
    .buttons {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 12px;
      margin-top: 10px;
    }
    ui-details {
      width: min(560px, 100%);
      text-align: left;
    }
    @media (max-width: 480px) {
      .buttons {
        flex-direction: column-reverse;
        align-self: stretch;
      }
    }
  `,
})
export class ImportDone {
  readonly outcomes = input.required<FileOutcome[]>();
  readonly again = output();
  protected readonly link = linkOf;
  protected readonly saved = computed(() => this.outcomes().flatMap((o) => o.saved ?? []));
  protected readonly failed = computed(() => this.outcomes().filter((o) => o.error));
  protected readonly warnings = computed(() =>
    this.saved().flatMap((s) => s.warnings.map((w) => shownText(w))),
  );
  private readonly fresh = computed(() => this.saved().reduce((n, s) => n + s.rowsNew, 0));
  private readonly known = computed(() => this.saved().reduce((n, s) => n + s.rowsDup, 0));
  protected readonly heading = computed(() =>
    this.fresh() ? tr('import.doneHeading') : tr('import.nothingNew'),
  );
  protected readonly text = computed(() => {
    const [first, ...more] = this.saved();
    if (first!.kind === 'loan' && !more.length) return tr('import.doneLoan', { name: first!.accountName });
    const names = [...new Set(this.saved().map((s) => s.accountName))];
    const known = plural(this.known(), 'import.operationCount');
    if (!this.fresh()) return tr('import.allKnown', { known });
    const added = plural(this.fresh(), 'import.operationCount');
    const where =
      names.length === 1
        ? tr('import.doneOne', { added, name: names[0]! })
        : tr('import.doneMany', { added });
    return this.known() ? tr('import.doneKnown', { where, known }) : where;
  });
  protected count = (s: Saved) =>
    tr('import.newOfFile', { count: plural(s.rowsNew, 'import.operationCount') });

  /** One account opens as it is; of several the screen that shows them all. */
  protected readonly target = computed(() => {
    const all = this.saved();
    const last = all.at(-1)!;
    const same = all.every((s) => s.kind === last.kind && s.accountId === last.accountId);
    return same
      ? linkOf(last)
      : { ...linkOf(last), path: last.kind === 'loan' ? '/loans' : linkOf(last).path, query: {} };
  });
  protected readonly targetLabel = computed(() =>
    tr(this.saved().at(-1)!.kind === 'loan' ? 'import.goToLoan' : 'import.goToAccount'),
  );
}
