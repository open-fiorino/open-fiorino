import { ViewportScroller } from '@angular/common';
import { inject, provideEnvironmentInitializer } from '@angular/core';
import { Router, Scroll } from '@angular/router';

const pathOf = (url: string) => url.split(/[?#]/)[0];

/**
 * A new screen opens at its top and the back button returns to where one was. A choice kept in the address
 * (`urlState`) stays on the same screen, so the page does not move.
 */
export const provideScroll = () =>
  provideEnvironmentInitializer(() => {
    const scroller = inject(ViewportScroller);
    let path = '';
    scroller.setHistoryScrollRestoration('manual');
    inject(Router).events.subscribe((e) => {
      if (!(e instanceof Scroll)) return;
      const url = 'urlAfterRedirects' in e.routerEvent ? e.routerEvent.urlAfterRedirects : e.routerEvent.url;
      const moved = pathOf(url) !== path;
      path = pathOf(url)!;
      // After the new screen is drawn.
      setTimeout(() => {
        if (e.anchor) scroller.scrollToAnchor(e.anchor);
        else if (moved) scroller.scrollToPosition(e.position ?? [0, 0]);
      });
    });
  });
