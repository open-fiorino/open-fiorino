import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ConfirmWindow } from './features/auth/confirm-window';
import { SecondWayWindow } from './features/auth/second-way-window';

@Component({
  selector: 'app-root',
  imports: [ConfirmWindow, RouterOutlet, SecondWayWindow],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '<router-outlet /><app-confirm-window /><app-second-way-window />',
})
export class App {}
