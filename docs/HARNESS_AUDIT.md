# Agent harness audit

The model is only one part of an agent. The **harness** is everything around it: the loop that runs it, what it is allowed to see and touch, how its work is saved, checked and stopped, and how you see what it did.

This audit compares Foundry against the eight usual harness components. For each one it lists where that component lives in the code. Most were already in place. The audit found two gaps, and both are now closed (section 9).

Paths are relative to `apps/runtime/src/` unless stated otherwise.

## 1. Execution loop

The loop runs think → act → observe until the task is done or a limit stops it.

| What | Where |
|---|---|
| Step limit, repair limit, tool-call budget ("TOOL BUDGET EXHAUSTED"), stop after repeated tool failures, a warning on the last step | `agents/runner.ts` |
| **New:** a guard against repeated identical tool calls (section 9) | `agents/runner.ts`, `packages/shared/src/harness.ts` (`loop.maxRepeatCalls`) |
| A time limit per task, using `taskTimeoutMs` (default 10 minutes) and an abort signal | `orchestration/engine.ts`, `agents/runner.ts` |
| Recoverable failures become `retry_task` recovery records, not silent crashes | `orchestration/engine.ts` |
| Studio pipeline: brief → evidence → ideas → script → at most 3 critique rounds → your approval → production → QA → report | `intel/studio.ts` (`MAX_ITERATIONS = 3`) |

## 2. Context management

The model sees only what fits in its context, and the harness records why each item was included or left out.

| What | Where |
|---|---|
| Token budget = max prompt tokens − reserved output tokens; each source is included or excluded with a recorded reason | `harness/context.ts` (`ContextBuilder`) |
| Compaction of older steps at a threshold. The full text is kept in checkpoints, so nothing is lost for replay | `harness/context.ts` |
| Progressive disclosure: tools are listed by name, and their full schema is loaded on demand with `describe_tool` | `agents/runner.ts`, `agents/prompts.ts` |

## 3. Tools and skills

| What | Where |
|---|---|
| Tool registry and executor; built-in tools | `tools/registry.ts`, `tools/builtin.ts` |
| An SSRF-safe fetch that blocks private networks unless explicitly allowed (always blocked in multi-user mode) | `tools/safeFetch.ts` |
| Skills, and per-agent profiles. These are locked for end users: owners choose only models, keys and content type | `harness/profiles.ts` |

## 4. Sandbox and permissions

| What | Where |
|---|---|
| Per-session grants for tools, capabilities and domains, each with an expiry | `security/grants.ts` |
| A credential proxy: the agent never sees raw keys | `security/credentialProxy.ts` |
| Secrets encrypted at rest, and redacted from logs and traces | `security/crypto.ts`, `security/redact.ts` |
| A separate workspace and an empty process env per user in multi-user mode | `auth/multiUser.ts` |

## 5. Memory, state and checkpoints

| What | Where |
|---|---|
| Task checkpoints after every step, used to resume after a crash | `agents/runner.ts` |
| A job queue with leases and fencing, so two workers can't run the same job | `intel/jobs.ts` |
| Idempotent production: each part is made once. An interrupted paid call is resumed, or you are asked before paying again | `intel/studio.ts`, `services/spend.ts` |
| Brand memory, feedback lessons and the reference library feed later ideation | `intel/studio.ts`, `intel/studio-craft.ts` |

## 6. Evaluation and verification

| What | Where |
|---|---|
| Final-answer validation and output rules | `agents/runner.ts` (`validateFinal`), `harness/rules.ts`, `harness/assertions.ts` |
| Eval suites, run replay and an improvement loop (changes need your approval) | `harness/evals.ts`, `harness/replay.ts`, `harness/improvement.ts` |
| Studio critique, at most 3 rounds, plus rule checks (including the honesty checks for product videos) | `intel/studio-craft.ts`, `intel/ugc.ts` |
| A vision check of finished images and frames against the brief and product photos, with 1 targeted re-generation | `media/vision.ts`, `intel/studio.ts` |
| Media output validation: magic bytes, durations, and a voice-over that is never cut | `media/` |

## 7. Safety and guardrails

| What | Where |
|---|---|
| Policy engine, kill switch and approval gates | `security/policy.ts`, `security/guard.ts` |
| Prompt-injection screening: fetched text is wrapped as untrusted data | `security/untrusted.ts` |
| Claim, policy and rights checks on every script, and a rights confirmation for uploaded photos | `intel/studio.ts` |
| Spend: atomic reservations, a per-project cap and a monthly cap. The run pauses and asks you when a cap is reached | `services/spend.ts` |
| Rate limits and per-user isolation for multi-user deployments | `auth/multiUser.ts` |

## 8. Observability and cost

| What | Where |
|---|---|
| Trace spans for every model call (`purpose · model`, tokens, cost, latency) | `services/trace.ts`, `providers/gateway.ts` |
| Usage records per call with a `purpose` column | `providers/gateway.ts` |
| A spend ledger with status reserved / charged / released / unknown | `services/spend.ts` |
| **New:** a per-project run log (section 9) | `intel/studio.ts` (`runLog`), `api/studioRoutes.ts` |

## 9. What this audit added

### 9.1 Repeated-action guard (execution loop)

**Gap.** An agent could call the same tool with the same arguments again and again, for example re-running one search that returned nothing useful. Each call counted against the tool budget, so the task wasted most of its budget before it failed.

**Fix.**
- When a tool call has the same name and arguments as `loop.maxRepeatCalls` earlier calls in the task (default 2), it is not run. The agent instead gets `REPEATED ACTION: … was not run again`, telling it to change approach.
- If the agent keeps repeating after more than 2 refusals, the task fails with `loop_exhausted`. The engine records it as recoverable and retries it.
- Arguments are compared as key-sorted JSON, so the same arguments in a different key order still count as a repeat.
- `describe_tool` is exempt.

**Test.** `tests/harness.test.ts`: "the loop guard refuses a third identical tool call, and fails a task that keeps repeating it".

### 9.2 Project run log (observability)

**Gap.** Every model call and media charge was already recorded, but the owner could not see them for a single project. "What did this cost and why?" had no answer in the UI.

**Fix.**
- `GET /api/studio/:brand/projects/:id/runlog` returns:
  - each step in plain words, for example "Ideas (Mira)", "Critique (Ava)" or "Vision check (Ava)", with its calls, failed calls, tokens, time, estimated cost and models used;
  - every media charge with its provider, attempt and status (charged, not charged, in progress, or unclear if charged);
  - totals;
  - the limits that applied: your approval, the project and monthly budgets, critique rounds, automatic re-generations, time limits and duplicate protection.
- The project page shows this as a **Run log** card under "Behind the scenes". It appears for every project that has started, including failed ones, which is where it helps most.

**Test.** `tests/ugc.test.ts` checks the run log in both end-to-end tests: the step labels, totals that equal the sum of the steps, a charged media row for video, and the vision-check step.

## 10. Known limits

- Costs in the run log are **estimates** at your configured model prices and the providers' list prices. Providers don't report exact charges.
- The run log covers studio projects. Agent workflows outside the studio are covered by the Traces page (Show all tools → Traces).
