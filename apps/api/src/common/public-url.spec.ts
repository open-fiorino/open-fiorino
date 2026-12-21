import { describe, expect, it } from 'vitest';
import { publicUrl } from './public-url.js';

const of = (PUBLIC_URL?: string, PORT?: string) => publicUrl({ PUBLIC_URL, PORT });

describe('PUBLIC_URL', () => {
  it('is a scheme, a host and a port', () => {
    expect(of('https://bilans.example.com')).toBe('https://bilans.example.com');
    expect(of(' http://192.168.1.20:4400/ ')).toBe('http://192.168.1.20:4400');
    expect(of('https://bilans.example.com:443')).toBe('https://bilans.example.com');
  });
  it('is this computer when it is not given', () => {
    expect(of()).toBe('http://localhost:4400');
    expect(of('', '4433')).toBe('http://localhost:4433');
  });
  it.each([
    'bilans.example.com',
    'localhost:4400',
    'ftp://bilans.example.com',
    'https://bilans.example.com/app',
    'https://bilans.example.com?a=1',
    'https://bilans.example.com/#x',
    'https://ola:secret@bilans.example.com',
    'https://',
  ])('%s is refused with what to give', (url) => {
    expect(() => of(url)).toThrow(/^PUBLIC_URL is ".*"\. Give only the scheme, the host and the port/);
  });
});
