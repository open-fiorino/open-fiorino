import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ConfirmWindow } from './features/auth/confirm-window';

@Component({
  selector: 'app-root',
  imports: [ConfirmWindow, RouterOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '<router-outlet /><app-confirm-window />',
})
export class App {}
