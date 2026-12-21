import { describe, expect, it } from 'vitest';
import { encodingFor, originOf, OUTSIDE, withPreview } from './web.js';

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

describe('the preview of a link', () => {
  const p = { title: 'Ola', description: '14 odznak', image: 'link-4.jpg' };

  it('goes into the head, with every sign of a name as text', () => {
    const name = `"><script>alert('$&')</script>`;
    const html = withPreview('<head></head><body></body>', { ...p, title: name }, 'https://dom.example');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&#60;script&#62;alert(&#39;$&#38;&#39;)');
    expect(html).toContain('content="https://dom.example/pictures/link-4.jpg"');
    expect(html).toMatch(/<\/head><body><\/body>$/);
  });

  it('takes the address the browser used, and none that is not one', () => {
    const origin = (headers: Record<string, string>) => originOf({ headers, protocol: 'http' } as never);
    expect(origin({ host: '127.0.0.1:4400' })).toBe('http://127.0.0.1:4400');
    expect(
      origin({ host: 'app:4400', 'x-forwarded-host': 'dom.example, x', 'x-forwarded-proto': 'https' }),
    ).toBe('https://dom.example');
    expect(origin({ host: 'a"b' })).toBe('');
    expect(origin({ host: 'dom.example', 'x-forwarded-proto': 'javascript' })).toBe('');
    expect(origin({})).toBe('');
  });

  it('is only for pages opened from outside', () => {
    for (const path of ['/invite/a', '/access/a', '/api/public/home-invites/a', '/api/auth/invite/a'])
      expect(OUTSIDE.test(path), path).toBe(true);
    for (const path of ['/', '/join/a', '/p/a', '/badges/invitation', '/payments/p/a', '/api/profile'])
      expect(OUTSIDE.test(path), path).toBe(false);
  });
});
