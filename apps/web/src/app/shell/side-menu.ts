import { Injectable, signal } from '@angular/core';
import type { IconName } from '../ui';
import type { TextKey } from '../core/i18n';

/** The left menu of a computer: icons with names, icons only, or hidden. */
export type MenuState = 'full' | 'icons' | 'hidden';

const STATES: MenuState[] = ['full', 'icons', 'hidden'];
const KEY = 'openfiorino.menu-state';

/** What the icon beside the logo shows now, and what it does. */
export const MENU_STATES: Record<MenuState, { icon: IconName; next: TextKey }> = {
  full: { icon: 'menuFull', next: 'shell.menuToIcons' },
  icons: { icon: 'menuIcons', next: 'shell.menuToHidden' },
  hidden: { icon: 'menuHidden', next: 'shell.menuToFull' },
};

function read(): MenuState {
  try {
    return STATES.find((s) => s === localStorage.getItem(KEY)) ?? 'full';
  } catch {
    return 'full';
  }
}

/** The state of the menu, kept in this browser; `data-menu` on the page sets its width before the first paint. */
@Injectable({ providedIn: 'root' })
export class SideMenu {
  readonly state = signal<MenuState>(read());

  constructor() {
    this.show();
  }

  next() {
    this.state.set(STATES[(STATES.indexOf(this.state()) + 1) % STATES.length]!);
    try {
      localStorage.setItem(KEY, this.state());
    } catch {
      // Without storage the state lasts until the page is loaded again.
    }
    this.show();
  }

  private show() {
    document.documentElement.dataset['menu'] = this.state();
  }
}
