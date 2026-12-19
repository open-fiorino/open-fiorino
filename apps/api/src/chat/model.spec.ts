import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClaudeModel, ModelError } from './model.js';

const request = {
  system: 'SYS',
  maxTokens: 100,
  tools: [{ name: 'list_loans', description: 'Loans', schema: { type: 'object', properties: {} } }],
  turns: [
    { role: 'user' as const, parts: [{ type: 'text' as const, text: 'Ile kredytu?' }] },
    {
      role: 'assistant' as const,
      parts: [{ type: 'tool_call' as const, id: 't1', name: 'list_loans', input: {} }],
    },
    {
      role: 'user' as const,
      parts: [{ type: 'tool_result' as const, id: 't1', content: '[]', error: true }],
    },
  ],
};

afterEach(() => vi.unstubAllGlobals());

describe('ClaudeModel', () => {
  it('speaks the Messages API and reads text and tool calls back', async () => {
    const fetch = vi.fn(async () =>
      Response.json({
        content: [
          { type: 'text', text: 'Sprawdzam.' },
          { type: 'tool_use', id: 't2', name: 'list_loans', input: {} },
        ],
      }),
    );
    vi.stubGlobal('fetch', fetch);
    const parts = await new ClaudeModel('KEY', 'claude-test').reply(request);
    expect(parts).toEqual([
      { type: 'text', text: 'Sprawdzam.' },
      { type: 'tool_call', id: 't2', name: 'list_loans', input: {} },
    ]);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect(init.headers).toMatchObject({ 'x-api-key': 'KEY', 'anthropic-version': '2023-06-01' });
    expect(init.redirect, 'a redirect would carry the key elsewhere').toBe('error');
    expect(JSON.parse(init.body as string)).toEqual({
      model: 'claude-test',
      max_tokens: 100,
      system: 'SYS',
      tools: [{ name: 'list_loans', description: 'Loans', input_schema: { type: 'object', properties: {} } }],
      messages: [
        { role: 'user', content: [{ type: 'text', text: 'Ile kredytu?' }] },
        { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'list_loans', input: {} }] },
        {
          role: 'user',
          content: [{ type: 'tool_result', tool_use_id: 't1', content: '[]', is_error: true }],
        },
      ],
    });
  });

  it('turns a refused request into a model error', async () => {
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 401 }));
    await expect(new ClaudeModel('BAD', 'x').reply(request)).rejects.toBeInstanceOf(ModelError);
  });
});
