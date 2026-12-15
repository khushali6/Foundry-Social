# Readiness audit: 70 failure scenarios

Each scenario is checked against the code. Statuses:

- **Tested**: implemented, with an automated test.
- **Implemented**: in the code, but with no dedicated test.
- **Partial**: some of the protection exists.
- **Missing**: not implemented.
- **N/A**: does not apply to Foundry's model.

**The model.** One signed-in user is one fully isolated space. There are no shared workspaces, teams, roles or invitations (an owner decision). In multi-user mode, each Clerk user gets:
- their own database, folder and media;
- their own encrypted keys, with an **empty** server environment;
- their own job queue and their own rate limit.

The code is in `apps/runtime/src/auth/multiUser.ts`. Brands live inside a user's space, so a brand can never be shared across users.

Fixed in this pass: **#10 and #70** (account data deletion), **#40** (uploads must be real files), and **#58 and #60** (per-user storage cap).

## 1. Isolation (one user = one space)

| # | Status | Evidence / note |
|---|---|---|
| 1 Cross-user leakage | Tested | A separate DB and folder per user. `multiUser.test.ts`: "gives every user a separate workspace" and "deletes only my own data" |
| 2 ID manipulation | Tested | The user ID comes only from the verified Clerk token (`sub`). No client-sent user or workspace ID is read |
| 3 Memory contamination | Implemented | Memory lives in the user's own DB. Within a user, memory and feedback are keyed by brand |
| 4 Vector search leakage | Implemented | Semantic search runs inside the user's DB and is filtered by brand |
| 5 File URL guessing | Implemented | Files are served only through the user's own app (`/api/intel/:brand/media/:id/file`), with no raw paths. Another user's IDs don't exist in your DB |
| 6 Job under wrong user | Implemented | Each user has their own Foundry instance and queue, so a job can't run in another user's process |
| 7 Backup mixes data | Implemented | Backups are per user, written inside that user's folder. Untested: an automated restore drill |

## 2. Accounts

| # | Status | Note |
|---|---|---|
| 8 Duplicate accounts | Partial | Clerk handles account linking. Foundry keys on Clerk's user ID, so two unlinked Clerk accounts are two spaces |
| 9 Session expires mid-run | Implemented | Jobs run server-side, independent of the browser. They continue and are visible at the next sign-in |
| 10 Deleted user keeps jobs | **Tested (new)** | `DELETE /api/account` with `{confirm:"DELETE MY DATA"}` stops the user's instance (jobs, schedules, timers) and deletes their whole folder. The Clerk login itself is removed in Clerk |
| 11 Roles | N/A | Single owner per space, by decision |
| 12 Invitations | N/A | No invitations |
| 13 Webhook provisioning | N/A | A user's space is created on first sign-in. No webhook is needed |

## 3. Agents

| # | Status | Note |
|---|---|---|
| 14 Infinite loop | Tested | Step, tool, repair and time limits, a repeated-action guard, and at most 3 critique rounds (`harness.test.ts`) |
| 15 Contradictions | Partial | Scripts cite evidence IDs, and a claims check runs before approval. There is no automatic cross-check of every sentence against facts |
| 16 Hallucinated claims | Partial | Claim checks flag unsupported claims. Testimonials need real proof (UGC). Stats are not fully verified |
| 17 Prompt injection | Tested | Fetched text is wrapped as untrusted; tools are schema- and permission-checked (`security.test.ts`) |
| 18 Lost context | Implemented | Structured project state, plus compaction with the full text kept in checkpoints |
| 19 Inconsistent voice | Implemented | One brand voice profile is passed to every stage |
| 20 Invalid JSON | Tested | Schema validation with bounded repair (`json-repair.test.ts`) |

## 4. Providers and keys

| # | Status | Note |
|---|---|---|
| 21 Key becomes invalid | Implemented | A free live check on Start, and errors mapped to "rejected key" with a fix. There is no periodic background check |
| 22 Key in logs | Tested | Redaction, plus a credential proxy so agents never see keys |
| 23 Provider outage | Tested | Circuit breaker, bounded retries, fallback models (`gateway.test.ts`) |
| 24 Fallback quality | Implemented | Fallback output goes through the same schema checks and critique |
| 25 Rate limits | Implemented | Per-provider concurrency and backoff with jitter |
| 26 Price changes | Partial | Prices are configurable and shown as estimates. Provider bills are not reconciled automatically |
| 27 API changes | Partial | Provider adapters. There are no live contract tests against real providers |

## 5. Money

| # | Status | Note |
|---|---|---|
| 28 Concurrent overspend | Tested | Atomic spend reservations (`production-safety.test.ts`) |
| 29 Actual > estimate | Partial | Per-project and monthly caps, with a pause at the cap. No per-task ceiling margin |
| 30 Cap hit mid-run | Tested | Pauses, keeps finished parts, and asks in Approvals |
| 31 Charged but timed out | Tested | Unknown-charge state; the run resumes by provider job ID or asks before paying again |
| 32 "Free" checks | Implemented | Key checks use free endpoints, and the UI says which steps cost money |
| 33 Attribution | Implemented | The ledger records brand, project, provider and kind. The new run log shows it per project. No CSV export |

## 6. Research

| # | Status | Note |
|---|---|---|
| 34 Uncrawlable site | Implemented | The X-Ray shows coverage and failure reasons. Manual input is possible |
| 35 Redirect SSRF | Tested | Every redirect is re-checked, DNS-resolved addresses are checked, and private ranges are blocked |
| 36 Marketing as fact | Implemented | Each fact has a claim type: stated, observed, interpretation, hypothesis or prediction |
| 37 Stale research | Partial | Facts are timestamped and watches refresh them. There are no per-fact expiry rules |
| 38 Irrelevant results | Implemented | Sources and provenance are shown, and owners can remove them |
| 39 Conflicting facts | Partial | Facts are de-duplicated. Conflicts are kept but not forced to be resolved |

## 7. Media

| # | Status | Note |
|---|---|---|
| 40 Corrupt upload | **Tested (new)** | Upload bytes must match the claimed type (JPEG, PNG, WebP, GIF, MP4/MOV, MP3, WAV, OGG); a renamed or damaged file is refused with a plain message |
| 41 Odd dimensions | Partial | Product photos are fitted ("contain" with a blurred background). No minimum-resolution warning |
| 42 Product looks different | Implemented | Product photos are used as references, the vision check compares against them, and there is 1 targeted redo |
| 43 AI creator misleading | Tested | An AI creator needs acknowledgement, and a synthetic-person policy finding is shown (`ugc.test.ts`) |
| 44 Voice-over cut | Tested | The voice is never trimmed, and the timeline fits the audio |
| 45 Broken export | Tested | Output is validated with ffprobe: duration, audio stream and magic bytes |
| 46 Captions off-screen | Partial | Fixed safe margins per style. No per-platform safe-area templates |
| 47 Partial failure | Tested | Parts are tracked separately, and only failed parts are retried |

## 8. Publishing

| # | Status | Note |
|---|---|---|
| 48 Publish without approval | Tested | A server-side approval gate, re-checked when the job runs |
| 49 Duplicate post | Tested | Idempotency key, unknown-outcome state, 409 reconciliation |
| 50 Account disconnects | Partial | Auth failures fail the job with a message. No proactive reconnect prompt |
| 51 Platform API change | Partial | One adapter. No contract tests |
| 52 Wrong account | Implemented | A post is bound to a brand and account at request time, and approval covers that account |
| 53 Missed time / timezone | Partial | Times are stored in UTC and shown in local time. No missed-schedule alert |
| 54 Edited after approval | Tested | A draft fingerprint is checked at publish time, so a changed draft needs a new approval |

## 9. Infrastructure

| # | Status | Note |
|---|---|---|
| 55 SQLite locks | Implemented | WAL mode and a busy timeout. Each user has their own DB, so users never contend for one database |
| 56 Restart mid-run | Tested | Checkpoints, leases and a stuck-project watchdog (`reliability.test.ts`) |
| 57 Double execution | Tested | Atomic job claims and lease fencing |
| 58 Disk fills up | **Partial (new)** | Temporary files are cleaned up after each step. New: a per-user storage cap (`FOUNDRY_USER_STORAGE_MB`, default 2048), checked on upload. No server-wide disk alert |
| 59 Unrestorable backup | Partial | Backup and restore scripts exist. No automated restore drill |
| 60 Noisy neighbour | Partial | Per-user rate limit, a global render queue, and now a storage cap. No CPU/memory cgroups |

## 10. Experience

| # | Status | Note |
|---|---|---|
| 61 Keys are confusing | Implemented | Guided key setup, a free local AI option, live key checks. Onboarding explains that chat subscriptions are not API credit |
| 62 No progress feedback | Implemented | Live stage, current agent, pipeline steps, and an office that reflects real work only |
| 63 Obscure errors | Implemented | Plain-language errors with fixes and retry |
| 64 Lost approved work | Partial | Approved scripts are kept, and edits create iterations. No full version-restore UI |
| 65 Cost distrust | Implemented | A plan with an estimate before approval, a run log with per-step costs, everything labelled as an estimate |
| 66 No help path | Missing | No help centre or diagnostic export |

## 11. Legal

| # | Status | Note |
|---|---|---|
| 67 Copyright | Partial | Rights checks on uploads and music. No similarity detection |
| 68 Uploads without rights | Tested | Ownership confirmation is required before a photo is used in production |
| 69 Fake testimonials | Tested | Review and before/after styles need real supplied proof, and first-person claims without proof are flagged |
| 70 Data retention | **Partial (new)** | Self-serve deletion now exists. Still needed: a written privacy policy, retention schedule and data export |

## Still open (recommended next, in order)

1. A self-serve **data export** (zip of the user's folder), plus a privacy and retention page (#70).
2. **Backup restore drill** in CI (#7, #59).
3. Periodic **key health** check and a social **reconnect** prompt (#21, #50).
4. A **minimum resolution** warning for product photos, and **platform safe-area** caption templates (#41, #46).
5. A **missed-schedule** alert (#53), and a help/diagnostics export with redaction (#66).
6. Provider bill **reconciliation** where providers expose usage APIs (#26, #29).
