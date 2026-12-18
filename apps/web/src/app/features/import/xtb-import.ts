import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Api, errorText } from '../../core/api';
import { Button, Card, DayPipe, Details, Field, FileDrop, Icon, Notice, plural, UiInput } from '../../ui';
import { WRAPPERS } from '../investments/model';

interface Result {
  accountName: string;
  rowsNew: number;
  rowsDup: number;
  dateFrom: string;
  dateTo: string;
  warnings: string[];
}
interface Outcome {
  file: string;
  result?: Result;
  error?: string;
}

/** XTB account history: drop files, see what each brought. */
@Component({
  selector: 'app-xtb-import',
  imports: [Button, Card, DayPipe, Details, Field, FileDrop, FormsModule, Icon, Notice, RouterLink, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card heading="Historia konta z XTB">
      <ui-file-drop
        heading="Upuść tu plik albo wybierz go z dysku"
        hint="Eksport z xStation: .xlsx, .csv albo zestawienie .mhtml. Możesz wybrać kilka plików naraz."
        accept=".xlsx,.csv,.mhtml,.mht,.html,.htm"
        [multiple]="true"
        [busy]="busy()"
        (files)="send($event)"
      />
      <ui-field
        class="narrow"
        label="Rodzaj rachunku"
        hint="Wybierz ręcznie, jeśli plik nie mówi, że to IKE lub IKZE"
      >
        <select uiInput [(ngModel)]="wrapper">
          <option value="">Rozpoznaj z pliku</option>
          @for (w of wrappers; track w.value) {
            <option [value]="w.value">{{ w.label }}</option>
          }
        </select>
      </ui-field>
      @for (o of outcomes(); track $index) {
        @if (o.result; as r) {
          <ui-notice kind="success">
            <strong>{{ o.file }}</strong><br />
            {{ summary(r) }} Zakres: {{ r.dateFrom | day }} – {{ r.dateTo | day }}, rachunek
            {{ r.accountName }}.
          </ui-notice>
          @for (w of r.warnings; track w) {
            <ui-notice kind="warning">{{ w }}</ui-notice>
          }
        } @else {
          <ui-notice kind="error"
            ><strong>{{ o.file }}</strong
            ><br />{{ o.error }}</ui-notice
          >
        }
      }
      @if (done()) {
        <div>
          <a uiButton routerLink="/inwestycje"><ui-icon name="chart" />Zobacz wykres</a>
        </div>
      }
      <ui-details label="Skąd wziąć plik">
        <p>
          W xStation na komputerze otwórz <strong>Historia</strong>, wybierz zakres od początku konta i
          kliknij <strong>Eksport</strong> do Excela. Potrzebny jest arkusz operacji gotówkowych („Cash
          Operations”). Dla IKE i IKZE wyeksportuj osobne pliki.
        </p>
        <p>
          Nie masz starych plików? Transakcje można dopisać ręcznie w Inwestycjach albo przez agenta
          połączonego w Ustawieniach.
        </p>
      </ui-details>
    </ui-card>
  `,
  styles: `
    .narrow {
      max-width: 380px;
    }
  `,
})
export class XtbImport {
  private readonly api = inject(Api);
  /** Shows "Zobacz wykres" after a successful upload. */
  readonly chartLink = input(true);
  /** After all files are sent; true when at least one of them was read. */
  readonly imported = output<boolean>();
  protected readonly wrappers = WRAPPERS;
  protected readonly wrapper = signal('');
  protected readonly busy = signal(false);
  protected readonly outcomes = signal<Outcome[]>([]);
  protected readonly done = signal(false);

  protected async send(files: File[]) {
    this.busy.set(true);
    this.outcomes.set([]);
    let ok = false;
    for (const file of files) {
      let outcome: Outcome;
      try {
        const fields: Record<string, string> = this.wrapper() ? { wrapper: this.wrapper() } : {};
        outcome = { file: file.name, result: await this.api.upload<Result>('imports/xtb', file, fields) };
        ok = true;
        this.done.set(true);
      } catch (e) {
        outcome = { file: file.name, error: errorText(e) };
      }
      this.outcomes.update((o) => [...o, outcome]);
    }
    this.busy.set(false);
    this.imported.emit(ok);
  }

  protected summary(r: Result): string {
    const added = `Dodane: ${plural(r.rowsNew, 'operacja', 'operacje', 'operacji')}.`;
    return r.rowsDup ? `${added} Pominięte, bo już były: ${r.rowsDup}.` : added;
  }
}
