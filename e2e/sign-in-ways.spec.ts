import { expect, test } from '@playwright/test';
import { ownServer } from './own-server';

test('screens before signing in learn the names of the ways, and nothing more', async ({ request }) => {
  const answer = await (await request.get('/api/auth/signup')).json();
  expect(answer).toEqual({ open: true, first: expect.any(Boolean), methods: [{ name: 'password' }] });
});

test('a wrong list of ways stops the start with a sentence', async () => {
  const server = await ownServer('ways');
  try {
    await server.halt();
    for (const [list, sentence] of [
      ['', 'SIGN_IN_METHODS is empty'],
      ['password,magic', 'SIGN_IN_METHODS has "magic". The app knows: password'],
    ] as const) {
      const start = await server.refused({ SIGN_IN_METHODS: list });
      expect(start.code, list).toBe(1);
      expect(start.said, list).toContain(sentence);
      expect(start.said, list).not.toContain('    at ');
    }
  } finally {
    await server.stop();
  }
});
