import { ChangeDetectionStrategy, Component, computed, input, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Field, Table, UiInput } from '../../ui';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

export interface ColumnField<K extends string> {
  key: K;
  label: string;
  hint?: string;
  optional?: boolean;
}

/**
 * The top of a file no format recognised and a column picker for each value; the first values are
 * required, `optional` ones may stay empty. Extra fields, such as the date format, go inside.
 */
@Component({
  selector: 'app-column-map',
  imports: [TranslocoPipe, Field, FormsModule, Table, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (grid().length) {
      <ui-table class="grid">
        <table>
          <caption class="visually-hidden">
            {{
              'import.fileStart' | transloco
            }}
          </caption>
          <tbody>
            @for (row of grid().slice(0, 6); track $index) {
              <tr>
                @for (c of row; track $index) {
                  <td>{{ c }}</td>
                }
              </tr>
            }
          </tbody>
        </table>
      </ui-table>
    }
    <div class="form-grid">
      <ui-field [label]="'import.headerRows' | transloco" [hint]="'import.headerRowsHint' | transloco">
        <input
          uiInput
          type="number"
          name="headerRows"
          min="0"
          max="50"
          [ngModel]="mapping().headerRows"
          (ngModelChange)="set('headerRows', $event)"
        />
      </ui-field>
      @for (f of fields(); track f.key) {
        <ui-field [label]="f.label" [hint]="f.hint ?? ''">
          <select
            uiInput
            [name]="f.key"
            [attr.name]="f.key"
            [ngModel]="mapping()[f.key] ?? null"
            (ngModelChange)="set(f.key, $event)"
          >
            @if (f.optional) {
              <option [ngValue]="null">{{ 'import.none' | transloco }}</option>
            }
            @for (c of columns(); track c.index) {
              <option [ngValue]="c.index">{{ c.label }}</option>
            }
          </select>
        </ui-field>
      }
      <ng-content />
    </div>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 18px;
      min-width: 0;
    }
    .grid td {
      max-width: 160px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  `,
})
export class ColumnMap<M extends { headerRows: number }> {
  readonly grid = input.required<string[][]>();
  readonly fields = input.required<ColumnField<keyof M & string>[]>();
  readonly mapping = model.required<M>();

  protected readonly columns = computed(() => {
    const g = this.grid();
    const width = Math.max(0, ...g.map((r) => r.length));
    const head = g[this.mapping().headerRows - 1] ?? g[0] ?? [];
    return Array.from({ length: width }, (_, i) => ({
      index: i,
      label: tr('import.columnName', { number: i + 1, title: head[i] ? `: ${head[i].slice(0, 30)}` : '' }),
    }));
  });

  protected set(key: keyof M & string, value: unknown) {
    this.mapping.update((m) => ({ ...m, [key]: value ?? undefined }));
  }
}
