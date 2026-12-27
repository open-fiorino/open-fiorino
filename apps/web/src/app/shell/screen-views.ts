import { Injectable, signal } from '@angular/core';
import type { View } from './path';

/** Views of the open screen, given by its header while they stand in the menu as entries nested under it. */
@Injectable({ providedIn: 'root' })
export class ScreenViews {
  private owner: object | null = null;
  readonly views = signal<View[] | null>(null);

  set(owner: object, views: View[] | null) {
    if (!views && this.owner !== owner) return;
    this.owner = views ? owner : null;
    this.views.set(views);
  }
}
