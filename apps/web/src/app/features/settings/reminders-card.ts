import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { errorText } from '../../core/api';
import { localDay, REMINDER_KINDS, type ReminderKind, Reminders } from '../../core/reminders';
import { Submit } from '../../core/submit';
import { Actions, Button, Card, Check, DayPipe, Field, Form, Icon, Notice, UiInput } from '../../ui';

/** Which kinds of reminders show, and the person's own ones. */
@Component({
  selector: 'app-reminders-card',
  imports: [Actions, Button, Card, Check, DayPipe, Field, Form, FormsModule, Icon, Notice, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card
      heading="Przypomnienia"
      lead="Pokazują się w „Do zrobienia” na Pulpicie i przy nazwie działu w menu, tylko dla włączonych filarów. Bez maili i powiadomień."
      id="przypomnienia"
    >
      @if (reminders.state(); as s) {
        <section aria-labelledby="kinds-h">
          <h3 id="kinds-h">Rodzaje</h3>
          @for (k of kinds; track k.id + epoch()) {
            <ui-check
              [label]="k.label"
              [hint]="k.text"
              [checked]="!s.off.includes(k.id)"
              (checkedChange)="toggle(k.id, $event)"
            />
          }
          @if (message(); as m) {
            <ui-notice [kind]="m.kind">{{ m.text }}</ui-notice>
          }
        </section>

        <section aria-labelledby="own-h">
          <h3 id="own-h">Własne</h3>
          <form [uiForm]="form" (submitted)="add()">
            <div class="form-grid">
              <ui-field label="O czym przypomnieć"
                ><input uiInput name="title" maxlength="120" required [(ngModel)]="title"
              /></ui-field>
              <ui-field label="Dzień"
                ><input uiInput type="date" name="day" required [(ngModel)]="day"
              /></ui-field>
            </div>
            <ui-actions
              ><button uiButton="secondary" [busy]="form.busy()">Dodaj przypomnienie</button></ui-actions
            >
          </form>
          @if (s.own.length) {
            <ul class="own" data-testid="own-reminders">
              @for (r of s.own; track r.id) {
                <li>
                  <span class="grow"
                    ><strong>{{ r.title }}</strong
                    ><span class="meta num">{{ r.day | day }}</span></span
                  >
                  <button
                    uiButton="icon"
                    type="button"
                    [attr.aria-label]="'Usuń przypomnienie: ' + r.title"
                    [title]="'Usuń przypomnienie'"
                    (click)="remove(r.id)"
                  >
                    <ui-icon name="trash" />
                  </button>
                </li>
              }
            </ul>
          } @else {
            <p class="meta">Nie masz jeszcze własnych przypomnień.</p>
          }
        </section>
      }
    </ui-card>
  `,
  styles: `
    section {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    section + section {
      margin-top: 16px;
    }
    h3 {
      margin: 0;
      font-size: 1rem;
    }
    p {
      margin: 0;
    }
    .own {
      display: flex;
      flex-direction: column;
      margin: 8px 0 0;
      padding: 0;
      list-style: none;
    }
    .own li {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 8px 0;
      border-top: 1px solid var(--line);
    }
    .grow {
      display: flex;
      flex: 1;
      flex-direction: column;
      min-width: 0;
      overflow-wrap: anywhere;
    }
  `,
})
export class RemindersCard {
  protected readonly reminders = inject(Reminders);
  protected readonly kinds = REMINDER_KINDS;
  protected readonly form = new Submit();
  protected readonly title = signal('');
  protected readonly day = signal(localDay(1));
  protected readonly message = signal<{ kind: 'success' | 'error'; text: string } | null>(null);
  /** Bumped after a failed switch, so the boxes show the stored state again. */
  protected readonly epoch = signal(0);
  private readonly off = computed(() => this.reminders.state()?.off ?? []);

  constructor() {
    void this.reminders.load(true);
  }

  protected async toggle(id: ReminderKind, on: boolean) {
    const label = REMINDER_KINDS.find((k) => k.id === id)!.label;
    try {
      await this.reminders.setOff(on ? this.off().filter((k) => k !== id) : [...this.off(), id]);
      this.message.set({ kind: 'success', text: `${label}: ${on ? 'włączone' : 'wyłączone'}.` });
    } catch (e) {
      this.epoch.update((n) => n + 1);
      this.message.set({ kind: 'error', text: errorText(e) });
    }
  }

  protected async add() {
    const body = { title: this.title(), day: this.day() };
    if (!(await this.form.run(() => this.reminders.create(body)))) return;
    this.title.set('');
    this.form.success.set('Przypomnienie dodane.');
  }

  protected async remove(id: number) {
    try {
      await this.reminders.remove(id);
    } catch (e) {
      this.message.set({ kind: 'error', text: errorText(e) });
    }
  }
}
