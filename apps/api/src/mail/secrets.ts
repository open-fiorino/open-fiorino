import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { logLine } from '../common/log.js';

const MIN_KEY_LENGTH = 32;
const NO_KEY =
  'Na serwerze nie ustawiono klucza BILANS_SECRET_KEY, więc skrzynka i sejf haseł są wyłączone. Poproś administratora o jego ustawienie.';

/** Reads the key from `BILANS_SECRET_KEY` or the file named by `BILANS_SECRET_KEY_FILE`. */
export function keyFromEnv(env: NodeJS.ProcessEnv = process.env): string | null {
  const file = env['BILANS_SECRET_KEY_FILE'];
  const raw = file ? readFileSync(file, 'utf8') : env['BILANS_SECRET_KEY'];
  const key = raw?.trim() ?? '';
  return key.length >= MIN_KEY_LENGTH ? key : null;
}

/** Seals short secrets (passwords) with AES-256-GCM. Without a key nothing can be sealed or opened. */
export class SecretBox {
  private readonly key: Buffer | null;

  constructor(key: string | null) {
    this.key = key ? createHash('sha256').update(key).digest() : null;
  }

  get enabled(): boolean {
    return this.key !== null;
  }

  seal(plain: string): string {
    const key = this.need();
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', key, iv);
    const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
    return `v1:${Buffer.concat([iv, c.getAuthTag(), body]).toString('base64')}`;
  }

  open(sealed: string): string {
    const key = this.need();
    const raw = Buffer.from(sealed.replace(/^v1:/, ''), 'base64');
    const d = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
  }

  /** The key, or the error that tells the person to ask the administrator for one. */
  need(): Buffer {
    if (!this.key) throw new ServiceUnavailableException(NO_KEY);
    return this.key;
  }
}

@Injectable()
export class Secrets extends SecretBox {
  constructor() {
    super(serverKey());
  }
}

function serverKey(): string | null {
  const log = new Logger('Secrets');
  try {
    const key = keyFromEnv();
    if (!key && (process.env['BILANS_SECRET_KEY'] || process.env['BILANS_SECRET_KEY_FILE'])) {
      log.warn(
        logLine`The secret key is shorter than ${MIN_KEY_LENGTH} characters; mailbox import stays off.`,
      );
    }
    return key;
  } catch {
    log.warn('The secret key file cannot be read; mailbox import stays off.');
    return null;
  }
}
