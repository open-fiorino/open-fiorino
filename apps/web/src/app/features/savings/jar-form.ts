import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, get } from '../../core/api';
import { Submit } from '../../core/submit';
import { Actions, Button, Dialog, Field, Form, UiInput } from '../../ui';
import type { Jar } from './model';

/** New piggy bank, or a change of its goal, due month and monthly amount. */
@Component({
  selector: 'app-jar-form',
  imports: [Actions, Button, Dialog, Field, Form, FormsModule, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="jar() ? 'Zmień skarbonkę' : 'Nowa skarbonka'" [(open)]="open">
      <form [uiForm]="form" (submitted)="save()">
        <ui-field label="Na co"
          ><input uiInput name="name" required maxlength="40" [(ngModel)]="name"
        /></ui-field>
        <div class="form-grid">
          <ui-field label="Cel" suffix="zł">
            <input
              uiInput
              name="target"
              type="number"
              inputmode="decimal"
              min="0.01"
              step="0.01"
              required
              [(ngModel)]="target"
            />
          </ui-field>
          <ui-field label="Termin" hint="miesiąc, w którym pieniądze mają być">
            <input uiInput name="due" type="month" required [min]="month()" [(ngModel)]="due" />
          </ui-field>
          <ui-field label="Co miesiąc" suffix="zł">
            <input
              uiInput
              name="monthly"
              type="number"
              inputmode="decimal"
              min="0.01"
              step="0.01"
              required
              [(ngModel)]="monthly"
            />
          </ui-field>
          <ui-field label="Dla kogo">
            <select uiInput name="userId" [(ngModel)]="userId">
              <option [ngValue]="null">Cały dom</option>
              @for (p of people(); track p.id) {
                <option [ngValue]="p.id">{{ p.name }}</option>
              }
            </select>
          </ui-field>
          @if (!jar()) {
            <ui-field label="Już odłożone" suffix="zł" hint="na start, może być 0">
              <input
                uiInput
                name="initial"
                type="number"
                inputmode="decimal"
                min="0"
                step="0.01"
                [(ngModel)]="initial"
              />
            </ui-field>
          }
        </div>
        <ui-actions>
          <button uiButton [busy]="form.busy()">{{ jar() ? 'Zapisz' : 'Dodaj skarbonkę' }}</button>
          @if (confirming()) {
            <button uiButton="danger" type="button" [busy]="removing()" (click)="remove()">
              Usuń na pewno
            </button>
          } @else if (jar()) {
            <button uiButton="link" type="button" (click)="confirming.set(true)">Usuń skarbonkę</button>
          }
        </ui-actions>
      </form>
    </ui-dialog>
  `,
})
export class JarForm {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  readonly open = model(false);
  readonly jar = input<Jar | null>(null);
  readonly day = input.required<string>();
  readonly saved = output<string>();

  protected readonly name = signal('');
  protected readonly target = signal<number | null>(null);
  protected readonly monthly = signal<number | null>(null);
  protected readonly due = signal('');
  protected readonly initial = signal<number | null>(0);
  protected readonly userId = signal<number | null>(null);
  protected readonly removing = signal(false);
  protected readonly confirming = signal(false);
  /** People of the household an envelope or jar can be for; read only while the form is open. */
  private readonly household = get<{ people: { id: number; name: string; disabled: boolean }[] }>(() =>
    this.open() ? { url: 'household' } : undefined,
  );
  protected readonly people = computed(() =>
    (this.household.value()?.people ?? []).filter((p) => !p.disabled),
  );
  protected readonly month = () => this.day().slice(0, 7);

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        const j = this.jar();
        this.name.set(j?.name ?? '');
        this.target.set(j?.target ?? null);
        this.monthly.set(j?.monthly ?? null);
        this.due.set(j?.due ?? '');
        this.userId.set(j?.userId ?? null);
        this.initial.set(0);
        this.confirming.set(false);
        this.form.reset();
      });
    });
  }

  protected async save() {
    const j = this.jar();
    const body = {
      name: this.name(),
      target: Number(this.target()),
      monthly: Number(this.monthly()),
      due: this.due(),
      userId: this.userId(),
    };
    const ok = await this.form.run(() =>
      j
        ? this.api.patch(`savings/jars/${j.id}`, body)
        : this.api.post('savings/jars', { ...body, initial: Number(this.initial() ?? 0), day: this.day() }),
    );
    if (!ok) return;
    this.open.set(false);
    this.saved.emit(j ? 'Skarbonka zapisana.' : `Skarbonka ${body.name.trim()} dodana.`);
  }

  protected async remove() {
    const j = this.jar();
    if (!j) return;
    this.removing.set(true);
    const ok = await this.form.run(() => this.api.delete(`savings/jars/${j.id}`));
    this.removing.set(false);
    if (!ok) return;
    this.open.set(false);
    this.saved.emit(`Skarbonka ${j.name} usunięta. Pieniądze na kontach zostają bez zmian.`);
  }
}
