import { afterEach, describe, expect, it } from 'vitest';
import { neighbourOf } from './focus';

const place = (control: HTMLElement) => {
  const list = control.closest<HTMLElement>('ul')!;
  const item = [...list.children].findIndex((i) => i.contains(control));
  const nth = [...list.children[item]!.querySelectorAll('button')].indexOf(control as HTMLButtonElement);
  return { control, list, item, nth, card: control.closest<HTMLElement>('ui-card') };
};

describe('neighbourOf', () => {
  afterEach(() => (document.body.innerHTML = ''));
  const draw = (names: string[]) => {
    document.body.innerHTML = `<main><h1>Ekran</h1><ui-card><h2>Lista</h2><ul>${names
      .map((n) => `<li><button>Zmień ${n}</button><button>Usuń ${n}</button></li>`)
      .join('')}</ul></ui-card></main>`;
    return (name: string) =>
      [...document.querySelectorAll('button')].find((b) => b.textContent === `Usuń ${name}`)!;
  };
  const after = (names: string[], removed: string) => {
    const at = place(draw(names)(removed));
    at.control.closest('li')!.remove();
    return neighbourOf(at, document)?.textContent;
  };

  it('goes to the same button of the next item, else of the one before, else to the title of the card', () => {
    expect(after(['a', 'b', 'c'], 'a')).toBe('Usuń b');
    expect(after(['a', 'b', 'c'], 'b')).toBe('Usuń c');
    expect(after(['a', 'b', 'c'], 'c')).toBe('Usuń b');
    expect(after(['a'], 'a')).toBe('Lista');
  });

  it('goes to the title of the screen when the whole card is gone', () => {
    const at = place(draw(['a'])('a'));
    at.card!.remove();
    expect(neighbourOf(at, document)?.textContent).toBe('Ekran');
  });
});
