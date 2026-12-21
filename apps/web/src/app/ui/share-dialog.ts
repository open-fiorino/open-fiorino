import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  type ElementRef,
  inject,
  Injector,
  input,
  model,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../core/i18n';
import { Announcer } from './announcer';
import { Button } from './button';
import { Dialog } from './dialog';
import { Icon } from './icon';
import { Notice } from './notice';
import { type Option, Segmented } from './segmented';
import { Skeleton } from './skeleton';
import {
  CARD_WIDTH,
  cardFile,
  cardFonts,
  cardHeight,
  type CardFrame,
  type CardLook,
  type CardPen,
  type CardShape,
  drawCard,
  FILM_SECONDS,
} from './share-card';
import { cardFilm, filmBlocker, type NoFilm } from './share-film';

/** One card to share: what it says and draws, and how it is called as a file and to a screen reader. */
export interface ShareCard {
  frame: CardFrame;
  body: (pen: CardPen) => void;
  /** The big number while a film draws the chart up to `progress`; without it the number stands still. */
  count?: (progress: number) => string;
  /** Name of the file, without the extension. */
  file: string;
  /** What the picture shows, in one sentence. */
  alt: string;
  /** The same as plain text; without it there is no "copy as text". */
  text?: string;
}

/** Which accounts a card covers: the person's own, or every account they see in full. */
export type ShareAccounts = 'own' | 'all';

/** A card choice of its own, such as positions or classes only. */
export interface ShareChoice {
  label: string;
  options: Option<string>[];
}

const PREVIEW = 540;

const stillMotion = () =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The window that makes a picture of a card for social media. The file is made in the browser and goes to
 * the share sheet of the device, or is downloaded where there is none. Content goes above the options, e.g. a
 * field that changes only the picture.
 */
@Component({
  selector: 'ui-share-dialog',
  imports: [TranslocoPipe, Button, Dialog, Icon, Notice, Segmented, Skeleton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="heading()" [(open)]="open">
      @if (cards().length > 1) {
        <ui-segmented [label]="'ui.shareCards' | transloco" [options]="cards()" [(value)]="cardKey" />
      }
      <div class="stage" [class.story]="shape() === 'story'">
        @if (card(); as c) {
          <canvas
            #preview
            [width]="width"
            [height]="previewHeight()"
            role="img"
            [attr.aria-label]="c.alt"
          ></canvas>
        } @else if (empty()) {
          <p class="note">{{ empty() }}</p>
        } @else {
          <ui-skeleton [lines]="6" />
        }
      </div>
      @if (note(); as n) {
        <p class="note">{{ n }}</p>
      }
      <ng-content />
      <div class="options">
        @if (choice(); as c) {
          <span>{{ c.label }}</span>
          <ui-segmented [label]="c.label" [options]="c.options" [(value)]="chosen" />
        }
        @if (offerAmounts()) {
          <span>{{ 'ui.shareNumbers' | transloco }}</span>
          <ui-segmented
            [label]="'ui.shareNumbers' | transloco"
            [options]="numbers"
            [value]="amounts() ? 'amounts' : 'percent'"
            (valueChange)="amounts.set($event === 'amounts')"
          />
        }
        @if (blocker() === null) {
          <span>{{ 'ui.shareKind' | transloco }}</span>
          <ui-segmented [label]="'ui.shareKind' | transloco" [options]="kinds" [(value)]="kind" />
        } @else if (blocker()) {
          <span>{{ 'ui.shareKind' | transloco }}</span>
          <span class="why">{{ noFilm() }}</span>
        }
        <span>{{ 'ui.shareShape' | transloco }}</span>
        <ui-segmented [label]="'ui.shareShape' | transloco" [options]="shapes" [(value)]="shape" />
        <span>{{ 'ui.shareLook' | transloco }}</span>
        <ui-segmented [label]="'ui.shareLook' | transloco" [options]="looks" [(value)]="look" />
        @if (offerAll()) {
          <span>{{ 'ui.shareAccounts' | transloco }}</span>
          <ui-segmented
            [label]="'ui.shareAccounts' | transloco"
            [options]="accountOptions()"
            [(value)]="accounts"
          />
        }
      </div>
      @if (offerAmounts() && amounts()) {
        <ui-notice kind="warning">{{ 'ui.shareAmountsSeen' | transloco }}</ui-notice>
      }
      <div class="buttons">
        <button uiButton type="button" [disabled]="!file()" (click)="share()">
          <ui-icon name="share" />
          {{ (making() ? 'ui.shareMakingFilm' : 'ui.share') | transloco }}
        </button>
        @if (card()?.text) {
          <button uiButton="secondary" type="button" (click)="copy()">
            <ui-icon name="copy" />
            {{ 'ui.copyAsText' | transloco }}
          </button>
        }
      </div>
      @if (said()) {
        <p class="said">{{ said() }}</p>
      }
      @if (copied(); as t) {
        <pre #text tabindex="0" [attr.aria-label]="'ui.copyAsText' | transloco">{{ t }}</pre>
      }
    </ui-dialog>
  `,
  styles: `
    :host {
      display: contents;
    }
    .stage {
      display: grid;
      place-items: center;
      padding: 14px;
      border-radius: var(--radius-s);
      background: var(--sunk);
    }
    canvas {
      display: block;
      width: auto;
      max-width: 100%;
      height: min(46dvh, 400px);
      aspect-ratio: 4 / 5;
      border-radius: var(--radius-xs);
    }
    .story canvas {
      aspect-ratio: 9 / 16;
    }
    ui-skeleton {
      width: 100%;
    }
    .options {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr);
      align-items: center;
      gap: 8px 16px;
      color: var(--text-2);
      font-size: var(--type-m);
    }
    .why {
      color: var(--text);
    }
    .note {
      margin: 0;
      color: var(--text-2);
      font-size: var(--type-m);
    }
    .buttons {
      display: grid;
      gap: 8px;
    }
    .said {
      margin: 0;
      color: var(--text-2);
      font-size: var(--type-m);
    }
    pre {
      margin: 0;
      padding: 12px;
      overflow-x: auto;
      border-radius: var(--radius-s);
      background: var(--sunk);
      font: inherit;
      font-size: var(--type-m);
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
  `,
})
export class ShareDialog {
  readonly heading = input.required<string>();
  readonly open = model(false);
  /** Every card with data; the switch shows when there are two or more. */
  readonly cards = input<Option<string>[]>([]);
  readonly cardKey = model('');
  /** The chosen card; null while its data loads. */
  readonly card = input<ShareCard | null>(null);
  /** Said instead of the picture when the card has nothing to show. */
  readonly empty = input('');
  readonly choice = input<ShareChoice | null>(null);
  readonly chosen = model('');
  /** Whether there are accounts beyond the own ones to switch on. */
  readonly offerAll = input(false);
  readonly accounts = model<ShareAccounts>('own');
  /** The person has no own accounts, so the card covers the shared ones. */
  readonly sharedOnly = input(false);
  /** Said under the picture, e.g. why a choice is missing. */
  readonly remark = input('');
  /** Whether the card can show amounts; they are off each time the window opens. */
  readonly offerAmounts = input(false);
  readonly amounts = model(false);
  /** Starts with the picture rather than the film, e.g. for a card that takes longer to read. */
  readonly pictureFirst = input(false);

  protected readonly shape = signal<CardShape>('post');
  protected readonly look = signal<CardLook>('neon');
  protected readonly said = signal('');
  protected readonly copied = signal('');
  protected readonly file = signal<File | null>(null);
  protected readonly kind = signal<'film' | 'picture'>('picture');
  /** Undefined while the browser is asked, null when it can make a film. */
  protected readonly blocker = signal<NoFilm | 'failed' | null | undefined>(undefined);
  protected readonly making = signal(false);
  protected readonly kinds: Option<'film' | 'picture'>[] = [
    { value: 'film', label: tr('ui.shareFilm') },
    { value: 'picture', label: tr('ui.sharePicture') },
  ];
  protected readonly noFilm = computed(() => {
    const why = this.blocker();
    if (why === 'https') return tr('ui.shareNoFilmHttps');
    if (why === 'encoder') return tr('ui.shareNoFilmEncoder');
    return why === 'failed' ? tr('ui.shareNoFilmFailed') : '';
  });
  protected readonly width = PREVIEW;
  protected readonly previewHeight = computed(() => (PREVIEW * cardHeight(this.shape())) / CARD_WIDTH);
  protected readonly shapes: Option<CardShape>[] = [
    { value: 'post', label: tr('ui.sharePost') },
    { value: 'story', label: tr('ui.shareStory') },
  ];
  protected readonly looks: Option<CardLook>[] = [
    { value: 'neon', label: tr('ui.shareNeon') },
    { value: 'light', label: tr('ui.shareLight') },
  ];
  protected readonly accountOptions = computed<Option<ShareAccounts>[]>(() => [
    { value: 'own', label: this.sharedOnly() ? tr('ui.shareSharedOnly') : tr('ui.shareOwn') },
    { value: 'all', label: tr('ui.shareAll') },
  ]);
  protected readonly numbers: Option<'percent' | 'amounts'>[] = [
    { value: 'percent', label: tr('ui.sharePercent') },
    { value: 'amounts', label: tr('ui.shareAmounts') },
  ];
  protected readonly note = computed(() =>
    [this.sharedOnly() && this.accounts() === 'own' ? tr('ui.shareNoOwn') : '', this.remark()]
      .filter(Boolean)
      .join(' '),
  );

  private readonly preview = viewChild<ElementRef<HTMLCanvasElement>>('preview');
  private readonly text = viewChild<ElementRef<HTMLPreElement>>('text');
  private readonly injector = inject(Injector);
  private readonly announcer = inject(Announcer);
  private readonly fonts = cardFonts();

  constructor() {
    void filmBlocker().then((why) => this.blocker.set(why));
    effect(() => {
      if (this.open()) untracked(() => this.amounts.set(false));
    });
    effect(() => {
      if (!this.open()) return;
      const film = this.blocker() === null && !this.pictureFirst() && !stillMotion();
      untracked(() => this.kind.set(film ? 'film' : 'picture'));
    });
    effect((cleanup) => {
      const canvas = this.preview()?.nativeElement;
      const card = this.card();
      const look = this.look();
      const shape = this.shape();
      const film = this.kind() === 'film';
      this.previewHeight();
      untracked(() => {
        this.file.set(null);
        this.making.set(film && !!card);
        this.said.set('');
        this.copied.set('');
      });
      if (!canvas || !card) return;
      const stop = new AbortController();
      let frame = 0;
      cleanup(() => {
        stop.abort();
        cancelAnimationFrame(frame);
      });
      const draw = (c: HTMLCanvasElement, t: number | null = null) =>
        drawCard(c, { look, shape, frame: card.frame, body: card.body, count: card.count, t });
      // The file is ready before the tap: a share sheet needs a fresh tap, which a slow wait would use up.
      void this.fonts.then(async () => {
        if (stop.signal.aborted) return;
        draw(canvas);
        if (film && !stillMotion()) {
          const start = performance.now();
          const play = () => {
            draw(canvas, ((performance.now() - start) / 1000) % FILM_SECONDS);
            frame = requestAnimationFrame(play);
          };
          frame = requestAnimationFrame(play);
        }
        try {
          const file = film
            ? await cardFilm(card.file, draw, shape, stop.signal)
            : await cardFile(card.file, draw, shape);
          if (stop.signal.aborted) return;
          this.making.set(false);
          this.file.set(file);
        } catch {
          if (stop.signal.aborted) return;
          this.making.set(false);
          this.blocker.set('failed');
        }
      });
    });
  }

  protected async share() {
    const file = this.file();
    if (!file) return;
    const data = { files: [file] };
    if (navigator.canShare?.(data)) {
      try {
        await navigator.share(data);
        return;
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return;
      }
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    this.tell(tr(file.type === 'video/mp4' ? 'ui.shareFilmDownloaded' : 'ui.shareDownloaded'));
  }

  protected async copy() {
    const text = this.card()?.text;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      this.tell(tr('ui.shareCopied'));
      this.copied.set(text);
    } catch {
      this.tell(tr('ui.shareSelectAndCopy'));
      this.copied.set(text);
      afterNextRender(
        () => {
          const pre = this.text()?.nativeElement;
          if (!pre) return;
          getSelection()?.selectAllChildren(pre);
          pre.focus();
        },
        { injector: this.injector },
      );
    }
  }

  private tell(text: string) {
    this.said.set(text);
    this.announcer.say(text);
  }
}
