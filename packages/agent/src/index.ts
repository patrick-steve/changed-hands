// @changed-hands/agent: a Claude tool-use loop whose only tool is `pay`.
export { DEFAULT_MODEL, createPaymentAgent } from './agent';
export type { AgentMode, AgentRunResult, AnthropicLike, FallbackReason, PaymentAgent, PaymentAgentOptions } from './agent';
export { MAX_AMOUNT, validatePayInput } from './tool';
export type { PayInput, PayToolCall } from './tool';
export { toApiJson } from './json';
