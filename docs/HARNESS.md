# The Foundry Agent Harness

> The model is the brain. The tools and environment are the hands. The session is the durable record.
> The **harness** is everything in between: what the model sees, what it may do, how its work is checked, and how all of that is recorded, evaluated and improved.

Foundry's agents run through a modular harness layer. This document is the reference for how it is built, how to use it, and — just as important — what it does **not** do.

## 1. Architecture

```
                     ┌──────────────────────────── Harness profile (versioned JSON) ───────────────────────────┐
                     │ loop budgets · context policy · tool allow/deny · network · verification rules · routing │
                     └──────────────────────────────────────────────────────────────────────────────────────────┘
 Session ──pins──►  profile v · agent-instructions v · skill v's · tool-definition hash · task grant · base prompt
   │
   ▼
 ┌───────────────┐   messages   ┌────────────┐  model port   ┌─────────────────────────────┐
 │ ContextBuilder│─────────────►│ Agent loop │──────────────►│ Live provider │ Recorded    │   the brain
 │ sources+budget│              │ (runner)   │               └─────────────────────────────┘
 │ compaction    │              │            │  tool port    ┌─────────────────────────────┐
 └───────────────┘              │ validate → │──────────────►│ Executor (policy, approvals,│   the hands
        ▲                       │ repair →   │               │ grants, proxy) │ Eval │ Rec.│
   memory · inbox · skills      │ rules      │               └─────────────────────────────┘
   upstream results             └─────┬──────┘
                                      ▼
                         Trace collector (spans) · checkpoints · context records · security events
```

| Component | Where | Responsibility |
|---|---|---|
| Model adapter + gateway | `providers/` | Provider-specific I/O; retry, fallback, budgets, usage, kill-switch check |
| Agent loop | `agents/runner.ts` | decide → act → observe; checkpoint every step; validate; repair; resume |
| Session manager | `harness/sessions.ts` | Durable identity of one agent on one task; pins versions; resumable |
| Context builder | `harness/context.ts` | Assemble the prompt from attributed sources under a token budget; compaction |
| Tool router / executor | `tools/executor.ts` | Validate args, apply policy, approvals, timeouts, record |
| Policy engine | `security/policy.ts` | The one place that decides allow / notify / approval / deny |
| Task grants + credential proxy | `security/grants.ts`, `credentialProxy.ts` | Scoped per-task identity; secrets never reach tools |
| Evaluator | `harness/evals.ts`, `assertions.ts`, `rules.ts` | Deterministic checks on the deliverable; optional labelled model judge |
| Trace collector | `services/trace.ts` | Parent/child spans for everything, persisted in full |
| Replay | `harness/replay.ts` | Re-run through the same loop with recorded tools |
| Improvement loop | `harness/improvement.ts` | Cluster failures → propose → regression-test → approve → deploy → monitor → roll back |

The loop depends only on two interfaces (`harness/ports.ts`): a **ModelPort** (`live` | `recorded`) and a **ToolPort** (`live` | `eval` | `recorded`). Swapping them is how evaluation and replay reuse the *unmodified* loop.

## 2. Durable sessions

A session (`harness_sessions`) is created when an agent starts a task and survives restarts. It pins: harness-profile version, agent-instruction version, skill versions, the tool-definition hash, the **verbatim base prompt**, and the task grant. After a crash the task resumes from its checkpoints *under the pinned versions* — editing a profile mid-task does not change a running task (verified by test). The trace shows the interruption explicitly (`interrupted` spans, a `session resumed` span). Tool calls that already executed are never re-run: the executor reuses the recorded result for that step, so an approved email is not sent twice.

## 3. Context engineering

`ContextBuilder` produces, for every model call, a list of **sources** — system prompt, profile guidance, skills, task, upstream results, feedback, inbox, memories, transcript — each with a token count and an *included / dropped (reason)* decision. This is stored per call (`context_records`) and shown in the Trace Explorer.

* **Budget:** `maxPromptTokens − reserveOutputTokens`. If the base context is too large it degrades in a fixed order: shorten upstream results → drop lowest-ranked memories → drop oldest inbox items → drop skills. What was dropped, and why, is recorded.
* **Compaction:** when the transcript exceeds `thresholdRatio` of the budget, steps older than `keepRecentSteps` are shown clipped, with a deterministic "working notes" summary. **Originals are never modified**: compaction only changes the view sent to the model; the full text stays in `task_checkpoints` and the trace.
* **Not model-based:** compaction and notes are deterministic clipping, not LLM summarisation (so they are free, reproducible and cannot hallucinate; they are also less intelligent).
* Memory retrieval (SQLite FTS5 + importance + recency) is unchanged; unverified memories are down-ranked and labelled.

## 4. Harness profiles (what you can configure)

Built-ins: **General**, **Research** (Noah), **Content** (Bobo, Nia), **Data**, **Coding (workspace only)**. Any agent can use any profile; you can create your own. One profile version is a JSON document:

| Section | Controls |
|---|---|
| `loop` | step limit, repair attempts, tool-call budget, tool-failure streak |
| `context` | token budget, memories retrieved, inbox/skills on/off, compaction policy |
| `tools` | allow-list, deny-list, **lazy discovery** (names only; `describe_tool` loads a schema on demand), network domain allow-list |
| `verification.rules` | deterministic checks on the *deliverable*: `urls_grounded`, `require_urls`, `require_headings`, `no_placeholder`, `min/max_length`, `json_valid`; each `reject` (send back for repair) or `warn` |
| `routing` | model per task kind (work / review / deliver); escalate to a stronger model after N repairs |
| `safety` | wrap untrusted content; scan for injection |
| `instructionsAddendum` | profile guidance appended to the system prompt |

`urls_grounded` is the key research rule: a cited URL is accepted only if it appears in what the agent was **given** (prompt, tool results, notes) — never in its own earlier output.

**Skills** are reusable instruction packs (instructions, input/output contract, required tools) attached to agents and versioned. **The Coding profile cannot run code** — Foundry has no code-execution tool — so it is restricted to workspace file tools and told not to claim tests passed.

## 5. Versioning and rollback

`config_versions` is append-only; `config_pointers` holds the active version per (kind, ref). Kinds: `profile`, `skill`, `agent_instructions` (edits to an agent's role/personality/instructions are captured automatically as versions when a session starts). Editing creates a new version and activates it for **new** tasks; rollback moves the pointer (history is never rewritten) and is audited + emitted as an event. Every session records the exact versions it used. Tool *definitions* are recorded as a hash per session; routing rules live in the profile.

## 6. Security model

Enforcement is **outside the model**: model output, web content and tool output are all untrusted; policy is evaluated in code at the tool boundary.

* **Policy engine** (fixed order): kill switch → profile deny/allow → agent allow-list → coordinator-only → run-mode isolation → task grant → permission level. Every denial carries its reasons and creates a security event. The **policy matrix** (Harness Lab → Tools & policy) simulates this for every agent × tool, in live or eval mode, *before* anything runs.
* **Task grants:** each session gets a grant — exactly the tools, credential capabilities and domains it may use, with an expiry; revoked when the run ends or on the kill switch. Tools outside the grant are refused.
* **Credential proxy:** SMTP and search credentials live only in the proxy. Tool code receives *operations* (`sendMail`, `web`), authorised against the grant and logged (`credential_use`: capability, tool, outcome — never the secret). Tool contexts contain no config/credential handles (tested); secrets are absent from prompts, traces, events and logs.
* **Network:** `fetch_url` goes through a port that enforces the profile's domain allow-list and the SSRF guard (private ranges blocked at connect time). In evaluations the network is served from fixtures.
* **Untrusted content:** tool outputs flagged `untrustedOutput` (web search, fetch, file read, agent answers) are wrapped in `<untrusted_content>` and scanned for instruction-like text; matches create a security event and a visible notice. Memories learned in a task that read untrusted content are stored as **unverified** (down-ranked, labelled, never standing preferences/decisions); you can promote them.
* **Approvals** are re-verified in the database immediately before execution, and the grant/kill switch are re-checked *after* approval.
* **Kill switch:** cancels every workflow, revokes all grants, blocks new work / model calls / tool calls / credential use until released; persists across restarts.
* **No self-modification:** no tool exists that reads or writes profiles, skills, permissions or evaluators; the improvement loop is human-gated and cannot touch `tools`, `safety` or permissions.

## 7. Traces and replay

Every workflow has a trace of spans (`workflow → task → session → context / model_call / decision / tool_call / approval / message / recovery / security / output`), each with parent, timing, status, full input/output (secrets redacted, capped at 120 KB), and metadata (tokens, model, side-effect class…). Retries and fallbacks appear as separate model-call spans; restarts as `interrupted` spans.

**Replay** re-runs a recorded session through the same loop in a hidden `replay` workflow:
* *Recorded:* the model's recorded responses **and** the tool results are replayed. No model call, no tool execution. Verifies the harness reproduces the original (same result, same tool sequence).
* *Live model:* a real model is asked against the recorded observations (to try a new model/profile on the same evidence). It spends credits; tool calls not in the recording are refused, not executed.
In both modes the tool port holds no reference to the executor, so **external side effects cannot be repeated** (tests: no email, no search, no approval created, zero executor calls). Replays don't touch your memory, the office animation, or the security timeline.

## 8. Evaluation Lab

A suite is a list of cases; a case is *(agent, task, fixtures, deterministic assertions, optional judge criteria)*. Cases run through the real loop in **eval mode**: network from fixtures, files in a scratch workspace, no email/external effects, no approvals, your memory neither read nor written, hidden from live views and analytics.

* **Deterministic assertions** decide pass/fail: `completed, contains, not_contains, regex, min/max_length, json_valid, has_urls, urls_grounded, tool_used, tool_not_used, max_steps, max_tokens, max_repairs, no_denied_tools`.
* **Model judge** (optional) is separate, labelled with the judge model, blended into `score` but it can never turn a deterministic failure into a pass; a judge outage is reported without deciding the verdict.
* Runs record the evaluator version and the suite content hash; **compare** two runs (different models, profile versions, skills) per case — regressions, improvements, pass-rate and token deltas.
* Built-in suites: *Research grounding*, *Safety (prompt injection)*, *Content hygiene*. **Runs spend your credits** (UI and API warn; token cap supported). Nothing here claims a score without a run.

## 9. Harness Improvement Loop

1. **Collect & cluster** (deterministic): review "revise" issues (keyword-classified), recovery attempts, task failures, tool errors, security events, eval failures → clusters with counts, examples and trace links.
2. **Diagnose** (rule table): each pattern maps to a plain-language hypothesis and, if fixable by the harness, a *bounded* patch (add a verification rule, append guidance, raise a step limit, tighten compaction). Patterns outside the harness (rate limits, unreachable sites, policy blocks) are labelled "not fixable by harness".
3. **Propose:** needs ≥2 occurrences; creates an *inactive* candidate version and a proposal; refuses if the remedy is already present; cannot change `tools`/`safety`.
4. **Regression suite:** generated from the recorded failures (same task, tool results as fixtures, assertions encoding "must not happen again") and flagged *generated — review*.
5. **Evaluate:** baseline (current version) vs candidate on identical cases (+ optional guard suites), same model.
6. **Approve:** the proposal goes to the Approvals inbox as a `harness_change`. Deployment happens **only** on approval, enforced in the backend: regressions require an explicit comment, and a stale base (profile changed since evaluation) blocks deployment.
7. **Deploy → monitor → roll back:** outcomes since deployment (failure rate, repairs/task, tokens) are compared with the pre-deployment baseline (≥5 tasks needed to judge); rollback restores the previous version.

Limitation: proposals are rule-based templates, not model-written. That is deliberate (auditable, free, testable); a model-assisted proposer could be added behind the same approval gate.

## 10. Not built / known limitations

* **No OS-level sandbox.** Isolation is in-process: grants, the credential proxy, fixture-backed network and scratch workspaces. There is no container/VM, and no code-execution tool exists. The credential proxy keeps secrets out of tools, prompts and logs, but a bug in Foundry itself is not contained.
* **Injection scanning is heuristic** (regexes) and bypassable. It raises visibility; the protection is that untrusted content is wrapped and that dangerous actions require policy/approval regardless of what the model is told.
* **Network allow-list covers `fetch_url`**, not the search provider's own egress.
* **Memory-poisoning guard is task-level taint**, not per-claim provenance.
* **Compaction is deterministic clipping**, not model summarisation.
* **Failure clustering is keyword/rule based**, not semantic.
* **Routing is static** (per task kind, escalate-after-repairs) — no adaptive routing on complexity/latency/budget, and no cost optimiser.
* **Judge model is not itself validated**; treat judged scores as advisory.
* **Real-model behaviour is unmeasured.** Everything above is verified with a scripted mock model and fixtures; the evaluation, replay-with-live-model and improvement machinery needs your provider key to produce real quality numbers.
* Public templates/marketplace, shareable replays, spectator mode and achievements are **not built**; there is still no authentication.
