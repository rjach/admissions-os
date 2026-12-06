/**
 * The AI gateway. Every model call in the application goes through `runAi`
 * with a registered purpose. Nothing outside modules/ai imports any other file
 * in it (ESLint enforces this): the provider, prices and stores stay internal.
 * Rules: .claude/rules/ai-guardrails.md and docs/07-ai-system.md.
 */
export { createAiGatewayDeps, type AiGatewaySetup } from './deps';
export { AiGatewayError, runAi, type AiGatewayDeps, type AiResult } from './gateway';
export { type AiPurpose } from './purpose';
export { AI_PURPOSES } from './purposes';
export { type AiRunOutcome } from './run-store';
// The same wording rules guard text people write that students read: templates and return reasons.
export { findForbiddenWording, type WordingCategory } from './wording-filter';
