import { Injectable, signal } from '@angular/core';

/** Somebody has just started with one passkey and nothing else; the app says once what a second way is good for. */
@Injectable({ providedIn: 'root' })
export class SecondWay {
  readonly offer = signal(false);
}
