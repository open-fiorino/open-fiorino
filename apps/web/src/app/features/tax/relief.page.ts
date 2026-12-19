import { ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { errorText, get } from '../../core/api';
import { urlState } from '../../core/url-state';
import { TAX_TABS } from '../../shell/nav';
import { Card, Details, Notice, type Option, PageHeader, Segmented, Skeleton, Tabs } from '../../ui';
import type { Relief } from './relief-model';
import { ReliefSection } from './relief-section';

/** Dates of the year and deposit limits of retirement accounts. */
@Component({
  selector: 'app-relief-page',
  imports: [TranslocoPipe, Card, Details, Notice, PageHeader, ReliefSection, Segmented, Skeleton, Tabs],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      <ui-page-header [heading]="'tax.heading' | transloco" [lead]="'tax.lead' | transloco" />
      <ui-tabs [label]="'shell.taxes' | transloco" [tabs]="tabs" />
      @if (reliefOptions().length > 1) {
        <ui-segmented
          [label]="'tax.depositYear' | transloco"
          [options]="reliefOptions()"
          [value]="reliefYear()"
          (valueChange)="pickRelief($event)"
        />
      }
      @if (relief.error(); as e) {
        <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
      }
      @if (r(); as r) {
        <app-relief-section [data]="r" (changed)="relief.reload()" />
        <ui-details [label]="'tax.whereLimits' | transloco">
          <ul class="rules">
            @for (s of r.sources; track s.rule) {
              <li>
                {{ s.rule }}.
                <a [href]="s.url" target="_blank" rel="noopener">{{ 'tax.source' | transloco }}</a>
              </li>
            }
          </ul>
        </ui-details>
      } @else if (relief.isLoading()) {
        <ui-card><ui-skeleton [lines]="3" [block]="140" /></ui-card>
      }
    </div>
  `,
  styles: `
    .rules {
      display: flex;
      flex-direction: column;
      gap: 6px;
      margin: 0 0 12px;
      padding-left: 20px;
    }
  `,
})
export class ReliefPage {
  protected readonly tabs = TAX_TABS;
  private readonly thisYear = new Date().getFullYear();
  private readonly view = urlState({ limits: '' });
  protected readonly reliefYear = computed(() => Number(this.view().limits) || this.thisYear);
  protected readonly relief = get<Relief>(() => ({ url: `tax/relief/${this.reliefYear()}` }));
  protected readonly r = computed(() => (this.relief.hasValue() ? this.relief.value() : undefined));
  protected readonly reliefOptions = computed<Option<number>[]>(() =>
    (this.r()?.years ?? []).map((y) => ({ value: y, label: String(y) })),
  );
  protected readonly errorText = errorText;

  protected pickRelief(year: number) {
    this.view.set({ limits: year === this.thisYear ? '' : String(year) });
  }
}
