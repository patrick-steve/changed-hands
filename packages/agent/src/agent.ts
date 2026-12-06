// The payment agent: a bounded Claude tool-use loop whose only tool is `pay`.
// If the API is unavailable (no key, error, timeout, refusal) a rule-based parser
// drives the SAME pay tool, so the demo keeps working and the guard still decides.
import Anthropic from '@anthropic-ai/sdk';
import { GuardInvariantError } from '@changed-hands/core';
import type { Guard } from '@changed-hands/core';
import { parseIntent } from './fallback';
import { MAX_AMOUNT, PAY_TOOL, runPayTool, toolResultForModel, validatePayInput } from './tool';
import type { PayToolCall } from './tool';
import {
  REPLY_MODEL_REFUSED,
  REPLY_NOTHING_PAID,
  REPLY_NO_INTENT,
  REPLY_NO_NAME,
  REPLY_PAY_ERROR,
  buildSystemPrompt,
  modelTextIsSafe,
  replyForCall,
  replyForValidationError,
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
  /**
   * Errors from a started payment check that the caller wants back instead of the
   * generic "couldn't finish" reply (e.g. the API's own 4xx/5xx errors). Never retried.
   */
  rethrow?: (e: unknown) => boolean;
}

export type AgentMode = 'llm' | 'fallback';
export type FallbackReason = 'no_api_key' | 'api_error' | 'timeout';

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

/** Models that take output_config.effort. Others (e.g. Haiku 4.5) reject it, so it is not sent. */
const SUPPORTS_EFFORT = /^claude-(?:sonnet-(?:5|4-6)|opus-(?:5|4-[678])|fable-5|mythos-5|haiku-5)/;

export function createPaymentAgent(opts: PaymentAgentOptions): PaymentAgent {
  const { guard } = opts;
  const model = opts.model ?? process.env.AGENT_MODEL ?? DEFAULT_MODEL;
  const maxTurns = Math.max(1, opts.maxTurns ?? 4);
  const timeoutMs = opts.timeoutMs ?? 20_000;
  const defaultAmount = opts.defaultAmount ?? '5';
  const maxAmount = opts.maxAmount ?? MAX_AMOUNT;
  const client = opts.anthropic ?? (process.env.ANTHROPIC_API_KEY ? new Anthropic({ maxRetries: 1, timeout: timeoutMs }) : null);

  async function runFallback(message: string, ctx: { defaultName?: string }, reason: FallbackReason): Promise<AgentRunResult> {
    const base = { mode: 'fallback' as const, fallbackReason: reason };
    const intent = parseIntent(message, ctx, defaultAmount);
    if (intent.kind === 'none') return { ...base, reply: REPLY_NO_INTENT, toolCalls: [] };
    if (intent.kind === 'need-name') return { ...base, reply: REPLY_NO_NAME, toolCalls: [] };
    const out = await runPayTool(guard, { name: intent.name, amount: intent.amount }, maxAmount);
    if (!out.ok) return { ...base, reply: replyForValidationError(out.error), toolCalls: [] };
    return { ...base, reply: replyForCall(out.call), toolCalls: [out.call] };
  }

  /**
   * The deadline covers only the model calls. Tools run OUTSIDE it: a payment, once started,
   * is awaited to its result and is never abandoned, retried or followed by a fallback.
   */
  async function runLlm(message: string, ctx: { defaultName?: string }, toolCalls: PayToolCall[], state: { payStarted: boolean }): Promise<AgentRunResult> {
    if (!client) throw new LlmFailure('no_api_key');
    const system = buildSystemPrompt({ ...(ctx.defaultName ? { defaultName: ctx.defaultName } : {}), defaultAmount, maxAmount });
    const messages: Anthropic.MessageParam[] = [{ role: 'user', content: message }];
    let modelMs = 0;

    const callModel = async (): Promise<Anthropic.Message> => {
      const remaining = timeoutMs - modelMs;
      if (remaining <= 0) throw new LlmFailure('timeout');
      const abort = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          abort.abort();
          reject(new LlmFailure('timeout'));
        }, remaining);
      });
      const started = Date.now();
      try {
        const params: Anthropic.MessageCreateParamsNonStreaming = {
          model,
          max_tokens: 4096,
          system,
          tools: [PAY_TOOL],
          // At most one tool call per response; never forced (forced tool choice 400s on current models).
          tool_choice: { type: 'auto', disable_parallel_tool_use: true },
          messages,
          ...(SUPPORTS_EFFORT.test(model) ? { output_config: { effort: 'low' as const } } : {}),
        };
        return await Promise.race([client.messages.create(params, { signal: abort.signal }), deadline]);
      } finally {
        clearTimeout(timer);
        modelMs += Date.now() - started;
      }
    };

    for (let turn = 0; turn < maxTurns; turn++) {
      const res = await callModel();
      // A refusal is answered politely. It is never retried through the regex parser.
      if (res.stop_reason === 'refusal') return { reply: REPLY_MODEL_REFUSED, toolCalls, mode: 'llm' };
      const uses = res.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
      if (res.stop_reason !== 'tool_use' || uses.length === 0) {
        const text = res.content.filter((b): b is Anthropic.TextBlock => b.type === 'text').map((b) => b.text).join(' ').trim();
        return { reply: modelTextIsSafe(text) ? text : REPLY_NOTHING_PAID, toolCalls, mode: 'llm' };
      }
      messages.push({ role: 'assistant', content: res.content });
      const results: Anthropic.ToolResultBlockParam[] = [];
      for (const use of uses) {
        if (use.name !== 'pay') {
          results.push({ type: 'tool_result', tool_use_id: use.id, is_error: true, content: `Unknown tool "${use.name}". The only tool is pay.` });
          continue;
        }
        const checked = validatePayInput(use.input, maxAmount);
        if (!checked.ok) {
          results.push({ type: 'tool_result', tool_use_id: use.id, is_error: true, content: checked.error });
          continue;
        }
        // One pay per message. Flag it BEFORE awaiting so no failure path can replay it.
        state.payStarted = true;
        const out = await runPayTool(guard, checked.input, maxAmount);
        if (!out.ok) throw new Error('unreachable: input was validated');
        toolCalls.push(out.call);
        // The reply is always the deterministic text for the call(s) that ran, never model text.
        return { reply: toolCalls.map(replyForCall).join('\n'), toolCalls, mode: 'llm' };
      }
      messages.push({ role: 'user', content: results });
    }
    return { reply: REPLY_NOTHING_PAID, toolCalls, mode: 'llm' }; // out of turns without a pay
  }

  return {
    async run(message, ctx) {
      const toolCalls: PayToolCall[] = [];
      const state = { payStarted: false };
      try {
        return await runLlm(message, ctx, toolCalls, state);
      } catch (e) {
        if (state.payStarted) {
          // A payment was already started: never fall back and never run another one.
          if (e instanceof GuardInvariantError) throw e; // funds may have moved: surface it loudly
          if (opts.rethrow?.(e)) throw e;
          console.warn('[agent] payment check failed after it started; not retrying');
          return { reply: REPLY_PAY_ERROR, toolCalls, mode: 'llm' };
        }
        const reason: FallbackReason = e instanceof LlmFailure ? e.reason : 'api_error';
        // Log a category only: never the error text, prompt or key.
        console.warn(`[agent] LLM unavailable (${reason}); using rule-based fallback`);
        return runFallback(message, ctx, reason);
      }
    },
  };
}
