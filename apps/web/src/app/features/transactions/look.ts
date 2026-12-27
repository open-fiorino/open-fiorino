import type { IconName } from '../../ui';
import { categoryIcon } from './category-icon';

/** The colour and the icon of the envelope a category is in. */
export interface CategoryLook {
  color: number;
  icon: string;
}

/** What stands before the name of a category: an icon and a colour. */
export interface Look {
  icon: IconName | null;
  color: number | null;
}

/** The look of its envelope; without one the icon known by the name, in grey; nothing without a category. */
export function lookOf(name: string | null | undefined, look: CategoryLook | null | undefined): Look {
  if (!name) return { icon: null, color: null };
  return look
    ? { icon: look.icon as IconName, color: look.color }
    : { icon: categoryIcon(name), color: null };
}

/** Green for money coming in, red for money going out, nothing for a transfer between own accounts. */
export function tone(amount: number, transfer: boolean): 'up' | 'down' | '' {
  if (transfer || amount === 0) return '';
  return amount > 0 ? 'up' : 'down';
}
