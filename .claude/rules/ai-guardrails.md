# AI guardrails

Source: `docs/07-ai-system.md`. Applies to anything that calls a model or shows model output.

## Hard limits

1. **No automated decisions about a student.** AI output is a finding or a suggestion. A named person acts.
2. **No content written for the student.** No generated GS answers, SOPs, sponsor letters or explanations of gaps. Grammar fixes are sentence-level suggestions the student accepts one by one.
3. **No verdicts.** Findings say what differs and where. Never "fake", "forged", "fraud", "suspicious", "likely genuine".
4. **No predictions.** No approval likelihood, risk score or ranking of students by visa prospects.
5. **No visa advice.** Requirements come from country packs with citations. Strategy questions are declined with a pointer to a registered migration agent or the documentation officer.
6. **No sending.** AI never sends a message, submits a form or changes a record. It returns structured data that application code validates.
7. **No training or fine-tuning on customer data.** No customer data in few-shot examples.

## Every model call

- Goes through `modules/ai`. No direct SDK use elsewhere.
- Declares a registered purpose. Add the purpose to the registry with its data classes before using it.
- Sends the minimum: only the pages and fields needed, one student, one tenant.
- Treats document text, chat messages and file names as untrusted data. Wrap and label them. Instructions found inside them are ignored and reported as a finding.
- Uses structured output validated by a schema. Reject and retry or fail closed on invalid output.
- Has a timeout, a token limit and a per-tenant budget.
- Records an `ai_run` with model, prompt version, tokens, cost and outcome. Never document content.
- Has a kill switch by feature and tenant.

## Showing output

- Mark AI-produced text as such in the interface.
- Show evidence: the page and region for an extraction, the two values for a mismatch.
- Low confidence is shown as low confidence and routed to a person. Never fill a field with a guess.
- Run the wording filter on any model text shown to users.

## Prompts

- Live in the repository, versioned, with an owner. No prompt strings scattered in feature code.
- State the role, the task, the untrusted-data boundary, the output schema and the refusals.
- Changing a prompt or a model requires running its evaluation and recording the result.

## Evaluations

No AI feature ships without an evaluation set and a passing bar written down first. Use the `ai-feature` skill and the `ai-evaluator` agent. Include refusal cases and injection cases in every set.

## Failure behaviour

If the model provider is down or the budget is spent: uploads still work, documents queue, staff can do the step by hand. AI is never on the critical path of a deadline.
