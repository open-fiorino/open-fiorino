import { ChangeDetectionStrategy, Component, computed, inject, model, signal } from '@angular/core';
import { errorText, get } from '../../core/api';
import { tr } from '../../core/i18n';
import { today } from '../../core/today';
import { type CardPen, type ShareAccounts, type ShareCard, ShareDialog, type ShareChoice } from '../../ui';
import { type AssetClass, CLASS_NAMES } from './model';
import { InvestmentsStore } from './store';
import {
  leadOf,
  type MixCardData,
  type MixDetail,
  mixAlt,
  mixFacts,
  mixText,
  type MixView,
  mixView,
} from './share-mix-model';

const ORDER: AssetClass[] = ['stock', 'fund', 'bond', 'cash'];
const colorOf = (pen: CardPen, key: AssetClass | null) =>
  key === null ? pen.ink.pale : pen.ink.series[ORDER.indexOf(key)]!;

/** The classes side by side in one bar at the top of the panel. */
function stackedBar(pen: CardPen, view: MixView) {
  const held = view.classes.filter((c) => c.percent > 0);
  const left = pen.box.left + 40;
  const room = pen.box.width - 80 - 6 * (held.length - 1);
  let at = left;
  for (const c of held) {
    const w = (room * c.percent) / 100;
    pen.bar(at, pen.box.top + 38, w * pen.progress, 30, colorOf(pen, c.key));
    at += w + 6;
  }
}

/** The classes as one bar with a legend, then the positions, each with its share. */
function positionsBody(view: MixView) {
  return (pen: CardPen) => {
    const { box, ink } = pen;
    const left = box.left + 40;
    const full = box.width - 80;
    const top = box.top;
    const held = view.classes.filter((c) => c.percent > 0);
    stackedBar(pen, view);
    const legend = held.map((c) => `${CLASS_NAMES[c.key]} ${c.percent}%`);
    let size = 28;
    const wide = () => {
      pen.font(size);
      return legend.reduce((s, q) => s + 28 + pen.width(q) + 34, -34);
    };
    while (size > 20 && wide() > full) size--;
    let g = left;
    held.forEach((c, i) => {
      pen.dot(g + 9, top + 104, 9, colorOf(pen, c.key));
      pen.text(legend[i]!, g + 28, top + 114, ink.text2);
      g += 28 + pen.width(legend[i]!) + 34;
    });
    view.positions.forEach((p, i) => {
      const y = top + 188 + i * 74;
      pen.font(35, 500);
      const room = full - pen.width(`${p.percent}%`) - 24;
      pen.text(`${Math.round(p.percent * pen.progress)}%`, left + full, y, ink.text, 'right');
      pen.font(32);
      const name = pen.fit(p.name, p.symbol ? room * 0.7 : room);
      pen.text(name, left, y, ink.text);
      if (p.symbol) {
        const after = left + pen.width(name) + 16;
        pen.font(27);
        pen.text(pen.fit(p.symbol, left + room - after), after, y, ink.text2);
      }
      pen.bar(left, y + 17, full, 9, ink.track, 5);
      pen.bar(left, y + 17, (full * p.percent * pen.progress) / 100, 9, colorOf(pen, p.assetClass), 5);
    });
  };
}

/** One row per class, with a mark at its plan. */
function classesBody(view: MixView) {
  return (pen: CardPen) => {
    const { box, ink } = pen;
    const left = box.left + 40;
    const full = box.width - 80;
    const step = Math.min(118, (box.height - 120) / Math.max(1, view.classes.length));
    stackedBar(pen, view);
    view.classes.forEach((c, i) => {
      const y = box.top + 152 + i * step;
      pen.font(42, 500);
      pen.text(CLASS_NAMES[c.key], left, y, ink.text);
      pen.text(`${Math.round(c.percent * pen.progress)}%`, left + full, y, ink.text, 'right');
      if (c.plan !== null) {
        const w = pen.width(`${c.percent}%`);
        pen.font(30);
        pen.text(
          tr('investments.sharePlanOf', { plan: c.plan }),
          left + full - w - 24,
          y,
          ink.text2,
          'right',
        );
      }
      pen.bar(left, y + 26, full, 18, ink.track, 9);
      pen.bar(left, y + 26, (full * c.percent * pen.progress) / 100, 18, colorOf(pen, c.key), 9);
      if (c.plan !== null) pen.bar(left + (full * c.plan) / 100 - 3, y + 16, 6, 38, ink.text, 3);
    });
  };
}

/** The share window of the mix: positions or classes, own accounts unless all are switched on. */
@Component({
  selector: 'app-share-mix',
  imports: [ShareDialog],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-share-dialog
      [heading]="heading"
      [(open)]="open"
      [card]="card()"
      [choice]="choice"
      [(chosen)]="detail"
      [offerAll]="offerAll()"
      [(accounts)]="accounts"
      [sharedOnly]="data()?.covers === 'shared'"
      [pictureFirst]="true"
      [empty]="empty()"
    />
  `,
})
export class ShareMix {
  readonly open = model(false);
  private readonly store = inject(InvestmentsStore);
  protected readonly heading = tr('investments.shareMixHeading');
  protected readonly detail = signal<string>('positions');
  protected readonly accounts = signal<ShareAccounts>('own');
  protected readonly choice: ShareChoice = {
    label: tr('investments.shareShow'),
    options: [
      { value: 'positions', label: tr('investments.shareShowPositions') },
      { value: 'classes', label: tr('investments.shareShowClasses') },
    ],
  };

  private readonly answer = get<MixCardData>(() =>
    this.open()
      ? {
          url: 'investments/mix/card',
          query: { all: this.accounts() === 'all' ? '1' : undefined, type: this.store.type() ?? undefined },
        }
      : undefined,
  );
  protected readonly data = computed(() => (this.answer.hasValue() ? this.answer.value() : undefined));
  protected readonly offerAll = computed(() => {
    const d = this.data();
    return !!d && (d.more || d.covers === 'all');
  });
  protected readonly empty = computed(() => {
    const failed = this.answer.error();
    if (failed) return errorText(failed);
    return this.data() && !this.view() ? tr('investments.shareNothing') : '';
  });
  private readonly view = computed(() => {
    const d = this.data();
    return d ? mixView(d, today()) : null;
  });
  protected readonly card = computed<ShareCard | null>(() => {
    const view = this.view();
    if (!view) return null;
    const detail = this.detail() as MixDetail;
    return {
      frame: {
        title: tr('investments.mixTitle'),
        lead: leadOf(view.lead),
        number: `${view.percent}%`,
        note: view.plan === null ? undefined : tr('investments.shareInPlan', { plan: view.plan }),
        facts: mixFacts(view),
      },
      body: detail === 'classes' ? classesBody(view) : positionsBody(view),
      count: (progress) => `${Math.round(view.percent * progress)}%`,
      file: tr('investments.shareMixFile'),
      alt: mixAlt(view),
      text: mixText(view, detail),
    };
  });
}
