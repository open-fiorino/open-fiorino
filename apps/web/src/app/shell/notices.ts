import { Injectable, signal, type TemplateRef } from '@angular/core';

/** What the shell says about a screen, such as that its add-on is off. The header shows it under its band. */
@Injectable({ providedIn: 'root' })
export class ShellNotices {
  readonly template = signal<TemplateRef<unknown> | null>(null);
}
