import { randomUUID } from 'node:crypto';

export interface MailFile {
  name: string;
  type: string;
  data: Uint8Array | string;
}

const word = (s: string) =>
  /^[\x20-\x7e]*$/.test(s) ? s : `=?utf-8?B?${Buffer.from(s).toString('base64')}?=`;
const wrap = (b64: string) => b64.replace(/.{1,76}/g, '$&\r\n');

/** An invented message as a mail server keeps it: headers, a text part and base64 attachments. */
export function writeMail(m: {
  from: string;
  subject: string;
  text?: string;
  files?: MailFile[];
  date?: Date;
  messageId?: string;
}): Buffer {
  const boundary = `b-${randomUUID()}`;
  const head = [
    `From: ${m.from}`,
    'To: ola@example.com',
    `Subject: ${word(m.subject)}`,
    `Date: ${(m.date ?? new Date()).toUTCString()}`,
    `Message-ID: ${m.messageId ?? `<${randomUUID()}@example.com>`}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
  ];
  const parts = [
    [
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: base64',
      '',
      wrap(Buffer.from(m.text ?? 'Dzień dobry.').toString('base64')),
    ].join('\r\n'),
    ...(m.files ?? []).map((f) =>
      [
        `Content-Type: ${f.type}; name="${word(f.name)}"`,
        'Content-Transfer-Encoding: base64',
        `Content-Disposition: attachment; filename="${word(f.name)}"`,
        '',
        wrap(Buffer.from(f.data).toString('base64')),
      ].join('\r\n'),
    ),
  ];
  return Buffer.from(
    `${head.join('\r\n')}\r\n\r\n${parts.map((p) => `--${boundary}\r\n${p}`).join('\r\n')}\r\n--${boundary}--\r\n`,
  );
}
