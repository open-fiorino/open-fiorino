import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';

/** A page for people without an account, opened from a link: a neon band with one sentence, and cards that reach into it. */
@Component({
  selector: 'app-outside',
  imports: [TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main>
      <header>
        <div>
          <p>{{ kicker() || ('common.brand' | transloco) }}</p>
          <h1>{{ heading() }}</h1>
        </div>
      </header>
      <div class="cards"><ng-content /></div>
    </main>
  `,
  styles: `
    main {
      min-height: 100dvh;
      padding-bottom: 32px;
    }
    header {
      padding: 28px 16px 84px;
      background: var(--neon-header);
      color: var(--on-neon);
    }
    header > div,
    .cards {
      width: min(480px, 100%);
      margin-inline: auto;
    }
    header p {
      margin-bottom: 12px;
      color: var(--on-neon-2);
    }
    h1 {
      max-width: 12em;
      font-size: var(--type-2xl);
      line-height: 1.15;
      text-wrap: balance;
      overflow-wrap: anywhere;
    }
    .cards {
      display: flex;
      flex-direction: column;
      gap: 16px;
      margin-top: -60px;
      padding-inline: 16px;
    }
    @media (min-width: 512px) {
      .cards {
        padding-inline: 0;
      }
    }
  `,
})
export class Outside {
  readonly heading = input.required<string>();
  readonly kicker = input('');
}
