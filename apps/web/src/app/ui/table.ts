import { ChangeDetectionStrategy, Component, ViewEncapsulation } from '@angular/core';

/**
 * Look of data tables. On phones each row becomes a card; give cells `data-label` to name them there
 * and `class="lead"` to the cell that serves as the card's title.
 *
 * A first cell `class="select"` holds a row checkbox; it stays beside the title on phones.
 * `class="clickable"` makes a whole row the target of the `class="open"` button or link inside it.
 * `class="extra"` marks columns that give way in a narrow table; their numbers are on the row's own screen.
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
      container-type: inline-size;
      display: block;
      overflow-x: auto;
    }
    ui-table table {
      width: 100%;
      border-collapse: collapse;
      font-size: var(--type-m);
    }
    ui-table th,
    ui-table td {
      padding: 12px 10px;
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
    ui-table .right {
      text-align: right;
      font-variant-numeric: tabular-nums;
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
    ui-table .open {
      display: inline-flex;
      align-items: center;
      min-height: 28px;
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
    ui-table.clickable tbody tr:hover {
      background: var(--bg);
    }
    /* Other controls of the row stay above its target. */
    ui-table.clickable tbody :is(a, button):not(.open) {
      position: relative;
      z-index: 1;
    }
    @container (max-width: 860px) {
      ui-table table .extra {
        display: none;
      }
    }
    ui-table .phone-only {
      display: none;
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
      ui-table th,
      ui-table td {
        padding-inline: 6px;
      }
    }
    @media (max-width: 760px) {
      ui-table .phone-only {
        display: block;
      }
      ui-table thead {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
      }
      ui-table table,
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
      ui-table tbody th,
      ui-table tbody td {
        display: flex;
        justify-content: space-between;
        gap: 16px;
        padding: 4px 0;
        border: 0;
        text-align: right;
      }
      ui-table tbody .lead {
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
      ui-table .hide-phone {
        display: none;
      }
      ui-table.compact tbody tr {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: center;
        gap: 0 12px;
        padding: 10px 0;
      }
      ui-table.compact tbody td:not(.key, .actions) {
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
  `,
})
export class Table {}
