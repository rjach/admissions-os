/**
 * The AI gateway. Every model call in the application goes through `runAi`
 * with a registered purpose. Import from this file only.
 * Rules: .claude/rules/ai-guardrails.md and docs/07-ai-system.md.
 */
export { aiConfigFromEnv, aiProviderFromEnv, type AiConfig } from './config';
export { AiGatewayError, runAi, type AiGatewayDeps, type AiResult } from './gateway';
export { COST_CURRENCY, MODEL_PRICES } from './pricing';
export { createAnthropicProvider, type ModelProvider } from './provider';
export { type AiPurpose, type PurposeRegistry } from './purpose';
export { AI_PURPOSES, RULES_REFUSAL_PROBE, type RefusalProbeOutput } from './purposes';
export {
  AI_RUN_OUTCOMES,
  createAiRunStore,
  type AiRunOutcome,
  type AiRunRecord,
  type AiRunStore,
} from './run-store';
