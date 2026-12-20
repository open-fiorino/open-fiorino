/** Puts a Brotli and a gzip copy beside each text file of the built web app, so the server only picks one. */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';

const dir = fileURLToPath(new URL('../apps/web/dist/web/browser/', import.meta.url));
const [br, gz] = [promisify(brotliCompress), promisify(gzip)];
const text = /\.(js|css|html|svg|json|txt|webmanifest)$/;
const files = (await readdir(dir, { recursive: true })).filter((f) => text.test(f));

const sizes = await Promise.all(
  files.map(async (f) => {
    const plain = await readFile(dir + f);
    // Below one packet nothing is won.
    if (plain.length < 1400) return [0, 0];
    const [small, wide] = await Promise.all([
      br(plain, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }),
      gz(plain, { level: 9 }),
    ]);
    await Promise.all([writeFile(`${dir}${f}.br`, small), writeFile(`${dir}${f}.gz`, wide)]);
    return [plain.length, small.length];
  }),
);
const kb = (i) => Math.round(sizes.reduce((s, x) => s + x[i], 0) / 1024);
console.log(`web app: ${kb(0)} KB, ${kb(1)} KB with Brotli`);
