export type Part =
  | { type: 'text'; text: string }
  | { type: 'tool_call'; id: string; name: string; input: Record<string, unknown> }
  | { type: 'tool_result'; id: string; content: string; error?: boolean };

export interface Turn {
  role: 'user' | 'assistant';
  parts: Part[];
}

export interface ToolSpec {
  name: string;
  description: string;
  /** JSON Schema of the input object. */
  schema: Record<string, unknown>;
}

export interface ModelRequest {
  system: string;
  turns: Turn[];
  tools: ToolSpec[];
  maxTokens: number;
}

/** A language model that answers with text or asks for tool calls. Swappable: one class per provider. */
export abstract class ChatModel {
  abstract reply(request: ModelRequest): Promise<Part[]>;
}

/** Raised when the provider cannot be reached or refuses the request. */
export class ModelError extends Error {}

type ClaudeBlock =
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
  | { type: 'tool_result'; tool_use_id: string; content: string; is_error?: boolean };

const toClaude = (p: Part): ClaudeBlock => {
  if (p.type === 'text') return p;
  if (p.type === 'tool_call') return { type: 'tool_use', id: p.id, name: p.name, input: p.input };
  return { type: 'tool_result', tool_use_id: p.id, content: p.content, ...(p.error && { is_error: true }) };
};

/** Claude through the Messages API (`POST /v1/messages`), with plain `fetch`. */
export class ClaudeModel extends ChatModel {
  constructor(
    private readonly apiKey: string,
    private readonly model: string,
    private readonly url = 'https://api.anthropic.com/v1/messages',
  ) {
    super();
  }

  async reply(r: ModelRequest): Promise<Part[]> {
    let res: Response;
    try {
      res = await fetch(this.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': this.apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: this.model,
          max_tokens: r.maxTokens,
          system: r.system,
          tools: r.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.schema })),
          messages: r.turns.map((t) => ({ role: t.role, content: t.parts.map(toClaude) })),
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(60_000),
      });
    } catch (e) {
      throw new ModelError('model unreachable', { cause: e });
    }
    if (!res.ok) throw new ModelError(`model answered ${res.status}`);
    const body = (await res.json()) as { content: ClaudeBlock[] };
    return body.content.flatMap((b): Part[] => {
      if (b.type === 'text') return [{ type: 'text', text: b.text }];
      if (b.type === 'tool_use') return [{ type: 'tool_call', id: b.id, name: b.name, input: b.input }];
      return [];
    });
  }
}
