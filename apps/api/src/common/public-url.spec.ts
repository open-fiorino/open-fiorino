import { describe, expect, it } from 'vitest';
import { publicUrl } from './public-url.js';

const of = (PUBLIC_URL?: string, PORT?: string) => publicUrl({ PUBLIC_URL, PORT });

describe('PUBLIC_URL', () => {
  it('is a scheme, a host and a port', () => {
    expect(of('https://openfiorino.example.com')).toBe('https://openfiorino.example.com');
    expect(of(' http://192.168.1.20:4400/ ')).toBe('http://192.168.1.20:4400');
    expect(of('https://openfiorino.example.com:443')).toBe('https://openfiorino.example.com');
  });
  it('is this computer when it is not given', () => {
    expect(of()).toBe('http://localhost:4400');
    expect(of('', '4433')).toBe('http://localhost:4433');
  });
  it.each([
    'openfiorino.example.com',
    'localhost:4400',
    'ftp://openfiorino.example.com',
    'https://openfiorino.example.com/app',
    'https://openfiorino.example.com?a=1',
    'https://openfiorino.example.com/#x',
    'https://ola:secret@openfiorino.example.com',
    'https://',
  ])('%s is refused with what to give', (url) => {
    expect(() => of(url)).toThrow(/^PUBLIC_URL is ".*"\. Give only the scheme, the host and the port/);
  });
});
