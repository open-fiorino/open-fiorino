import { ChangeDetectionStrategy, Component, ViewEncapsulation } from '@angular/core';

/**
 * Look of data tables. On phones each row becomes a card; give cells `data-label` to name them there
 * and `class="lead"` to the cell that serves as the card's title.
 *
 * A first cell `class="select"` holds a row checkbox; it stays beside the title on phones.
 * `class="clickable"` makes a whole row the target of the `class="open"` button or link inside it.
 * `<tr class="day">` with one `<th scope="colgroup">` heads the rows of one day on a phone; on a computer the day
 * stands in the first cell of the first of them.
 * `class="extra"` marks columns that give way in a narrow table; their numbers are on the row's own screen.
 * `class="extra wide"` gives way sooner, in a table narrower than 1000 px, `class="extra narrow"` below 680 px,
 * where `<span class="sub narrow-only">` in the first cell may say what is gone.
 * Headings of columns sort with `uiSort` (sort.ts); a phone shows them above the cards of a longer table.
 * One number in a cell: a second currency or a percentage is a column of its own, not a second line.
 * Long lists use `<ui-table class="compact">`: a phone then shows only the `lead` cell and the `key` cell
 * side by side. What the hidden cells said goes into `<span class="sub phone-only">` inside `lead`.
 */
@Component({
  selector: 'ui-table',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  template: '<ng-content />',
  styles: `
    ui-table {
      --cell-x: 10px;
      container-type: inline-size;
      display: block;
      overflow-x: auto;
    }
    /* In a card the words of the first and the last row and column stand at the lines of its content; cells keep their padding. */
    ui-card ui-table {
      margin: -8px calc(-1 * var(--cell-x)) -12px;
    }
    ui-table table {
      width: 100%;
      border-collapse: collapse;
      font-size: var(--type-m);
    }
    ui-table th,
    ui-table td {
      padding: 12px var(--cell-x);
      border-bottom: 1px solid var(--line);
      text-align: left;
      vertical-align: middle;
    }
    ui-table tbody tr:last-child > * {
      border-bottom: 0;
    }
    ui-table thead th {
      padding-block: 8px;
      color: var(--text-2);
      font-size: var(--type-s);
      font-weight: 500;
      white-space: nowrap;
    }
    /* The arrow stands in the padding of the cell, so a sorted column is no wider. */
    ui-table .sort {
      position: relative;
      min-width: 24px;
      min-height: 28px;
      margin: 0 -14px 0 0;
      padding: 0 14px 0 0;
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
      text-align: inherit;
    }
    ui-table .sort svg {
      position: absolute;
      top: calc(50% - 6px);
      right: 0;
      width: 12px;
      height: 12px;
      stroke-width: 3;
      opacity: 0;
    }
    ui-table .right .sort svg {
      right: auto;
      left: 0;
    }
    ui-table .right .sort {
      margin: 0 0 0 -14px;
      padding: 0 0 0 14px;
    }
    ui-table .sort:is(:hover, :focus-visible) svg {
      opacity: 0.4;
    }
    ui-table [aria-sort] .sort {
      color: var(--text);
    }
    ui-table [aria-sort] .sort svg {
      opacity: 1;
    }
    ui-table .right {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    /* Sums of the whole list; sorting leaves them where they are. */
    ui-table tfoot :is(th, td) {
      border-top: 1px solid var(--field);
      border-bottom: 0;
      font-weight: 500;
    }
    ui-table tbody th {
      min-width: 0;
      overflow-wrap: anywhere;
      font-weight: 500;
    }
    ui-table tr.selected > * {
      background: var(--bg);
    }
    ui-table .sub {
      display: block;
      color: var(--text-2);
      font-size: var(--type-s);
      font-weight: 400;
    }
    ui-table table .v-link.v-link {
      padding-inline: 0;
    }
    @media (min-width: 761px) {
      ui-table :is(td, th) .small.small {
        --target: 36px;
        margin-block: calc((1lh - var(--target)) / 2);
      }
    }
    /* Targets reach over the padding of their cell, so a row is as high as its words. */
    ui-table .open {
      --target: 28px;
      display: inline-flex;
      align-items: center;
      min-height: var(--target);
      margin-block: calc((1lh - var(--target)) / 2);
      padding: 0;
      border: 0;
      background: none;
      font-weight: 500;
      text-align: left;
      text-decoration: none;
    }
    ui-table.clickable tbody tr {
      position: relative;
      cursor: pointer;
    }
    ui-table.clickable .open::after {
      content: '';
      position: absolute;
      inset: 0;
    }
    ui-table.clickable .open:focus-visible {
      outline: 0;
    }
    ui-table.clickable .open:focus-visible::after {
      outline: 2px solid var(--focus);
      outline-offset: -2px;
    }
    ui-table.clickable tbody tr:has(.open):hover {
      background: var(--bg);
    }
    ui-table.clickable tbody tr:not(:has(.open)) {
      cursor: auto;
    }
    ui-table tbody tr.day {
      display: none;
    }
    /* Other controls of the row stay above its target. */
    ui-table.clickable tbody :is(a, button, input):not(.open) {
      position: relative;
      z-index: 1;
    }
    @container (max-width: 1000px) {
      ui-table table .extra.wide {
        display: none;
      }
    }
    @container (max-width: 860px) {
      ui-table table .extra:not(.narrow) {
        display: none;
      }
      ui-table thead th {
        white-space: normal;
      }
    }
    ui-table :is(.phone-only, .narrow-only) {
      display: none;
    }
    @media (min-width: 761px) {
      @container (max-width: 680px) {
        ui-table table .extra {
          display: none;
        }
        ui-table .narrow-only {
          display: block;
        }
      }
    }
    ui-table .select {
      width: 44px;
    }
    ui-table .select input {
      width: 20px;
      height: 20px;
      margin: 0;
      accent-color: var(--action);
    }
    @media (min-width: 761px) and (max-width: 1200px) {
      ui-table {
        --cell-x: 6px;
      }
      ui-table .sort {
        margin-right: -12px;
        padding-right: 12px;
      }
      ui-table .right .sort {
        margin-left: -12px;
        padding-left: 12px;
      }
    }
    @media (max-width: 760px) {
      ui-table .phone-only {
        display: block;
      }
      ui-card ui-table {
        margin: -16px 0;
      }
      ui-card ui-table.compact {
        margin-block: -14px;
      }
      ui-card ui-table:has(tbody tr:nth-child(6)):has(thead .sort) {
        margin-top: -4px;
      }
      ui-table thead {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
      }
      /* Cards have no headings: a longer table keeps the sorting ones as a row to scroll above it. */
      ui-table table:has(tbody tr:nth-child(6)) thead:has(.sort) {
        position: static;
        width: auto;
        height: auto;
        overflow-x: auto;
        clip-path: none;
        scrollbar-width: none;
      }
      ui-table table:has(tbody tr:nth-child(6)) thead:has(.sort) tr {
        display: flex;
        gap: 8px;
        width: max-content;
        padding: 4px 0 8px;
        border: 0;
      }
      ui-table thead th:not(:has(.sort), .select) {
        display: none;
      }
      ui-table thead:has(.sort) th {
        padding: 0;
        border: 0;
      }
      ui-table thead :is(.sort, .right .sort) {
        min-height: 36px;
        margin: 0;
        padding: 0 22px 0 12px;
        border: 1px solid var(--line);
        border-radius: var(--round);
      }
      ui-table thead :is(.sort, .right .sort) svg {
        right: 7px;
        left: auto;
      }
      ui-table [aria-sort] .sort {
        border-color: var(--field);
        background: var(--sunk);
      }
      ui-table thead th.select {
        align-self: center;
        width: auto;
      }
      ui-table table .extra:has(.sort) {
        display: block;
      }
      ui-table table,
      ui-table thead,
      ui-table tfoot,
      ui-table tbody,
      ui-table tr,
      ui-table th,
      ui-table td {
        display: block;
      }
      ui-table tr {
        padding: 12px 0;
        border-bottom: 1px solid var(--line);
      }
      ui-table tbody tr:last-child {
        border-bottom: 0;
      }
      ui-table :is(tbody, tfoot) th,
      ui-table :is(tbody, tfoot) td {
        display: flex;
        justify-content: space-between;
        gap: 16px;
        padding: 4px 0;
        border: 0;
        text-align: right;
      }
      ui-table :is(tbody, tfoot) .lead {
        display: block;
        text-align: left;
      }
      ui-table [data-label]::before {
        content: attr(data-label);
        flex: none;
        color: var(--text-2);
        font-weight: 400;
        text-align: left;
      }
      ui-table tfoot tr {
        border-top: 1px solid var(--field);
        border-bottom: 0;
      }
      ui-table tfoot td:empty {
        display: none;
      }
      ui-table.compact tbody tr.day {
        display: block;
        padding: 16px 0 0;
        border: 0;
      }
      ui-table.compact tbody tr.day > th {
        padding: 0;
        color: var(--text-2);
        font-size: var(--type-s);
        text-align: left;
      }
      ui-table .hide-phone {
        display: none;
      }
      ui-table.compact :is(tbody, tfoot) tr {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: center;
        gap: 0 12px;
        padding: 10px 0;
      }
      ui-table.compact :is(tbody, tfoot) td:not(.key, .actions) {
        display: none;
      }
      ui-table.compact .key::before {
        content: none;
      }
      ui-table.compact .key {
        display: block;
      }
      ui-table.compact .actions {
        grid-column: 1 / -1;
        justify-content: flex-start;
        padding: 0;
      }
      ui-table.compact .actions .small {
        min-height: 30px;
      }
      ui-table.compact .actions:empty {
        display: none;
      }
      ui-table.compact tbody tr:has(> .select) {
        grid-template-columns: 32px minmax(0, 1fr) auto;
      }
      ui-table.compact tbody td.select {
        display: block;
        width: auto;
        padding-top: 2px;
        align-self: start;
      }
      ui-table.compact tr:has(> .select) .actions {
        grid-column: 2 / -1;
      }
    }
    @media (pointer: coarse) {
      ui-table .sort.sort,
      ui-table thead :is(.sort, .right .sort),
      ui-table.compact .actions .small {
        min-height: 44px;
      }
      ui-table :is(.open, :is(td, th) .small.small) {
        --target: 44px;
      }
    }
  `,
})
export class Table {}
