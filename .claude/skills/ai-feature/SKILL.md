---
name: ai-feature
description: Add or change anything that calls a model or shows model output (document extraction, consistency findings, GS coach, reply suggestions, commission reading). Enforces the evaluation-first workflow and the AI guardrails.
---

# AI feature

## 1. Check it is allowed

Read `.claude/rules/ai-guardrails.md`. If the feature decides, predicts, accuses, advises on visas, writes content for a student, or sends anything by itself, stop. Offer the allowed form: an observation with evidence for a human.

## 2. Try without a model first

Can ordinary code do it? Comparisons, date maths, sums, completeness checks and format validation are deterministic. Use the model to read documents and language; use code to compare and decide what to flag.

## 3. Define the contract

- **Purpose name** for the registry, and the data classes it may receive.
- **Input:** exactly which pages, fields and messages. One student, one tenant.
- **Output schema:** strict, with per-field confidence and source location where relevant.
- **Refusals:** what it must decline and what it returns instead.
- **Where a person sees it** and what evidence sits beside it.

## 4. Design the evaluation before the prompt

Ask the `ai-evaluator` agent for the set design and pass bars. Build the set from synthetic or consented documents. Include clean cases, hard cases (Devanagari, handwriting, phone photos, BS dates, name variants), refusal cases and injection cases.

## 5. Write the prompt

In the prompts directory of `modules/ai`, versioned. State the task, mark untrusted content clearly, give the schema, state the refusals. No customer data in examples.

Check the provider's current documentation for model names, structured output and file input. Do not rely on memory for API details.

## 6. Wire it through the gateway

Purpose registry, data minimisation, timeout, token and budget limits, schema validation, wording filter on displayed text, `ai_run` record without content, kill switch. No direct SDK calls outside `modules/ai`.

## 7. Run the evaluation

Record the results with the prompt and model version. If it misses the bar, improve and re-run. Do not lower the bar to ship.

## 8. Choose the model by results

Smallest model that passes. Record cost per call and estimated cost per student file.

## 9. Failure path

Confirm that with the model unavailable, the surrounding workflow still works by hand.

## 10. Review and disclose

- `ai-evaluator` for the results, `compliance-reviewer` for wording and scope, `security-reviewer` if new data flows to the provider.
- Update the AI use statement and the subprocessor list if what is processed has changed.
