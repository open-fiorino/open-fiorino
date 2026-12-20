import { booleanAttribute, ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Avatar, Picture, plural } from '../../ui';
import { BadgeSign } from './badge-sign';
import { type PublicProfile, signed } from './public-model';
import { BADGE_TEXTS, CREST_NAMES } from './texts';

/** Who invites: a name with the crest, or with the first letter, the number of badges, and the first `limit` of them. */
@Component({
  selector: 'app-person-card',
  imports: [Avatar, BadgeSign, Picture, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let p = profile();
    <div class="who">
      @if (p.crest; as c) {
        <ui-picture [of]="{ kind: 'crest', level: c.level }" drawn />
      } @else {
        <ui-avatar [name]="p.name" [size]="64" />
      }
      <div>
        @if (!nameless()) {
          <p class="name">{{ p.name }}</p>
        }
        @if (p.crest; as c) {
          <p>{{ 'badges.crestLevel' | transloco: { level: c.level, name: crests[c.level - 1] } }}</p>
        }
        @if (p.badges; as b) {
          <p class="meta">{{ count(b.count) }}</p>
        }
        @if (nameless() && !p.crest && !p.badges) {
          <p class="meta">{{ 'badges.nameOnly' | transloco }}</p>
        }
      </div>
    </div>
    @if (top().length) {
      <ul>
        @for (b of top(); track b.id) {
          <li>
            <app-badge-sign [badge]="signed(b)" drawn />
            <span>{{ texts[b.id].name }}</span>
            @if (b.home) {
              <span class="visually-hidden">{{ 'badges.signHome' | transloco }}</span>
            }
          </li>
        }
      </ul>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .who {
      display: flex;
      align-items: center;
      gap: 14px;
    }
    .who ui-picture {
      flex: none;
      width: 104px;
    }
    .who > div {
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .name {
      font-size: var(--type-xl);
      font-weight: 500;
      line-height: 1.2;
    }
    ul {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 16px 4px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      font-size: var(--type-s);
      line-height: 1.25;
      text-align: center;
      overflow-wrap: anywhere;
      hyphens: auto;
    }
    app-badge-sign {
      width: 100%;
      max-width: 92px;
    }
  `,
})
export class PersonCard {
  readonly profile = input.required<PublicProfile>();
  readonly limit = input(6);
  /** The heading of the page has the name already. */
  readonly nameless = input(false, { transform: booleanAttribute });
  protected readonly top = computed(() => this.profile().badges?.top.slice(0, this.limit()) ?? []);
  protected readonly texts = BADGE_TEXTS;
  protected readonly crests = CREST_NAMES;
  protected readonly signed = signed;
  protected readonly count = (n: number) => plural(n, 'badges.shownCount');
}
