import { ChangeDetectionStrategy, Component, input } from '@angular/core';

export interface ReadoutRow {
  label: string;
  value: string;
  /** Above zero green, below it red. */
  tone?: number;
}

/** A trade or a payment of the pointed day: `+ ABC, 15 szt., 1 765 zł`. */
export interface ReadoutMark {
  kind: string;
  sign: string;
  name: string;
  detail: string;
  value: string;
}

export interface ReadoutData {
  title: string;
  /** The main number, large. */
  head: ReadoutRow;
  rows: ReadoutRow[];
  marks: ReadoutMark[];
  /** Over the marks, when they are of other days than the title. */
  marksTitle?: string;
  /** Under them: how many did not fit. */
  more?: string;
}

/** The card a chart shows for the pointed place: the day, its main number, then the rest in two columns. */
@Component({
  selector: 'ui-readout',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let d = data();
    <span class="title">{{ d.title }}</span>
    <span class="head"
      ><strong [class.up]="(d.head.tone ?? 0) > 0" [class.down]="(d.head.tone ?? 0) < 0">{{
        d.head.value
      }}</strong>
      <span>{{ d.head.label }}</span></span
    >
    @if (d.rows.length) {
      <span class="grid">
        @for (r of d.rows; track r.label) {
          <span class="name">{{ r.label }}</span>
          <span class="num" [class.up]="(r.tone ?? 0) > 0" [class.down]="(r.tone ?? 0) < 0">{{
            r.value
          }}</span>
        }
      </span>
    }
    @if (d.marks.length) {
      <span class="marks">
        @if (d.marksTitle) {
          <span class="title">{{ d.marksTitle }}</span>
        }
        @for (m of d.marks; track $index) {
          <span class="mark">
            <i [class]="m.kind">{{ m.sign }}</i>
            <span class="what"
              >{{ m.name }} <span class="name">{{ m.detail }}</span></span
            >
            <span class="num">{{ m.value }}</span>
          </span>
        }
        @if (d.more) {
          <span class="name">{{ d.more }}</span>
        }
      </span>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 6px;
      min-width: 200px;
      padding: 12px 14px;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--card);
      box-shadow: 0 8px 24px rgb(6 27 49 / 0.14);
      color: var(--text);
      font-size: var(--type-s);
      line-height: 1.35;
      pointer-events: none;
    }
    .title,
    .name,
    .head span {
      color: var(--text-2);
    }
    .head {
      display: flex;
      align-items: baseline;
      gap: 6px;
      white-space: nowrap;
    }
    .head strong {
      font-size: var(--type-l);
      font-weight: 500;
      font-variant-numeric: tabular-nums;
    }
    .grid {
      display: grid;
      grid-template-columns: 1fr auto;
      gap: 2px 20px;
    }
    .num {
      font-variant-numeric: tabular-nums;
      text-align: right;
      white-space: nowrap;
    }
    .up {
      color: var(--ok);
    }
    .down {
      color: var(--err);
    }
    .marks {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding-top: 8px;
      border-top: 1px solid var(--line);
    }
    .mark {
      display: grid;
      grid-template-columns: 18px 1fr auto;
      align-items: center;
      gap: 8px;
    }
    .mark i {
      width: 18px;
      height: 18px;
      border-radius: var(--round);
      background: var(--sunk);
      font-style: normal;
      font-weight: 500;
      line-height: 17px;
      text-align: center;
    }
    .mark i.buy {
      background: var(--buy-soft);
      color: var(--buy);
    }
    .mark i.sell {
      background: var(--sell-soft);
      color: var(--sell);
    }
    .what {
      min-width: 0;
      overflow-wrap: anywhere;
    }
  `,
})
export class Readout {
  readonly data = input.required<ReadoutData>();
}
