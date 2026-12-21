# Ovelle release checklist: status

The source checklist has 10 phases and 26 items. This file gives every item one status and records the evidence. It is updated one phase at a time, and each phase gets its own commit.

Statuses: NOT STARTED · IN PROGRESS · FIXED — awaiting verification · VERIFIED · BLOCKED.

VERIFIED means the code and an automated test that exercises the real behaviour both pass, and the test was re-run for this checklist. Anything that needs a real Clerk account, live provider keys, a deployed server or a lawyer cannot be VERIFIED from this repository, so it is marked BLOCKED with the exact step that remains.

**Current release status: NOT READY.** Phase 1 is done, and the manual scenarios A–N were run end to end in a browser (see "End-to-end run" below). The P0 items in Phases 2–4 have not been formally re-verified yet. Item 1 also needs a real Clerk account test before multiple users are invited.

### Note on agent names
The checklist mentions agents named Nia, Bobo and Pip. The team was deliberately cut to four agents: Mira (Creative Lead), Noah (Research), Ava (Critic & QA) and Leo (Production & Publishing). The removed agents were not brought back. Any checklist test that names them applies to the agent that now does that job.

---

## Phase 1 — Critical security and multi-user isolation (P0)

### 1. User account linking and duplicate accounts — BLOCKED (server-side parts VERIFIED)

**Design.** Each signed-in Clerk user id (`sub`) gets its own folder: `data/users/<id>`. That folder holds its own SQLite database, files, keys and agents. There are no shared workspaces, teams, roles or invitations, by design.

**Root cause of the risk.** Ovelle trusts Clerk to decide which login methods belong to the same person. If Google and email sign-ins for the same address are not linked in Clerk, that person gets two Clerk ids, which means two separate, empty spaces. That is a nuisance, not a leak.

**Fixed and verified here:**
- Session ownership is checked on the server for every request. `userId()` in `apps/runtime/src/auth/multiUser.ts` verifies the Clerk JWT signature, expiry and `azp`. It never reads a user id from the browser.
- New tool: `apps/runtime/src/auth/moveSpace.ts`, run as `npm run space:move -- <oldId> <newId>`, with the server stopped. It moves a duplicate space onto the id the person now uses. It refuses if the target already has any brand, project, key or upload, so it can never merge two people's data.

**Automated tests** (`tests/multiUser.test.ts`):
- "requires a valid Clerk session…": wrong signing key, expired token and wrong `azp` → 401.
- "moves a duplicate sign-in to the right account, and never merges two people".

**Blocked: needs the operator's Clerk dashboard and real accounts.**
- In Clerk → User & Authentication, turn on account linking by verified email for Google and GitHub.
- Then run the five manual sign-in tests in the checklist (email, then Google with the same address, then GitHub with the same address, then a different email). Record the Clerk user ids each one resolves to.

**Limitation.** If two people share an email inbox, Clerk will link them. Ovelle can't tell them apart.

### 2. Workspace and tenant isolation — VERIFIED (automated); manual check with two real accounts still recommended

**How isolation works.** Isolation is physical, not done by per-query filters. Each user's requests go to a `Ovelle` instance opened on that user's own database and folder (`Workspaces.get()`).
- No query anywhere can see another user's rows, because those rows live in a different database file.
- Background jobs, the agent memory, research, brand data, campaigns and analytics all run inside that instance.
- The checklist asks for a central `requireWorkspaceAccess()`. In this design, the router plays that role: every `/api/*` request goes through the one authentication middleware in `createMultiUserApp`, and then into the caller's own space.

**Changed this phase (`apps/runtime/src/auth/multiUser.ts`):**
- A user id that isn't a plain Clerk-style id (letters, digits, `_` and `-` only, 3–80 characters) gets a clean 403 before any folder is touched. Before, a bad id caused a 500.
- `/api/local-ai/connect` is refused on a shared server unless the operator sets `OVELLE_SHARED_LOCAL_AI=1`. Root cause: before this, any user could attach the server's own Ollama, which runs on the operator's machine and uses the operator's resources. Model downloads (`/pull`) were already blocked.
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
- **Roles and admin actions.** There are no roles by design: one person, one space. The kill switch, budgets and backups only affect the caller's own space. The only operator screen is `/admin` (the waiting list: admit the next group, admit one person, extend, turn off); it is a page shell and `/admin/api` refuses anyone not listed in `OVELLE_ADMIN_USERS`. Other operator actions (moving a space, disk alerts) happen on the server shell, not over HTTP.
- **Logout.** Clerk revokes the session on logout. Ovelle checks the signed token without calling Clerk on every request, so a token copied before logout keeps working until it expires. Clerk session tokens last about 60 seconds. Making the server check revocation would mean calling Clerk on each request. That was not done.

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
| 10 | Live provider contract tests | BLOCKED | Needs real provider keys (`OVELLE_LIVE_TESTS=1`) |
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

**Root cause.** `Ovelle.stop()` does not wait for a render that is already running. An FFmpeg process could write its output file after the folder was deleted. A request or the background sweeper could also reopen the space while the deletion was still in progress.

**Fix** (`Workspaces.remove()` / `get()` / `sweep()`):
1. The space is locked while it is deleted: `get()` refuses it, the sweeper skips it, and requests get 409 with a plain message.
2. The folder is moved aside in one step, then removed.
3. The folder is removed again after a short grace period, so late writes are cleared.

**Test.** "keeps a space locked while it is being deleted, so nothing reopens it" simulates a late render write and checks that it is cleared and that no trash folder is left.

The rest of item 21 is re-checked in Phase 7: revoking connected social accounts at the provider, the record of deletion, and a real Clerk account.

---

## End-to-end run of the manual scenarios (A–O)

The real app and web build were driven in a headless browser (Playwright), at 1440×900.

**How it was run.**
- Single-user: `tests/e2eHarness.ts`. This is the real Ovelle, with a scripted mock text model, a fake image provider that returns real PNGs, and a small local brand website.
- Multi-user: `tests/e2eMultiHarness.ts`. This is the real multi-user server, with session tokens signed by a local key instead of Clerk.

Neither harness is part of the product.

**What this run does not prove.**
- No real AI model, media provider, Zernio account or Clerk sign-in page was used.
- Writing quality was not judged.
- Model wording came from the script.
- Results show that the workflow, the guards and the screens behave correctly with these stand-ins.

| Scenario | Result | Found and fixed during the run |
|---|---|---|
| A. First run | Pass | The Home AI card said "no AI" while a model was connected, and offered Ollama on the hosted server. It now shows the connected model; hosted users get "Your AI" with "Add an AI key". |
| B. Brand X-Ray | Pass | (1) The brand was named "127" (from the host); it is now named from the page title, and a name the owner typed is kept. (2) Menu text was quoted as evidence; nav blocks are now stripped. (3) A quote could appear twice; repeats are removed. (4) Small sites with only a home page read too little; same-site product pages are now read, while cart, login, privacy and legal pages are skipped. (5) The port was lost from the brand address. (6) An invented model citation was correctly downgraded to "suggestion". |
| C. Research | Runs and reports "not enough evidence" plainly | An "Invalid URL" error came from the lost port (fixed with B). Fact extraction is not scripted in the harness, so research depth was not judged. |
| D/G. Create, approve, produce | Pass | (1) Evidence was empty after an X-Ray, so the sentences the X-Ray quoted are now saved as grounded facts (official website, exact quote). (2) Cost showed $0 for a provider without an estimate; such providers are now priced cautiously instead. |
| E. Unsupported claim | Pass | "Clinically proven … 87%" was caught and forced a revision. |
| F. Restore a version | Pass | Restoring v1 blocked its claims again. Versions moved out of the collapsed section. The approve button now says "Send back to fix the claims" when claims block approval. |
| H. Budget cap | Pass | `paused_budget` with a clear message and no charge. Approving raised the cap and finished with exactly one more charge. The progress bar now shows the right step for paused projects. |
| I. Publish | Partly blocked | No Zernio account. The draft was correctly blocked because an image post needs a public https media URL. The calendar did not say why; it now lists the failed checks with a "Fix in the draft" button. Grammar fixed ("An image post"). **Gap:** media Ovelle produces is not at a public URL, so the owner must host it before scheduling. Signed, expiring media links would close this. |
| J. Restart mid-render | Pass | After `kill -9` during a render: `paused_confirm`, "may already have been charged". Approving made the part once more. |
| K. Export | Pass | The .tar.gz has a verified database copy and the PNG, and no key in plain text. The retention text now differs for local and hosted use (and `docs/PRIVACY.md` matches). |
| L. Delete my data | Pass | (1) The typed-confirmation button said "Create"; it now says "Delete everything", in red. (2) Afterwards the browser showed raw JSON; it now signs out, and the brief lock shows a readable page that refreshes itself. The space was empty afterwards. |
| M. Second user | Pass | User B saw none of user A's brands, before or after A deleted their data. An X-Ray of a private address (127.0.0.1) was refused on the shared server. |
| N. Provider outage | Pass after a fix | A clean "503 Service unavailable" from the image provider was counted as "may have been charged", so the retry was held by the double-charge guard. A 503 on the request itself is now treated as not charged; a 503 after the provider accepted the job still counts as "may have been charged" (test added in `production-safety.test.ts`). The project page said "Finished — read the report" when nothing was made; it now says "Nothing was made" and points to "Retry failed parts". After the provider came back: retry → approval → done. |
| O. Large render | Not run | Only a slow render (`SLOW_MS`) was tried during J, and the app stayed responsive. A real large video render and hard CPU/memory limits (item 19) still need a deployed server. |

Small things noticed and left alone:
- A failed X-Ray still leaves a brand named from the host.
- The X-Ray form footnote was reworded so it no longer says "No account" to signed-in users.
