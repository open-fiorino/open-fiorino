import { ChangeDetectionStrategy, Component, computed, input, model } from '@angular/core';
import { get } from '../../core/api';
import { tr } from '../../core/i18n';
import { Choices, type Option } from '../../ui';
import { type Broker, type Wrapper, WRAPPERS } from '../investments/model';
import { TranslocoPipe } from '@jsverse/transloco';

const NOTES: Record<Wrapper, string> = {
  regular: tr('import.kindRegular'),
  ike: tr('import.kindIke'),
  ikze: tr('import.kindIkze'),
  oki: tr('import.kindOki'),
  ppk: tr('import.kindPpk'),
};

/** Tiles with the kinds of account a broker offers. Nothing is picked at first: no file says which one it is. */
@Component({
  selector: 'app-account-kind',
  imports: [TranslocoPipe, Choices],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<ui-choices
    [label]="'import.accountKind' | transloco"
    [options]="options()"
    [(value)]="kind"
  />`,
})
export class AccountKind {
  readonly broker = input.required<string>();
  readonly kind = model<Wrapper | null>(null);
  private readonly list = get<{ brokers: Broker[] }>(() => ({ url: 'investments/brokers' }));
  protected readonly options = computed<Option<Wrapper | null>[]>(() => {
    const types = this.list.value()?.brokers.find((b) => b.id === this.broker())?.types;
    return WRAPPERS.filter((w) => !types || types.includes(w.value)).map((w) => ({
      ...w,
      note: NOTES[w.value],
    }));
  });
}
