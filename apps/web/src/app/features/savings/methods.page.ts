import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Header } from '../../shell/header';
import { SavingMethods } from './saving-methods';

/** The budget method and its add-ons: a rare, longer choice, so it is outside the menu. */
@Component({
  selector: 'app-methods-page',
  imports: [Header, SavingMethods, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    <app-header [heading]="'savings.methods' | transloco" [lead]="'savings.methodsLead' | transloco" />
    <app-saving-methods />
  `,
})
export class MethodsPage {}
