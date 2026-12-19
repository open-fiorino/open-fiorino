import { inject, Injectable } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { type RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { tr } from './i18n';

@Injectable()
export class AppTitle extends TitleStrategy {
  private readonly title = inject(Title);

  override updateTitle(state: RouterStateSnapshot) {
    const own = this.buildTitle(state);
    this.title.setTitle(own ? tr('core.pageTitle', { own }) : tr('common.brand'));
  }
}
