import { ChangeDetectionStrategy, Component, computed, effect, model, output, signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Actions, Button, Dialog, Icon } from '../../ui';
import { METHODS, type MethodId, QUESTIONS, recommend } from './model';

/** "Pomóż mi wybrać": three questions end with a method, whose preview opens next. */
@Component({
  selector: 'app-method-quiz',
  imports: [Actions, Button, Dialog, Icon, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'savings.helpMeChoose' | transloco" [(open)]="open">
      <div data-testid="quiz">
        @if (recommended(); as r) {
          <div class="stack tight" aria-live="polite">
            <p>
              <strong>{{ 'savings.weRecommend' | transloco: { name: r.name } }}</strong>
            </p>
            <p class="meta">{{ r.why }}</p>
            <ui-actions>
              <button uiButton="secondary" type="button" (click)="restart()">
                {{ 'savings.startOver' | transloco }}
              </button>
              <button uiButton type="button" (click)="picked.emit(r.id)">
                {{ 'savings.showPreview' | transloco }}
              </button>
            </ui-actions>
          </div>
        } @else {
          <fieldset class="quiz">
            <legend>
              <span class="meta">{{
                'savings.questionOf' | transloco: { step: step() + 1, length: questions.length }
              }}</span>
              <strong>{{ question().text }}</strong>
            </legend>
            @for (a of question().answers; track a.label; let i = $index) {
              <button uiButton="secondary" type="button" class="answer" (click)="answer(i)">
                {{ a.label }}
              </button>
            }
            @if (step() > 0) {
              <button uiButton="link" type="button" (click)="back()">
                <ui-icon name="left" />{{ 'savings.back' | transloco }}
              </button>
            }
          </fieldset>
        }
      </div>
    </ui-dialog>
  `,
  styleUrl: './savings.page.css',
})
export class MethodQuiz {
  readonly open = model(false);
  readonly picked = output<MethodId>();
  protected readonly step = signal(0);
  protected readonly answers = signal<number[]>([]);
  protected readonly questions = QUESTIONS;
  protected readonly question = computed(() => QUESTIONS[Math.min(this.step(), QUESTIONS.length - 1)]!);
  protected readonly recommended = computed(() =>
    this.step() >= QUESTIONS.length ? METHODS.find((m) => m.id === recommend(this.answers()))! : null,
  );

  constructor() {
    effect(() => {
      if (this.open()) this.restart();
    });
  }

  protected answer(i: number) {
    this.answers.update((a) => [...a.slice(0, this.step()), i]);
    this.step.update((s) => s + 1);
  }
  protected back() {
    this.step.update((s) => Math.max(0, s - 1));
  }
  protected restart() {
    this.step.set(0);
    this.answers.set([]);
  }
}
