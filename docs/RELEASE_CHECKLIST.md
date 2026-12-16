# Foundry release checklist: status

The source checklist has 10 phases and 26 items. This file gives every item one status and records the evidence. It is updated one phase at a time, and each phase gets its own commit.

Statuses: NOT STARTED · IN PROGRESS · FIXED — awaiting verification · VERIFIED · BLOCKED.

VERIFIED means the code and an automated test that exercises the real behaviour both pass, and the test was re-run for this checklist. Anything that needs a real Clerk account, live provider keys, a deployed server or a lawyer cannot be VERIFIED from this repository, so it is marked BLOCKED with the exact step that remains.

**Current release status: NOT READY.** Phase 1 is done, but the P0 items in Phases 2–4 have not been re-verified yet. Item 1 also needs a real Clerk account test before multiple users are invited.

### Note on agent names
The checklist mentions agents named Nia, Bobo and Pip. The team was deliberately cut to four agents: Mira (Creative Lead), Noah (Research), Ava (Critic & QA) and Leo (Production & Publishing). The removed agents were not brought back. Any checklist test that names them applies to the agent that now does that job.

---

## Phase 1 — Critical security and multi-user isolation (P0)

### 1. User account linking and duplicate accounts — BLOCKED (server-side parts VERIFIED)

**Design.** Each signed-in Clerk user id (`sub`) gets its own folder: `data/users/<id>`. That folder holds its own SQLite database, files, keys and agents. There are no shared workspaces, teams, roles or invitations, by design.

**Root cause of the risk.** Foundry trusts Clerk to decide which login methods belong to the same person. If Google and email sign-ins for the same address are not linked in Clerk, that person gets two Clerk ids, which means two separate, empty spaces. That is a nuisance, not a leak.

**Fixed and verified here:**
- Session ownership is checked on the server for every request. `userId()` in `apps/runtime/src/auth/multiUser.ts` verifies the Clerk JWT signature, expiry and `azp`. It never reads a user id from the browser.
- New tool: `apps/runtime/src/auth/moveSpace.ts`, run as `npm run space:move -- <oldId> <newId>`, with the server stopped. It moves a duplicate space onto the id the person now uses. It refuses if the target already has any brand, project, key or upload, so it can never merge two people's data.

**Automated tests** (`tests/multiUser.test.ts`):
- "requires a valid Clerk session…": wrong signing key, expired token and wrong `azp` → 401.
- "moves a duplicate sign-in to the right account, and never merges two people".

**Blocked: needs the operator's Clerk dashboard and real accounts.**
- In Clerk → User & Authentication, turn on account linking by verified email for Google and GitHub.
- Then run the five manual sign-in tests in the checklist (email, then Google with the same address, then GitHub with the same address, then a different email). Record the Clerk user ids each one resolves to.

**Limitation.** If two people share an email inbox, Clerk will link them. Foundry can't tell them apart.

### 2. Workspace and tenant isolation — VERIFIED (automated); manual check with two real accounts still recommended

**How isolation works.** Isolation is physical, not done by per-query filters. Each user's requests go to a `Foundry` instance opened on that user's own database and folder (`Workspaces.get()`).
- No query anywhere can see another user's rows, because those rows live in a different database file.
- Background jobs, the agent memory, research, brand data, campaigns and analytics all run inside that instance.
- The checklist asks for a central `requireWorkspaceAccess()`. In this design, the router plays that role: every `/api/*` request goes through the one authentication middleware in `createMultiUserApp`, and then into the caller's own space.

**Changed this phase (`apps/runtime/src/auth/multiUser.ts`):**
- A user id that isn't a plain Clerk-style id (letters, digits, `_` and `-` only, 3–80 characters) gets a clean 403 before any folder is touched. Before, a bad id caused a 500.
- `/api/local-ai/connect` is refused on a shared server unless the operator sets `FOUNDRY_SHARED_LOCAL_AI=1`. Root cause: before this, any user could attach the server's own Ollama, which runs on the operator's machine and uses the operator's resources. Model downloads (`/pull`) were already blocked.
- Re-checked: per-user config clears the operator's `BRAVE_API_KEY`/`TAVILY_API_KEY`, private-network access, the mock provider and SMTP, and passes an empty environment. Users never use the operator's keys.

**Automated tests** (`tests/multiUser.test.ts`), all passing:
- "never lets one user reach another user's records, files or keys". User A creates a brand, saves a fake key, adds a provider with a fake key, uploads a photo and has a project. User B then tries A's ids on GET, PATCH, DELETE, the file download, the runlog, cancel, export and provider routes. Every request also carries spoofed `x-user-id`, `x-clerk-user-id` and `x-forwarded-user` headers plus `userId` in the query and body. Checks:
  - Every read or change is refused (status ≥ 400).
  - No response contains A's brand name or keys.
  - A's data is unchanged afterwards.
  - B's whole-space export does not contain A's data.
- "refuses user ids that could escape the data folder": `../etc`, `a/b`, `..`, and a 90-character id → 403.
- "turns off the server-side local AI on a shared server".
- Earlier tests still pass: separate workspaces, cross-site write refused, private provider addresses blocked.

**Evidence.** `npx vitest run`: 33 files passed, 2 skipped. 316 tests passed, 6 skipped (the 6 are opt-in live provider tests).

**Limitation.** These tests use locally signed Clerk-shaped tokens, not real Clerk sessions. A two-account manual check on the deployed server is Scenario M in the release gate.

### 3. Permissions and authentication — FIXED — awaiting verification (two parts are limitations by design)

What's in place:
- Every `/api/*` route needs a verified session (401 otherwise). Page routes redirect to `/login`.
- Cross-site writes are refused (403 when `Origin` isn't the public URL).
- Per-user rate limits apply.
- Deleting data needs the typed confirmation `DELETE MY DATA`.
- Saved keys are never sent back to the browser. The isolation test checks the env list, the provider list and the brand responses for the raw values.
- Checked this phase: no route changes server-wide state. Nothing writes `process.env`, the server's `.env` file or the working directory.

Limitations:
- **Roles and admin actions.** There are no roles by design: one person, one space. The kill switch, budgets and backups only affect the caller's own space. There is no admin screen in the hosted app. Operator actions (moving a space, disk alerts) happen on the server shell, not over HTTP.
- **Logout.** Clerk revokes the session on logout. Foundry checks the signed token without calling Clerk on every request, so a token copied before logout keeps working until it expires. Clerk session tokens last about 60 seconds. Making the server check revocation would mean calling Clerk on each request. That was not done.

Still to do: sign out on the deployed server, then confirm the next API call is 401 after the token expires.

---

## Phases 2–10 — not yet re-audited for this checklist

Earlier commits added work for most of these items, listed in `docs/READINESS_70.md`. Each item stays IN PROGRESS until its phase is re-checked against this checklist's tests and recorded here, as Phase 1 was above.

| # | Item | Status | Known external block |
|---|---|---|---|
| 4 | Unsupported claims and hallucinations | IN PROGRESS | — |
| 5 | Sentence-level contradiction detection | IN PROGRESS | — |
| 6 | Research freshness and source quality | IN PROGRESS | — |
| 7 | Duplicate and copyright similarity | IN PROGRESS | Similarity checks can't guarantee copyright compliance |
| 8 | Workspace budgets and spend controls | IN PROGRESS | — |
| 9 | Provider API keys and credentials | IN PROGRESS | — |
| 10 | Live provider contract tests | BLOCKED | Needs real provider keys (`FOUNDRY_LIVE_TESTS=1`) |
| 11 | Agent execution and tool safety | IN PROGRESS | — |
| 12 | Workflow state and resumability | IN PROGRESS | — |
| 13 | Image and video generation | IN PROGRESS | Live render providers need keys |
| 14 | Storage caps and disk management | IN PROGRESS | — |
| 15 | Export and data portability | IN PROGRESS | — |
| 16 | Approval workflow | IN PROGRESS | — |
| 17 | Social publishing and reconnection | IN PROGRESS | Real Zernio account |
| 18 | Database reliability | IN PROGRESS | — |
| 19 | CPU and memory isolation | BLOCKED | Container or cgroup limits on the deployment; `nice` alone is not a limit |
| 20 | Scheduled jobs and idle workspaces | IN PROGRESS | — |
| 21 | Delete my data | IN PROGRESS (see below) | Real Clerk account test |
| 22 | Privacy and legal documentation | BLOCKED | Legal review |
| 23 | Diagnostics and logs | IN PROGRESS | — |
| 24 | Billing and usage UI | IN PROGRESS | — |
| 25 | Script version history | IN PROGRESS | — |
| 26 | Mobile, 3D office, performance | IN PROGRESS | — |

### Item 21: deletion change made during Phase 1
The checklist says background jobs must not be able to recreate deleted data, so this was fixed alongside isolation.

**Root cause.** `Foundry.stop()` does not wait for a render that is already running. An FFmpeg process could write its output file after the folder was deleted. A request or the background sweeper could also reopen the space while the deletion was still in progress.

**Fix** (`Workspaces.remove()` / `get()` / `sweep()`):
1. The space is locked while it is deleted: `get()` refuses it, the sweeper skips it, and requests get 409 with a plain message.
2. The folder is moved aside in one step, then removed.
3. The folder is removed again after a short grace period, so late writes are cleared.

**Test.** "keeps a space locked while it is being deleted, so nothing reopens it" simulates a late render write and checks that it is cleared and that no trash folder is left.

The rest of item 21 is re-checked in Phase 7: revoking connected social accounts at the provider, the record of deletion, and a real Clerk account.
