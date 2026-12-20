import { Location } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Button, Donut, Icon, type IconName, Meter, Picture, Pill, type SceneName, Logo } from '../../ui';
import { tr } from '../../core/i18n';
import { TranslocoPipe } from '@jsverse/transloco';

interface Pillar {
  id: string;
  accent: 'saving' | 'investing' | 'debts';
  scene: SceneName;
  name: string;
  title: string;
  text: string;
  image: string;
  width: number;
  height: number;
  alt: string;
}

const PILLARS: Pillar[] = [
  {
    id: 'savings',
    accent: 'saving',
    scene: 'jars',
    name: tr('welcome.savingName'),
    title: tr('welcome.savingTitle'),
    text: tr('welcome.savingText'),
    image: 'envelopes',
    width: 1032,
    height: 1004,
    alt: tr('welcome.savingAlt'),
  },
  {
    id: 'investing',
    accent: 'investing',
    scene: 'investments',
    name: tr('welcome.investingName'),
    title: tr('welcome.investingTitle'),
    text: tr('welcome.investingText'),
    image: 'investments',
    width: 960,
    height: 733,
    alt: tr('welcome.investingAlt'),
  },
  {
    id: 'debts',
    accent: 'debts',
    scene: 'loans',
    name: tr('welcome.debtsName'),
    title: tr('welcome.debtsTitle'),
    text: tr('welcome.debtsText'),
    image: 'loan',
    width: 1032,
    height: 1102,
    alt: tr('welcome.debtsAlt'),
  },
];

const PROMISES = [tr('welcome.noBankPasswords'), tr('welcome.dataStays'), tr('welcome.lowMemory')];

const HOME: { scene: SceneName; title: string; text: string }[] = [
  {
    scene: 'family',
    title: tr('welcome.inviteTitle'),
    text: tr('welcome.inviteText'),
  },
  {
    scene: 'nothingHidden',
    title: tr('welcome.decideTitle'),
    text: tr('welcome.decideText'),
  },
  {
    scene: 'jars',
    title: tr('welcome.childTitle'),
    text: tr('welcome.childText'),
  },
];

const SAFETY: { icon: IconName; title: string; text: string }[] = [
  {
    icon: 'shield',
    title: tr('welcome.noBankPasswords'),
    text: tr('welcome.safeBank'),
  },
  {
    icon: 'server',
    title: tr('welcome.dataStays'),
    text: tr('welcome.safeOutside'),
  },
  {
    icon: 'key',
    title: tr('welcome.passwords'),
    text: tr('welcome.safePasswords'),
  },
  {
    icon: 'trash',
    title: tr('welcome.yourDataTitle'),
    text: tr('welcome.yourDataText'),
  },
];

const IMPORTS: { icon: IconName; text: string }[] = [
  { icon: 'file', text: tr('welcome.importBroker') },
  { icon: 'bank', text: tr('welcome.importBank') },
  { icon: 'loans', text: tr('welcome.importLoan') },
  { icon: 'spark', text: tr('welcome.importAgent') },
];

const QUESTIONS: { q: string; a: string }[] = [
  {
    q: tr('welcome.bankPasswordQ'),
    a: tr('welcome.bankPasswordA'),
  },
  {
    q: tr('welcome.separateAccountsQ'),
    a: tr('welcome.separateAccountsA'),
  },
  {
    q: tr('welcome.seesSpendingQ'),
    a: tr('welcome.seesSpendingA'),
  },
  {
    q: tr('welcome.sendsTaxQ'),
    a: tr('welcome.sendsTaxA'),
  },
  {
    q: tr('welcome.advisesQ'),
    a: tr('welcome.advisesA'),
  },
  {
    q: tr('welcome.needsQ'),
    a: tr('welcome.needsA'),
  },
];

/** The page for visitors: what Bilans does and how to start. Only reachable while sign-up is open. */
@Component({
  selector: 'app-welcome-page',
  imports: [Logo, TranslocoPipe, Button, Donut, Icon, Meter, Picture, Pill, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './welcome.page.html',
  styleUrl: './welcome.page.css',
  host: { '(click)': 'jump($event)' },
})
export class WelcomePage {
  private readonly location = inject(Location);
  protected readonly pillars = PILLARS;
  protected readonly promises = PROMISES;
  protected readonly home = HOME;
  protected readonly safety = SAFETY;
  protected readonly imports = IMPORTS;
  protected readonly questions = QUESTIONS;
  protected readonly register = { account: 'new' };

  /** In-page links scroll and move focus themselves: a router navigation on the hash would reset the scroll. */
  protected jump(e: MouseEvent) {
    const link = (e.target as Element).closest('a[href^="/welcome#"]');
    if (!link || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const id = link.getAttribute('href')!.split('#')[1];
    const target = document.getElementById(id);
    if (!target) return;
    e.preventDefault();
    target.scrollIntoView({
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
    target.focus({ preventScroll: true });
    this.location.replaceState(`/welcome#${id}`);
  }
}
