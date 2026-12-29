import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Button, Card, FileDrop, HowTo, Icon, month, Pill } from '../../ui';
import { type FileSource, formats, supported } from './broker-model';

/** Brokers or banks to pick from, as tiles. */
@Component({
  selector: 'app-source-tiles',
  imports: [TranslocoPipe, Icon, Pill],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="tiles" role="group" [attr.aria-label]="'import.whereFrom' | transloco">
      @for (s of sources(); track s.id) {
        <button type="button" (click)="pick.emit(s.id)">
          <span class="mark" aria-hidden="true">
            @if (s.icon; as icon) {
              <ui-icon [name]="icon" [size]="20" />
            } @else {
              {{ initials(s.name) }}
            }
          </span>
          <span class="what">
            <strong>{{ s.name }}</strong>
            @if (supported(s); as text) {
              <span class="meta">{{ text }}</span>
            }
            @if (s.recommended) {
              <ui-pill kind="ok">{{ 'import.recommended' | transloco }}</ui-pill>
            }
          </span>
        </button>
      }
    </div>
  `,
  styles: `
    .tiles {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(200px, 100%), 1fr));
      gap: 12px;
    }
    .tiles button {
      display: flex;
      align-items: center;
      gap: 12px;
      min-height: 64px;
      padding: 10px 14px;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--card);
      text-align: left;
    }
    .tiles button:hover {
      border-color: var(--control);
      background: var(--bg);
    }
    .mark {
      display: inline-flex;
      flex: none;
      align-items: center;
      justify-content: center;
      width: 40px;
      height: 40px;
      border-radius: var(--radius-s);
      background: var(--accent-soft);
      color: var(--accent);
      font-size: var(--type-s);
      font-weight: 500;
    }
    strong {
      font-weight: 500;
    }
    .what {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .what .meta {
      font-size: var(--type-s);
    }
    .what ui-pill {
      align-self: flex-start;
      margin-top: 2px;
    }
  `,
})
export class SourceTiles {
  readonly sources = input.required<FileSource[]>();
  readonly pick = output<string>();
  protected readonly supported = supported;

  protected initials(name: string) {
    const words = name
      .replace(/\(.*\)/, '')
      .split(/\s+/)
      .filter(Boolean);
    return (words.length > 1 ? words.map((w) => w[0]).join('') : name).slice(0, 3);
  }
}

/** The kinds of files of one broker or bank: what each brings, how to get it and where to drop it. */
@Component({
  selector: 'app-file-steps',
  imports: [TranslocoPipe, Button, Card, FileDrop, HowTo, Icon, Pill],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card [heading]="source().name">
      <button uiCardActions uiButton="link" type="button" (click)="back.emit()">
        <ui-icon name="left" [size]="16" />{{ 'import.allSources' | transloco }}
      </button>
      <div class="kinds">
        @for (k of source().kinds; track k.name) {
          <section [attr.aria-label]="k.name">
            <div class="head">
              <h3>
                {{ k.name }}
                <ui-pill>{{ formats(k.accept) }}</ui-pill>
              </h3>
              <ui-how-to [heading]="k.name" scene="fileToChart" [steps]="k.steps">
                <p class="meta">{{ k.brings }}</p>
                @if (k.looks) {
                  <p class="looks">
                    <span class="meta">{{ 'import.howToTell' | transloco }}</span>
                    <span>{{ k.looks }}</span>
                  </p>
                }
                @if (!k.any) {
                  <p class="state" [class.warn]="!k.checked" [class.info]="k.checked?.by === 'others'">
                    <ui-icon [name]="k.checked ? 'success' : 'warning'" [size]="18" />
                    @if (k.checked; as c) {
                      {{
                        (c.by === 'us' ? 'import.layoutChecked' : 'import.layoutByOthers')
                          | transloco: { month: month(c.month + '-01') }
                      }}
                    } @else {
                      {{ 'import.layoutUnchecked' | transloco }}
                    }
                  </p>
                }
              </ui-how-to>
            </div>
            <ui-file-drop
              [heading]="'import.dropHere' | transloco"
              [hint]="k.hint ?? ''"
              [accept]="k.accept"
              [multiple]="true"
              [busy]="busy()"
              (files)="files.emit({ files: $event, kind: k.id, target: k.target })"
            />
          </section>
        }
      </div>
    </ui-card>
  `,
  styles: `
    .kinds {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(320px, 100%), 1fr));
      gap: 24px;
    }
    section {
      display: flex;
      flex-direction: column;
      gap: 10px;
      min-width: 0;
    }
    section ui-file-drop {
      margin-top: auto;
    }
    h3,
    p {
      margin: 0;
    }
    h3 {
      font-size: var(--type-base);
    }
    h3 {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    .head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 4px 16px;
    }
    .looks {
      display: flex;
      flex-direction: column;
      font-size: var(--type-m);
      overflow-wrap: anywhere;
    }
    .state {
      display: flex;
      align-items: flex-start;
      gap: 6px;
      color: var(--ok);
      font-size: var(--type-m);
    }
    .state.info {
      color: var(--info);
    }
    .state.warn {
      color: var(--warn);
    }
  `,
})
export class FileSteps {
  readonly source = input.required<FileSource>();
  readonly busy = input(false);
  readonly files = output<{ files: File[]; kind: string; target: FileSource['kinds'][number]['target'] }>();
  readonly back = output();
  protected readonly formats = formats;
  protected readonly month = month;
}
