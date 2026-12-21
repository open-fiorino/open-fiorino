import { ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { get } from '../core/api';

/** The last line of every screen: the site of the project, once it has one, and the version that runs here. */
@Component({
  selector: 'app-version-line',
  imports: [TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (project.value(); as p) {
      @if (site(); as s) {
        <a [href]="p.homepage" target="_blank" rel="noopener">{{ s }} &#64; {{ p.version }}</a>
      } @else {
        {{ 'common.brand' | transloco }} &#64; {{ p.version }}
      }
    }
  `,
  styles: `
    /* Its place is there before the answer, so nothing moves. */
    :host {
      display: block;
      min-height: 1lh;
      margin-top: auto;
      padding-top: 36px;
      box-sizing: content-box;
      color: var(--text-2);
      font-size: var(--type-xs);
      line-height: 1.5;
      text-align: center;
      overflow-wrap: anywhere;
    }
    a {
      color: inherit;
    }
    @media print {
      :host {
        display: none;
      }
    }
  `,
})
export class VersionLine {
  protected readonly project = get<{ version: string; homepage: string | null }>(() => ({ url: 'project' }));
  protected readonly site = computed(() => {
    const at = this.project.hasValue() ? this.project.value()!.homepage : null;
    return at && new URL(at).host.replace(/^www\./, '');
  });
}
