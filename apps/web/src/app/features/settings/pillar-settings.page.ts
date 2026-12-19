import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Auth } from '../../core/auth';
import { feature } from '../../core/features';
import { Button, Icon, PageHeader } from '../../ui';
import { SavingMethods } from '../savings/saving-methods';
import { AccountsCard } from './accounts-card';
import { CategoriesCard } from './categories-card';
import { PillarOptions } from './pillar-options';

/** `pillar` in the route's data picks the page. */
const PAGES = {
  saving: {
    heading: 'Ustawienia Oszczędzania',
    lead: 'Metoda budżetu, dodatki, kategorie i powiadomienia.',
    link: { label: 'Koperty', path: '/envelopes' },
  },
  investing: {
    heading: 'Ustawienia Inwestowania',
    lead: 'Rachunki maklerskie, dodatki i powiadomienia.',
    link: { label: 'Inwestycje', path: '/investments' },
  },
  loans: {
    heading: 'Ustawienia Zobowiązań',
    lead: 'Dodatki i powiadomienia o ratach i rachunkach. Warunki kredytu zmienisz na jego stronie.',
    link: { label: 'Kredyty', path: '/loans' },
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
