import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  linkedSignal,
  model,
  signal,
} from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { errorText, get } from '../../core/api';
import { tr } from '../../core/i18n';
import { today } from '../../core/today';
import { drawGoal, Field, type ShareCard, ShareDialog, UiInput } from '../../ui';
import { type GoalCardData, goalView } from './share-goal-model';

/** The share window of the way to the goal of a jar; its name can be changed for the picture only. */
@Component({
  selector: 'app-share-goal',
  imports: [Field, ShareDialog, TranslocoPipe, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-share-dialog
      [heading]="heading"
      [(open)]="open"
      [card]="card()"
      [offerAmounts]="true"
      [(amounts)]="amounts"
      [empty]="empty()"
    >
      <ui-field [label]="'savings.shareName' | transloco" [hint]="'savings.shareNameHint' | transloco">
        <input
          uiInput
          name="cardName"
          maxlength="40"
          autocomplete="off"
          [value]="name()"
          (input)="rename($event)"
        />
      </ui-field>
    </ui-share-dialog>
  `,
})
export class ShareGoal {
  readonly open = model(false);
  readonly jar = input.required<{ id: number; name: string }>();
  protected readonly heading = tr('savings.shareGoalHeading');
  protected readonly amounts = signal(false);
  /** Back to the name of the jar each time the window opens; never saved. */
  protected readonly name = linkedSignal({
    source: () => ({ jar: this.jar(), open: this.open() }),
    computation: ({ jar }) => jar.name,
  });

  private readonly answer = get<GoalCardData>(() =>
    this.open()
      ? {
          url: `savings/jars/${this.jar().id}/card`,
          query: { day: today(), amounts: this.amounts() ? '1' : undefined },
        }
      : undefined,
  );
  protected readonly empty = computed(() => {
    const failed = this.answer.error();
    return failed ? errorText(failed) : '';
  });
  protected readonly card = computed((): ShareCard | null => {
    if (!this.answer.hasValue()) return null;
    const d = this.answer.value();
    if (!d) return null;
    const view = goalView(d, this.name());
    return {
      frame: view.frame,
      body: (pen) => drawGoal(pen, view.goal),
      count: view.count,
      file: tr('savings.shareGoalFile'),
      alt: view.alt,
    };
  });

  protected rename(e: Event) {
    this.name.set((e.target as HTMLInputElement).value);
  }
}
