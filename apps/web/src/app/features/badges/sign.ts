import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Button, Card, Icon, Picture } from '../../ui';
import type { SignId } from './model';
import { BadgeSigns } from './signs';

/**
 * The sign of a rule or a streak on the screen it is about: its drawing, name and a line. A met rule and a streak
 * have an "x" that hides them for this person, with "Cofnij"; a rule not met is pale and says what is missing.
 */
@Component({
  selector: 'app-sign',
  imports: [Button, Icon, Picture, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[hidden]': '!view()', '[attr.data-testid]': '"sign-" + of()' },
  template: `
    @if (view(); as v) {
      @if (v.kind === 'gone') {
        <p class="gone meta" role="status">
          {{ 'badges.signHidden' | transloco }}
          <button
            #undoButton
            uiButton="link"
            [small]="true"
            type="button"
            [attr.aria-label]="'badges.signUndo' | transloco: { name: v.name }"
            (click)="undo()"
          >
            {{ 'common.undo' | transloco }}
          </button>
        </p>
      } @else {
        <div class="sign" [class.pale]="v.kind === 'missing'" [class.streak]="v.kind === 'streak'">
          <ui-picture [of]="v.picture" />
          <span class="text">
            <strong>{{ v.name }}</strong>
            <span class="meta">{{ v.line }}</span>
          </span>
          @if (v.kind !== 'missing') {
            <button
              #hideButton
              class="x"
              type="button"
              [attr.aria-label]="'badges.signHide' | transloco: { name: v.name }"
              (click)="hide()"
            >
              <ui-icon name="close" [size]="16" />
            </button>
          }
        </div>
      }
    }
  `,
  styles: `
    :host {
      display: block;
      margin-top: 4px;
      padding-top: 12px;
      border-top: 1px solid var(--line);
    }
    :host([hidden]) {
      display: none;
    }
    .sign {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    ui-picture {
      flex: none;
      width: 44px;
    }
    .streak ui-picture {
      width: 120px;
    }
    .pale ui-picture {
      opacity: 0.38;
    }
    .text {
      display: flex;
      flex: 1 1 0;
      flex-direction: column;
      min-width: 0;
      overflow-wrap: anywhere;
      line-height: 1.35;
    }
    .text strong {
      font-weight: 500;
    }
    .x {
      display: grid;
      flex: none;
      place-items: center;
      width: 44px;
      height: 44px;
      margin-right: -12px;
      border: 0;
      border-radius: var(--radius-s);
      background: none;
      color: var(--text-2);
    }
    .x:hover {
      background: var(--sunk);
    }
    .gone {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0 12px;
      margin: 0;
    }
  `,
})
export class Sign {
  readonly of = input.required<SignId>();
  private readonly signs = inject(BadgeSigns);
  protected readonly view = computed(() => this.signs.view(this.of()));
  private readonly hideButton = viewChild<ElementRef<HTMLButtonElement>>('hideButton');
  private readonly undoButton = viewChild('undoButton', { read: ElementRef<HTMLButtonElement> });

  /** The button that takes the focus once it is drawn, so the keyboard stays where it was. */
  private focusNext: 'undo' | 'hide' | null = null;

  constructor() {
    void this.signs.load();
    afterRenderEffect(() => {
      const button = { undo: this.undoButton(), hide: this.hideButton() }[this.focusNext ?? 'undo'];
      if (!this.focusNext || !button) return;
      button.nativeElement.focus();
      this.focusNext = null;
    });
  }

  protected hide() {
    this.focusNext = 'undo';
    void this.signs.hide(this.of()).catch(() => this.signs.load(true));
  }

  protected undo() {
    this.focusNext = 'hide';
    void this.signs.show(this.of()).catch(() => this.signs.load(true));
  }
}

/** A card of its own for signs that stand under a list; it shows only while one of them does. */
@Component({
  selector: 'app-signs-card',
  imports: [Card, Sign],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[hidden]': '!any()' },
  template: `
    <ui-card [heading]="heading()">
      @for (id of of(); track id) {
        <app-sign [of]="id" />
      }
    </ui-card>
  `,
  styles: `
    :host {
      display: block;
    }
    :host([hidden]) {
      display: none;
    }
    app-sign {
      margin-top: 0;
      padding-top: 0;
      border-top: 0;
    }
    app-sign:not([hidden]) ~ app-sign:not([hidden]) {
      padding-top: 16px;
      border-top: 1px solid var(--line);
    }
  `,
})
export class SignsCard {
  readonly of = input.required<SignId[]>();
  readonly heading = input('');
  private readonly signs = inject(BadgeSigns);
  protected readonly any = computed(() => this.of().some((id) => this.signs.view(id)));
}
