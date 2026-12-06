// The payment agent: a bounded Claude tool-use loop whose only tool is `pay`.
// If the API is unavailable (no key, error, timeout, refusal) a rule-based parser
// drives the SAME pay tool, so the demo keeps working and the guard still decides.
import Anthropic from '@anthropic-ai/sdk';
import type { Guard } from '@changed-hands/core';
import { parseIntent } from './fallback';
import { MAX_AMOUNT, PAY_TOOL, runPayTool, toolResultForModel } from './tool';
import type { PayToolCall } from './tool';
import {
  REPLY_NOTHING_PAID,
  REPLY_NO_INTENT,
  REPLY_NO_NAME,
  buildSystemPrompt,
  replyForCall,
  replyForValidationError,
  replyIsFaithful,
} from './voice';

export const DEFAULT_MODEL = 'claude-sonnet-5-5';

/** The slice of the Anthropic client the loop uses; tests inject a stub with this shape. */
export interface AnthropicLike {
  messages: {
    create(params: Anthropic.MessageCreateParamsNonStreaming, options?: { signal?: AbortSignal }): Promise<Anthropic.Message>;
  };
}

export interface PaymentAgentOptions {
  guard: Guard;
  /** Defaults to a real client when ANTHROPIC_API_KEY is set; otherwise the agent runs in fallback mode. */
  anthropic?: AnthropicLike;
  /** Defaults to env AGENT_MODEL, then claude-sonnet-5-5. */
  model?: string;
  /** Cap on model round trips per message. Default 4. */
  maxTurns?: number;
  /** Wall-clock budget for the whole LLM loop. Default 20000 ms. */
  timeoutMs?: number;
  /** Amount used when the user names none ("pay alice again"). Default "5". */
  defaultAmount?: string;
  /** Per-payment cap in USDC. Default 100. */
  maxAmount?: number;
}

export type AgentMode = 'llm' | 'fallback';
export type FallbackReason = 'no_api_key' | 'api_error' | 'timeout' | 'model_refusal' | 'no_answer';

export interface AgentRunResult {
  reply: string;
  toolCalls: PayToolCall[];
  mode: AgentMode;
  /** Why the rule-based path ran. A category only: never an error message, so nothing sensitive leaks. */
  fallbackReason?: FallbackReason;
}

export interface PaymentAgent {
  run(message: string, ctx: { defaultName?: string }): Promise<AgentRunResult>;
}

class LlmFailure extends Error {
  constructor(readonly reason: FallbackReason) {
    super(reason);
  }
}

export function createPaymentAgent(opts: PaymentAgentOptions): PaymentAgent {
  const { guard } = opts;
  const model = opts.model ?? process.env.AGENT_MODEL ?? DEFAULT_MODEL;
  const maxTurns = Math.max(1, opts.maxTurns ?? 4);
  const timeoutMs = opts.timeoutMs ?? 20_000;
  const defaultAmount = opts.defaultAmount ?? '5';
  const maxAmount = opts.maxAmount ?? MAX_AMOUNT;
  const client = opts.anthropic ?? (process.env.ANTHROPIC_API_KEY ? new Anthropic({ maxRetries: 1, timeout: timeoutMs }) : null);

  async function runFallback(message: string, ctx: { defaultName?: string }, reason: FallbackReason, done: PayToolCall[] = []): Promise<AgentRunResult> {
    const base = { mode: 'fallback' as const, fallbackReason: reason };
    const intent = parseIntent(message, ctx, defaultAmount);
    if (intent.kind === 'none') return { ...base, reply: REPLY_NO_INTENT, toolCalls: done };
    if (intent.kind === 'need-name') return { ...base, reply: REPLY_NO_NAME, toolCalls: done };
    const out = await runPayTool(guard, { name: intent.name, amount: intent.amount }, maxAmount);
    if (!out.ok) return { ...base, reply: replyForValidationError(out.error), toolCalls: done };
    return { ...base, reply: replyForCall(out.call), toolCalls: [...done, out.call] };
  }

  async function runLlm(message: string, ctx: { defaultName?: string }, toolCalls: PayToolCall[]): Promise<AgentRunResult> {
    if (!client) throw new LlmFailure('no_api_key');
    const system = buildSystemPrompt({ ...(ctx.defaultName ? { defaultName: ctx.defaultName } : {}), defaultAmount, maxAmount });
    const messages: Anthropic.MessageParam[] = [{ role: 'user', content: message }];
    const abort = new AbortController();
    const deadline = new Promise<never>((_, reject) => {
      const t = setTimeout(() => {
        abort.abort();
        reject(new LlmFailure('timeout'));
      }, timeoutMs);
      abort.signal.addEventListener('abort', () => clearTimeout(t));
    });
    deadline.catch(() => {});

    const loop = async (): Promise<string> => {
      for (let turn = 0; turn < maxTurns; turn++) {
        const res = await client.messages.create({ model, max_tokens: 1024, system, tools: [PAY_TOOL], messages }, { signal: abort.signal });
        if (res.stop_reason === 'refusal') throw new LlmFailure('model_refusal');
        const uses = res.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
        if (res.stop_reason !== 'tool_use' || uses.length === 0) {
          return res.content.filter((b): b is Anthropic.TextBlock => b.type === 'text').map((b) => b.text).join(' ').trim();
        }
        messages.push({ role: 'assistant', content: res.content });
        const results: Anthropic.ToolResultBlockParam[] = [];
        for (const use of uses) {
          if (use.name !== 'pay') {
            results.push({ type: 'tool_result', tool_use_id: use.id, is_error: true, content: `Unknown tool "${use.name}". The only tool is pay.` });
            continue;
          }
          const out = await runPayTool(guard, use.input, maxAmount);
          if (out.ok) {
            toolCalls.push(out.call);
            results.push({ type: 'tool_result', tool_use_id: use.id, content: toolResultForModel(out.call) });
          } else {
            results.push({ type: 'tool_result', tool_use_id: use.id, is_error: true, content: out.error });
          }
        }
        messages.push({ role: 'user', content: results });
      }
      return ''; // out of turns without a closing message
    };

    try {
      const text = await Promise.race([loop(), deadline]);
      const last = toolCalls[toolCalls.length - 1];
      if (replyIsFaithful(text, last)) return { reply: text, toolCalls, mode: 'llm' };
      // Out of turns, an empty reply, a payment claim the tool did not make, or a drift from the 6a voice.
      return { reply: last ? replyForCall(last) : text ? REPLY_NOTHING_PAID : REPLY_NO_INTENT, toolCalls, mode: 'llm' };
    } finally {
      abort.abort(); // stops the timer and any request still in flight
    }
  }

  return {
    async run(message, ctx) {
      const toolCalls: PayToolCall[] = [];
      try {
        return await runLlm(message, ctx, toolCalls);
      } catch (e) {
        const reason: FallbackReason = e instanceof LlmFailure ? e.reason : 'api_error';
        // Log a category only: never the error text, prompt or key.
        console.warn(`[agent] LLM unavailable (${reason}); using rule-based fallback`);
        // If a payment already ran, never replay it: report that one instead of paying again.
        const last = toolCalls[toolCalls.length - 1];
        if (last) return { reply: replyForCall(last), toolCalls, mode: 'fallback', fallbackReason: reason };
        return runFallback(message, ctx, reason);
      }
    },
  };
}
