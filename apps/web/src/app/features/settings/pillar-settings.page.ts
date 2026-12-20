import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { feature } from '../../core/features';
import { Button, Icon } from '../../ui';
import { SavingMethods } from '../savings/saving-methods';
import { PillarOptions } from './pillar-options';
import { tr } from '../../core/i18n';
import { Header } from '../../shell/header';
import { HeaderAction } from '../../shell/header-action';

/** `pillar` in the route's data picks the page. */
const PAGES = {
  saving: {
    heading: tr('common.savingSettings'),
    lead: tr('settings.savingSettingsLead'),
    link: { label: tr('common.envelopes'), path: '/envelopes' },
  },
  investing: {
    heading: tr('common.investingSettings'),
    lead: tr('settings.investingSettingsLead'),
    link: { label: tr('common.investments'), path: '/investments' },
  },
  loans: {
    heading: tr('common.debtSettings'),
    lead: tr('settings.debtSettingsLead'),
    link: { label: tr('common.loans'), path: '/loans' },
  },
} as const;

/** Everything that can be set within one pillar, in one place. */
@Component({
  selector: 'app-pillar-settings-page',
  imports: [Header, HeaderAction, TranslocoPipe, Button, Icon, PillarOptions, RouterLink, SavingMethods],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      <app-header [heading]="page.heading" [lead]="page.lead">
        <a appMore icon="arrow" [label]="page.link.label" [routerLink]="page.link.path"></a>
      </app-header>
      @if (id === 'saving') {
        <app-saving-methods />
      }
      <app-pillar-options [pillar]="pillar" />
      @if (id === 'investing') {
        <a uiButton="link" class="more" routerLink="/investments/accounts"
          >{{ 'shell.accountsAndLimits' | transloco }}<ui-icon name="arrow"
        /></a>
      }
      @if (id === 'saving') {
        <a uiButton="link" class="more" routerLink="/transactions/rules"
          >{{ 'common.categoriesAndRules' | transloco }}<ui-icon name="arrow"
        /></a>
      }
    </div>
  `,
  styles: `
    .more {
      align-self: flex-start;
    }
  `,
})
export class PillarSettingsPage {
  protected readonly id = inject(ActivatedRoute).snapshot.data['pillar'] as keyof typeof PAGES;
  protected readonly page = PAGES[this.id];
  protected readonly pillar = feature(this.id);
}
