import { createServer } from 'node:http';
import { expect, test } from '@playwright/test';
import { ownServer } from './own-server';

test('an own server that cannot start fails at once with what the app wrote', async () => {
  const began = Date.now();
  await expect(ownServer('broken', { PUBLIC_URL: 'not-an-address' })).rejects.toThrow(
    /ended before it was ready[\s\S]*PUBLIC_URL is "not-an-address"/,
  );
  expect(Date.now() - began).toBeLessThan(15_000);
});

test('after a restart another server on the port never stands in for the app', async () => {
  const server = await ownServer('taken');
  const stranger = createServer((_, res) => res.end('{"ok":true}'));
  try {
    await server.halt();
    const port = Number(new URL(server.baseURL).port);
    await new Promise<void>((done) => stranger.listen(port, '127.0.0.1', done));
    expect((await fetch(`${server.baseURL}/api/health`)).ok).toBe(true);
    await expect(server.resume()).rejects.toThrow(/ended before it was ready[\s\S]*EADDRINUSE/);
  } finally {
    stranger.close();
    await server.stop();
  }
});
