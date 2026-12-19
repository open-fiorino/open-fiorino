import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Button, Card, FileDrop, Icon, Pill } from '../../ui';
import type { FileSource } from './broker-model';

/** Brokers or banks to pick from, as tiles. */
@Component({
  selector: 'app-source-tiles',
  imports: [TranslocoPipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="tiles" role="group" [attr.aria-label]="'import.whereFrom' | transloco">
      @for (s of sources(); track s.id) {
        <button type="button" (click)="pick.emit(s.id)">
          <span class="mark" aria-hidden="true">
            @if (s.id === plain()) {
              <ui-icon name="file" [size]="20" />
            } @else {
              {{ initials(s.name) }}
            }
          </span>
          <strong>{{ s.name }}</strong>
        </button>
      }
    </div>
  `,
  styles: `
    .tiles {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(180px, 100%), 1fr));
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
  `,
})
export class SourceTiles {
  readonly sources = input.required<FileSource[]>();
  /** Id of the tile that stands for any other file. */
  readonly plain = input('');
  readonly pick = output<string>();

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
  imports: [TranslocoPipe, Button, Card, FileDrop, Icon, Pill],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card [heading]="source().name">
      <button uiCardActions uiButton="link" type="button" (click)="back.emit()">
        <ui-icon name="left" [size]="16" />{{ 'import.allSources' | transloco }}
      </button>
      <div class="kinds">
        @for (k of source().kinds; track k.id) {
          <section [attr.aria-label]="k.name">
            <h3>
              {{ k.name }}
              @if (!k.verified) {
                <ui-pill kind="warn">{{ 'import.inTesting' | transloco }}</ui-pill>
              }
            </h3>
            <p class="meta">{{ k.brings }}</p>
            <ol>
              @for (step of k.steps; track step) {
                <li>{{ step }}</li>
              }
            </ol>
            @if (!k.verified) {
              <p class="meta">{{ 'import.testingText' | transloco }}</p>
            }
            <ui-file-drop
              [heading]="'import.dropHere' | transloco"
              [hint]="k.hint ?? ''"
              [accept]="k.accept"
              [multiple]="true"
              [busy]="busy()"
              (files)="files.emit({ files: $event, kind: k.id })"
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
    ol {
      display: flex;
      flex-direction: column;
      gap: 6px;
      margin: 0;
      padding-left: 20px;
    }
  `,
})
export class FileSteps {
  readonly source = input.required<FileSource>();
  readonly busy = input(false);
  readonly files = output<{ files: File[]; kind: string }>();
  readonly back = output();
}
