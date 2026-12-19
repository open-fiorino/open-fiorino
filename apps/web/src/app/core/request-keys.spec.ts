import { describe, expect, it } from 'vitest';
import { requestKeys } from './request-keys';

describe('requestKeys', () => {
  it('keeps the key until the request is answered', () => {
    const first = requestKeys.of('a');
    expect(first).toMatch(/^[0-9a-f]{32}$/);
    expect(requestKeys.of('a')).toBe(first);
    expect(requestKeys.of('b')).not.toBe(first);
    requestKeys.answered('a');
    expect(requestKeys.of('a')).not.toBe(first);
  });
  it('keeps it when the form fails after saving, and drops it when the form is done', () => {
    requestKeys.begin();
    const first = requestKeys.of('c');
    requestKeys.answered('c');
    expect(requestKeys.end(false)).toBe(true);
    requestKeys.begin();
    expect(requestKeys.of('c')).toBe(first);
    requestKeys.answered('c');
    requestKeys.end(true);
    expect(requestKeys.of('c')).not.toBe(first);
  });
  it('says when nothing was saved', () => {
    requestKeys.begin();
    requestKeys.of('d');
    expect(requestKeys.end(false)).toBe(false);
  });
});
