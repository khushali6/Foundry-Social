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
| 7 Backup mixes data | Tested | Backups are per user, inside that user's folder. Every backup is integrity-checked; `care.test.ts` runs a restore drill |

## 2. Accounts

| # | Status | Note |
|---|---|---|
| 8 Duplicate accounts | Config | Set in Clerk, not code: Dashboard → User & authentication → keep "account linking" on so Google and GitHub sign-ins with the same verified email become one user. Foundry keys on Clerk's user ID |
| 9 Session expires mid-run | Implemented | Jobs run server-side, independent of the browser. They continue and are visible at the next sign-in |
| 10 Deleted user keeps jobs | **Tested (new)** | `DELETE /api/account` with `{confirm:"DELETE MY DATA"}` stops the user's instance (jobs, schedules, timers) and deletes their whole folder. The Clerk login itself is removed in Clerk |
| 11 Roles | N/A | Single owner per space, by decision |
| 12 Invitations | N/A | No invitations |
| 13 Webhook provisioning | N/A | A user's space is created on first sign-in. No webhook is needed |

## 3. Agents

| # | Status | Note |
|---|---|---|
| 14 Infinite loop | Tested | Step, tool, repair and time limits, a repeated-action guard, and at most 3 critique rounds (`harness.test.ts`) |
| 15 Contradictions | Tested | Every sentence with a number is compared with evidence about the same subject; a different number is a "contradiction" that blocks production. Wording-level contradictions without numbers are still only caught by the critic |
| 16 Hallucinated claims | Tested | Stats (percentages, multipliers, customer counts) must appear in the evidence or production is blocked. Testimonials need real proof (UGC) |
| 17 Prompt injection | Tested | Fetched text is wrapped as untrusted; tools are schema- and permission-checked (`security.test.ts`) |
| 18 Lost context | Implemented | Structured project state, plus compaction with the full text kept in checkpoints |
| 19 Inconsistent voice | Implemented | One brand voice profile is passed to every stage |
| 20 Invalid JSON | Tested | Schema validation with bounded repair (`json-repair.test.ts`) |

## 4. Providers and keys

| # | Status | Note |
|---|---|---|
| 21 Key becomes invalid | Tested | A free live check on Start, plus a background check every 12 hours shown under Settings → Your data → Key health |
| 22 Key in logs | Tested | Redaction, plus a credential proxy so agents never see keys |
| 23 Provider outage | Tested | Circuit breaker, bounded retries, fallback models (`gateway.test.ts`) |
| 24 Fallback quality | Implemented | Fallback output goes through the same schema checks and critique |
| 25 Rate limits | Implemented | Per-provider concurrency and backoff with jitter |
| 26 Price changes | Implemented | Estimates sit next to the real invoice amount the owner types in (Settings → Your data → Provider bills). Not pulled automatically from provider APIs |
| 27 API changes | Implemented | `tests/contracts.live.test.ts` checks the real OpenAI, Gemini, ElevenLabs and Zernio response shapes. Opt-in (`FOUNDRY_LIVE_TESTS=1` plus keys); not yet run against the real services |

## 5. Money

| # | Status | Note |
|---|---|---|
| 28 Concurrent overspend | Tested | Atomic spend reservations (`production-safety.test.ts`) |
| 29 Actual > estimate | Tested | Each paid step must fit under the caps with a 25% margin (`FOUNDRY_SPEND_MARGIN`). Bill comparison flags months off by more than 20%; OpenAI bills can be imported |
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
| 37 Stale research | Tested | Facts expire by stage (trends 30 days, social/competitor 120, the rest 365) and are left out of new projects, with a "refresh research" note |
| 38 Irrelevant results | Implemented | Sources and provenance are shown, and owners can remove them |
| 39 Conflicting facts | Tested | Facts about the same thing with different numbers are both left out until one is rejected, and the project lists the pair |

## 7. Media

| # | Status | Note |
|---|---|---|
| 40 Corrupt upload | **Tested (new)** | Upload bytes must match the claimed type (JPEG, PNG, WebP, GIF, MP4/MOV, MP3, WAV, OGG); a renamed or damaged file is refused with a plain message |
| 41 Odd dimensions | Implemented | Photos are fitted ("contain" with a blurred background), and the preflight warns when a photo's short side is under 720px |
| 42 Product looks different | Implemented | Product photos are used as references, the vision check compares against them, and there is 1 targeted redo |
| 43 AI creator misleading | Tested | An AI creator needs acknowledgement, and a synthetic-person policy finding is shown (`ugc.test.ts`) |
| 44 Voice-over cut | Tested | The voice is never trimmed, and the timeline fits the audio |
| 45 Broken export | Tested | Output is validated with ffprobe: duration, audio stream and magic bytes |
| 46 Captions off-screen | Implemented | Vertical caption margins per platform (TikTok, Reels, Shorts), on top of the style margin. Not visually checked on every device |
| 47 Partial failure | Tested | Parts are tracked separately, and only failed parts are retried |

## 8. Publishing

| # | Status | Note |
|---|---|---|
| 48 Publish without approval | Tested | A server-side approval gate, re-checked when the job runs |
| 49 Duplicate post | Tested | Idempotency key, unknown-outcome state, 409 reconciliation |
| 50 Account disconnects | Implemented | An auth failure when publishing marks the account "needs reconnect" and Social Accounts shows a reconnect banner; a successful sync clears it |
| 51 Platform API change | Implemented | Zernio contract test (opt-in, see #27). Not yet run against the real service |
| 52 Wrong account | Implemented | A post is bound to a brand and account at request time, and approval covers that account |
| 53 Missed time / timezone | Tested | Times are stored in UTC. Every 5 minutes, posts more than 15 minutes past their slot get a plain "missed its slot" message and an event |
| 54 Edited after approval | Tested | A draft fingerprint is checked at publish time, so a changed draft needs a new approval |

## 9. Infrastructure

| # | Status | Note |
|---|---|---|
| 55 SQLite locks | Implemented | WAL mode and a busy timeout. Each user has their own DB, so users never contend for one database |
| 56 Restart mid-run | Tested | Checkpoints, leases and a stuck-project watchdog (`reliability.test.ts`) |
| 57 Double execution | Tested | Atomic job claims and lease fencing |
| 58 Disk fills up | Tested | Per-user cap covers uploads and new production. The server checks free disk every 5 minutes, logs when low, and pauses uploads and new videos when critical. Diagnostics show disk space |
| 59 Unrestorable backup | Tested | Every backup is integrity-checked (a damaged one is deleted and reported). A restore drill runs in the test suite |
| 60 Noisy neighbour | Implemented | Per-user rate limit, a global render queue, storage caps, and FFmpeg at lower CPU priority (nice 10). No hard CPU/memory limits per user (needs containers/cgroups at deploy) |

## 10. Experience

| # | Status | Note |
|---|---|---|
| 61 Keys are confusing | Implemented | Guided key setup, a free local AI option, live key checks. Onboarding explains that chat subscriptions are not API credit |
| 62 No progress feedback | Implemented | Live stage, current agent, pipeline steps, and an office that reflects real work only |
| 63 Obscure errors | Implemented | Plain-language errors with fixes and retry |
| 64 Lost approved work | Tested | Project → Behind the scenes → Script versions: restore any earlier version; it is saved as a new version and needs approval again |
| 65 Cost distrust | Implemented | A plan with an estimate before approval, a run log with per-step costs, everything labelled as an estimate |
| 66 No help path | Implemented | Settings → Help and diagnostics: common fixes and a redacted diagnostics download (no key values, content or emails) |

## 11. Legal

| # | Status | Note |
|---|---|---|
| 67 Copyright | Tested | Scripts that share 30%+ of their wording with a saved reference post are blocked; 45%+ overlap with the brand's own earlier videos or posts is flagged as a repeat. Images and audio are not compared |
| 68 Uploads without rights | Tested | Ownership confirmation is required before a photo is used in production |
| 69 Fake testimonials | Tested | Review and before/after styles need real supplied proof, and first-person claims without proof are flagged |
| 70 Data retention | Implemented | Self-serve export (.tar.gz) and deletion, with retention text in Settings and `docs/PRIVACY.md`. Not legal advice: have a lawyer review before launch |

## Still open

Everything that can be fixed in code is done. What remains needs something outside the code:

1. **Legal review** of `docs/PRIVACY.md` (#70) — a lawyer, not code.
2. **Run the live contract tests** with real keys (#27, #51): `FOUNDRY_LIVE_TESTS=1 npx vitest run tests/contracts.live.test.ts`.
3. **Clerk account linking** stays on in the Clerk dashboard (#8).
4. **Hard per-user CPU/memory limits** (#60) need the deployment (containers or cgroups).
5. **"Delete my data" with a real Clerk sign-in** — tested with signed test tokens only.
6. **Bills**: OpenAI can be imported (admin key, not yet tried against the real API); other providers are typed in.
