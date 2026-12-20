import { describe, expect, it } from 'vitest';
import { encodingFor } from './web.js';

describe('encodingFor', () => {
  const copies = new Set(['main.js.br', 'main.js.gz', 'old.js.gz']);
  const name = (accept: string, file = 'main.js') => encodingFor(file, accept, copies)?.[0] ?? null;

  it('gives the smallest copy the browser accepts', () => {
    expect(name('gzip, deflate, br, zstd')).toBe('br');
    expect(name('gzip')).toBe('gzip');
    expect(name('GZIP;q=0.5, br;q=0.1')).toBe('br');
    expect(name('br', 'old.js')).toBeNull();
    expect(name('br, gzip', 'old.js')).toBe('gzip');
  });

  it('gives the plain file to a browser that accepts none or refuses it', () => {
    for (const accept of ['', 'identity', 'br;q=0', 'br;q=0, gzip;q=0.0']) expect(name(accept)).toBeNull();
    expect(name('br', 'picture.webp')).toBeNull();
  });
});
