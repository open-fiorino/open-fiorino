import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { HowTo } from '../ui';
import { tr } from './i18n';

/** How to connect an own AI agent, the same in Settings and in the chat. */
@Component({
  selector: 'app-agent-how-to',
  imports: [TranslocoPipe, HowTo],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-how-to uiCardActions [heading]="'settings.connectAgent' | transloco" scene="chat" [steps]="steps">
      <p>
        {{ 'settings.otherProgram' | transloco }} <code>{{ url }}</code>
        {{ 'settings.andHeader' | transloco }} <code>Authorization: Bearer</code>
        {{ 'settings.withToken' | transloco }}
      </p>
      <p class="meta">{{ 'settings.agentScopes' | transloco }}</p>
    </ui-how-to>
  `,
  styles: `
    p {
      margin: 0;
      overflow-wrap: anywhere;
    }
  `,
})
export class AgentHowTo {
  protected readonly url = `${location.origin}/api/mcp`;
  protected readonly steps = [
    tr('settings.agentStep1'),
    tr('settings.agentStep2'),
    tr('settings.agentStep3'),
    tr('settings.agentStep4'),
  ];
}
