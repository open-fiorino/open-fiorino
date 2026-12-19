import type { Chart } from '../mcp/months.js';
import type { Source } from '../mcp/read-tools.js';
import type { ChatModel, Part, ToolSpec, Turn } from './model.js';

export const LIMITS = {
  /** Characters of one question. */
  question: 500,
  /** Tokens the model may write in one reply, and characters of the saved answer. */
  answerTokens: 800,
  answer: 4000,
  /** Rounds of tool calls before the chat gives up on a question. */
  rounds: 5,
  /** Characters of one tool result sent to the model. */
  toolOutput: 20_000,
  /** Earlier messages of the conversation sent along with a question. */
  history: 10,
  /** Questions one person may ask a day, unless the server sets another number. */
  perDay: 30,
} as const;

/** What running one tool gives: text for the model, where its numbers came from, and month sums to draw. */
export type ToolRun = { content: string; source?: Source; chart?: Chart; error?: boolean };
export type Runner = (name: string, input: Record<string, unknown>) => Promise<ToolRun>;

export const GAVE_UP =
  'Nie udało się odpowiedzieć w kilku krokach. Zadaj węższe pytanie, na przykład o jeden miesiąc.';
export const NO_TOOL = (name: string) =>
  JSON.stringify({ error: `There is no tool ${name}. The chat can only read data, never change it.` });

/** Daily limit from the server setting; anything not a positive whole number keeps the default. */
export function dailyLimit(setting: string | undefined): number {
  const n = Number(setting);
  return Number.isInteger(n) && n > 0 ? n : LIMITS.perDay;
}

/** Title of a new conversation: the question, cut at a word to at most 60 characters. */
export function titleOf(question: string): string {
  const q = question.trim().replace(/\s+/g, ' ');
  if (q.length <= 60) return q;
  const cut = q.slice(0, 59);
  const space = cut.lastIndexOf(' ');
  return `${space > 30 ? cut.slice(0, space) : cut}…`;
}

export function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

/** One entry per source; the same list or screen asked twice counts once. */
export function mergeSources(sources: Source[]): Source[] {
  const seen = new Map<string, Source>();
  for (const s of sources) seen.set(JSON.stringify([s.label, s.link, s.from, s.to, s.count]), s);
  return [...seen.values()];
}

/**
 * One question to the model: it may call tools for a few rounds, then answers in text. Only tools in
 * `tools` run; any other name gets an error back, so the model cannot reach anything else. The chart is
 * the last one a tool gave, so it always holds the app's numbers, never the model's.
 */
export async function converse(
  model: ChatModel,
  system: string,
  history: Turn[],
  question: string,
  tools: ToolSpec[],
  run: Runner,
): Promise<{ text: string; sources: Source[]; chart: Chart | null }> {
  const turns: Turn[] = [...history, { role: 'user', parts: [{ type: 'text', text: question }] }];
  const sources: Source[] = [];
  let chart: Chart | null = null;
  for (let round = 0; round < LIMITS.rounds; round++) {
    const parts = await model.reply({ system, turns, tools, maxTokens: LIMITS.answerTokens });
    const calls = parts.filter((p) => p.type === 'tool_call');
    if (!calls.length) {
      const text = parts
        .map((p) => (p.type === 'text' ? p.text : ''))
        .join('')
        .trim();
      return { text: clip(text || GAVE_UP, LIMITS.answer), sources: mergeSources(sources), chart };
    }
    turns.push({ role: 'assistant', parts });
    const results: Part[] = [];
    for (const call of calls) {
      const known = tools.some((t) => t.name === call.name);
      const r = known ? await run(call.name, call.input) : { content: NO_TOOL(call.name), error: true };
      if (r.source) sources.push(r.source);
      if (r.chart) chart = r.chart;
      results.push({
        type: 'tool_result',
        id: call.id,
        content: clip(r.content, LIMITS.toolOutput),
        ...(r.error && { error: true }),
      });
    }
    turns.push({ role: 'user', parts: results });
  }
  return { text: GAVE_UP, sources: mergeSources(sources), chart: null };
}
