import jsQR from 'jsqr';
import { describe, expect, it } from 'vitest';
import { qrMatrix } from './qr-code';

/** Renders the matrix with a quiet zone, 4 pixels a module, and reads it back with a real decoder. */
function decode(m: boolean[][]): string | undefined {
  const scale = 4;
  const side = (m.length + 8) * scale;
  const pixels = new Uint8ClampedArray(side * side * 4).fill(255);
  m.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (!dark) return;
      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) {
          const i = (((y + 4) * scale + dy) * side + (x + 4) * scale + dx) * 4;
          pixels.fill(0, i, i + 3);
        }
      }
    }),
  );
  return jsQR(pixels, side, side)?.data;
}

describe('qrMatrix', () => {
  it('reads back a sign-in key address', () => {
    const uri =
      'otpauth://totp/OpenFiorino%3Aola%40example.com?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=OpenFiorino';
    expect(decode(qrMatrix(uri))).toBe(uri);
  });

  it('reads back texts of every size up to version 10, Polish letters too', () => {
    expect(decode(qrMatrix('Zażółć gęślą jaźń'))).toBe('Zażółć gęślą jaźń');
    for (const length of [1, 14, 15, 40, 90, 120, 150, 180, 213]) {
      const text = 'OpenFiorino 0123456789 '.repeat(20).slice(0, length);
      const m = qrMatrix(text);
      expect(decode(m), `${length} characters`).toBe(text);
    }
  });

  it('grows with the text and refuses what does not fit', () => {
    expect(qrMatrix('a')).toHaveLength(21);
    expect(qrMatrix('a'.repeat(100))).toHaveLength(4 * 6 + 17);
    expect(() => qrMatrix('a'.repeat(300))).toThrow();
  });
});
