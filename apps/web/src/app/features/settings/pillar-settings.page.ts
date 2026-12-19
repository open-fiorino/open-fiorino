import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Auth } from '../../core/auth';
import { feature } from '../../core/features';
import { Button, Icon, PageHeader } from '../../ui';
import { SavingMethods } from '../savings/saving-methods';
import { AccountsCard } from './accounts-card';
import { CategoriesCard } from './categories-card';
import { PillarOptions } from './pillar-options';
import { tr } from '../../core/i18n';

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
  imports: [AccountsCard, Button, CategoriesCard, Icon, PageHeader, PillarOptions, RouterLink, SavingMethods],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      <ui-page-header [heading]="page.heading" [lead]="page.lead">
        <a uiButton="secondary" [routerLink]="page.link.path"
          >{{ page.link.label }}<ui-icon name="arrow"
        /></a>
      </ui-page-header>
      @if (id === 'saving') {
        <app-saving-methods />
      }
      @if (id === 'investing' && canWrite()) {
        <app-accounts-card />
      }
      <app-pillar-options [pillar]="pillar" />
      @if (id === 'saving' && canWrite()) {
        <app-categories-card />
      }
    </div>
  `,
})
export class PillarSettingsPage {
  protected readonly canWrite = inject(Auth).canWrite;
  protected readonly id = inject(ActivatedRoute).snapshot.data['pillar'] as keyof typeof PAGES;
  protected readonly page = PAGES[this.id];
  protected readonly pillar = feature(this.id);
}
