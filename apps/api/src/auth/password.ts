import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

export const MIN_PASSWORD = 12;

/** As much work as the minimum OWASP gives, in 16 MB of memory, which a small server has to spare. */
const COST = { N: 2 ** 14, r: 8, p: 5 };
/** Hashes made before the cost was written beside them. */
const OLD_COST = { N: 2 ** 14, r: 8, p: 1 };
type Cost = typeof COST;

const kdf = (password: string, salt: Buffer, cost: Cost): Promise<Buffer> =>
  new Promise((resolve, reject) =>
    scrypt(password, salt, 64, cost, (e, key) => (e ? reject(e) : resolve(key))),
  );

/** `N:r:p:salt:hash`. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await kdf(password, salt, COST);
  return [COST.N, COST.r, COST.p, salt.toString('hex'), key.toString('hex')].join(':');
}

/** `old`: the password fits, but its hash is cheaper than new ones and should be made again. */
export async function checkPassword(
  password: string,
  stored: string,
): Promise<{ ok: boolean; old: boolean }> {
  const parts = stored.split(':');
  const [salt, hash] = parts.slice(-2).map((x) => Buffer.from(x, 'hex')) as [Buffer, Buffer];
  const cost =
    parts.length === 5 ? { N: Number(parts[0]), r: Number(parts[1]), p: Number(parts[2]) } : OLD_COST;
  const ok = timingSafeEqual(await kdf(password, salt, cost), hash);
  return { ok, old: ok && (cost.N < COST.N || cost.r < COST.r || cost.p < COST.p) };
}

/** Words that alone, or with digits and signs around them, make a password anybody would try. */
const COMMON = new Set(
  `password passwort haslo mojehaslo tajnehaslo trudnehaslo admin administrator root user test guest login welcome witaj
   witam qwerty qwertyuiop qwertz qwertyqwerty asdfghjkl asdfgh zxcvbnm letmein iloveyou kochamcie kochamciebardzo
   kocham misiaczek kochanie sloneczko skarbie polska polskapolska warszawa krakow wroclaw gdansk poznan lodz legia
   legiawarszawa wislakrakow lechpoznan samsung iphone google facebook microsoft apple football pilkanozna liverpool
   barcelona realmadrid juventus superman batman pokemon starwars princess sunshine monkey dragon master shadow
   michael michal mateusz marcin agnieszka katarzyna aleksandra bartek kasia karolina natalia monika marek dominik
   computer komputer internet secret sekret changeme default temporary openfiorino finanse budzet pieniadze bank trustno`
    .split(/\s+/)
    .filter(Boolean),
);
const KEYBOARD = [
  'qwertyuiopasdfghjklzxcvbnm',
  'qazwsxedcrfvtgbyhnujmikolp',
  '1qaz2wsx3edc4rfv5tgb6yhn7ujm',
  '0123456789',
  'abcdefghijklmnopqrstuvwxyz',
];

const LEET: Record<string, string> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '@': 'a',
  $: 's',
};
const plain = (s: string) =>
  s
    .toLowerCase()
    .replace(/\u0142/g, 'l')
    .normalize('NFD')
    .replace(/\p{M}/gu, '');

/**
 * Whether a password is one of the first anybody would try: a common word with digits or signs around it or written
 * twice, a row of keys, a few characters over and over, or the person's own name or address. Checked here, so nothing
 * about it leaves the server.
 */
export function guessable(password: string, own: string[] = []): boolean {
  const text = plain(password);
  const bare = text.replace(/[^a-z0-9]/g, '');
  if (new Set(text).size < 5) return true;
  // The same piece again and again: "abc123abc123".
  if (/^(.{1,8}?)\1+$/.test(text)) return true;
  for (const row of KEYBOARD) {
    const back = row.split('').reverse().join('');
    if ([bare, bare.replace(/\d+$/, '')].some((x) => x.length > 5 && inRows(x, [row, back]))) return true;
  }
  const said = own
    .flatMap((x) => [plain(x), plain(x.split('@')[0]!)])
    .map((x) => x.replace(/[^a-z0-9]/g, ''));
  const common = (x: string) => COMMON.has(x) || said.includes(x);
  const core = text.replace(/^[^a-z]+|[^a-z]+$/g, '');
  if (core.length > 5 && /^(.{1,8}?)\1+$/.test(core)) return true;
  const read = core.replace(/./gs, (c) => LEET[c] ?? c);
  return common(bare) || [core, read].some((t) => t.length > 3 && common(t.replace(/[^a-z]/g, '')));
}

/** Made only of pieces of at least four keys that lie beside each other in one of `rows`. */
function inRows(text: string, rows: string[]): boolean {
  let at = 0;
  while (at < text.length) {
    let n = 0;
    while (at + n < text.length && rows.some((r) => (r + r + r).includes(text.slice(at, at + n + 1)))) n++;
    if (n < 4) return false;
    at += n;
  }
  return true;
}
