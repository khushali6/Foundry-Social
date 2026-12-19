# Production readiness: what was fixed, what is proven, what is not

This report follows the production-readiness audit: its P0 blockers, its golden scenarios ST-001 to ST-020, and its release gates.

Every claim below points to a test that runs offline with fake providers. **Nothing here has been run against the live Higgsfield, ElevenLabs, Veo, OpenAI or Zernio APIs.** The fakes mimic the documented behaviour, but real services can differ.

Run the tests yourself:

```bash
cd apps/runtime && npx vitest run
```

Last run: 27 test files passed and 1 skipped; 255 tests passed and 2 skipped. The skipped ones need tools this machine doesn't have.

---

## 1. The five P0 blockers

### A. Duplicate paid generations: fixed

| What could go wrong | What happens now | Test |
|---|---|---|
| The app crashes after a provider accepted a paid job, and the retry pays again | The provider's job id is saved the moment it's accepted. The next run **resumes that job** (Higgsfield CLI job id, Veo operation) instead of submitting a new one. | `production-safety` › ST-011 |
| A crash during a call to a provider that gives no job id (OpenAI, Imagen, ElevenLabs) | The project pauses (`paused_confirm`) and asks: *"Make this part again? It may already have been charged."* Approve → re-made. Reject → skipped. | `production-safety` › ST-011b |
| A shutdown cancels a paid Higgsfield job half-way through | The clip is waited on with `higgsfield generate wait`; stopping Ovelle stops only the wait, and the next run waits on the same job id. | `higgsfieldCli` › resumed job |
| A Higgsfield clip goes over the credit cap or the balance | Credits are held per clip in the same atomic step as the dollar caps. Over the cap → pause and ask; balance too low → that part stops, nothing held or charged. | `production-safety` › subscription credits |
| Two workers run the same job | Queue leases are fenced. A worker that lost its lease can't write a result, mark the job failed or requeue it. Studio jobs also check that they still own the project. | `production-safety` › job queue fencing, `studio` › concurrency |
| A finished slot is paid for again on retry | Finished slots are skipped. Every paid request carries an idempotency key (`project:slot:attempt`). | `studio` › concurrency, watchdog test |

### B. Approval bypass: fixed

- The approval is bound to the **script, the concept and, for each slot, the provider and its estimated cost**. The approval card's dedupe key includes a hash of the plan, so a changed plan always produces a new card.
- If a provider changed after approval (a new key or a new default), nothing is generated and a new card names the change. Test: `production-safety` › provider changed after approval.
- An edit made while an approval is pending supersedes the old card, and replaying the old approval does nothing. Test: `production-safety` › ST-008.

### C. Budget overspend: fixed

- Spend is **reserved before** each paid call. The reservation is made in the same SQLite transaction that checks the project and monthly caps, so two projects can't both slip under the cap. Test: `production-safety` › ST-009.
- Every ledger row is settled as one of:
  - **charged**: the file was stored;
  - **released**: the provider clearly refused (bad key, quota, rejected prompt, filtered);
  - **unknown**: a timeout or lost connection after sending.

  `unknown` still counts toward the caps. Test: `production-safety` › refusal vs lost connection.

### D. Publishing duplicates: fixed

- Every post is sent with the idempotency key `ovelle-<publish id>`.
- A timeout or lost connection after sending marks the post **`unknown`** ("Checking if it went out"), not failed. The retry reuses the same key. If Zernio answers "duplicate" with the original post id, Ovelle records it as scheduled and never posts again. Test: `intel` › P0-D block.
- A disconnected account is never posted to. Test: `intel` › ST-015 block.
- If the outcome still can't be confirmed after 4 tries, the post stays `unknown` and the owner is asked to check the account before posting again.

### E. Cross-tenant leakage: fixed for brands

- Ovelle is a **single-owner local app**. Its "tenants" are brands.
- Every studio, asset and media lookup is scoped by brand id. Test: `production-safety` › isolation. It swaps brand B into each of these calls on brand A's project:
  - get, decide, cancel, retry, list, edit, toDraft, assetFile, media.asset.
- **Not built:** multiple user accounts, roles or org-level isolation. These would need an authentication layer this app doesn't have.

---

## 2. Other fixes in this round

**Workflow state:**
- A strict project status transition table. Impossible moves are refused, for example cancelled → producing.
- A project and its first job are created in one transaction.
- A double-clicked Start makes one project.

**Recovery:**
- A watchdog marks a project whose job died as **failed**, with a Retry path, within 2 minutes.
- **Retry** on a project that failed during production carries on under the same approval and doesn't pay again for finished parts.
- **Retry failed parts** on a finished project re-makes only the failed or skipped parts, optionally with another provider, after a new approval that shows the cost. Declining keeps the project as it was. Test: `production-safety` › ST-020.

**Media:**
- A provider "success" that returns an empty file, an error page or the wrong kind of file is a failure. Audio and video must have a readable length.
- Downloads only come from public https addresses. Private, loopback, link-local and metadata addresses are refused, along with URLs that contain credentials.

**Voice-over:**
- A voice-over is **never cut off**. It is sped up by at most 12 %, and if it still doesn't fit, the video runs longer and the report says so. Test: `studio-ai` › long voice-over.
- QA checks that a final video is 80–120 % of the requested length. The only exception is a video lengthened on purpose for the voice-over.

**Keys:**
- Before Start, each chosen provider's key is checked with a **free** request, never a generation. Only a clear "invalid key" answer blocks Start; outages don't. Test: `studio` › key checks.

**Learning:**
- Learnings now need at least **5 posts** per group, and are worded as correlations, not causes.

**Plain language:**
- Project, campaign and publishing statuses are shown in plain words, for example "Paused: needs your OK" and "Checking if it went out".
- Spend is labelled as an **estimate**.

---

## 3. Golden scenarios

| ID | Scenario | Status | Where |
|---|---|---|---|
| ST-001 | Basic 20 s Reel | **Partly**. Clip planning, assembly with voice-over and captions, and QA are each tested. There is no single end-to-end run with real clips and a real voice. | `studio-ai` assembly tests |
| ST-002 | Image-only project | Covered. Exact 1080×1350 size checked by QA. | `production-safety`, `studio` |
| ST-003 | Three-slide carousel | Covered | `production-safety` › ST-003 |
| ST-004 | No research data | Covered. Honest evidence gaps, never "full coverage". | `intel` › insufficient evidence |
| ST-005 | Malicious research text | Covered | `studio` › withholds instruction-like evidence |
| ST-006 | Invalid LLM response | Covered | `json-repair`, `studio` › fails visibly |
| ST-007 | Unsupported statistic | Covered | `studio-ai` › claims, edit blocks production |
| ST-008 | User changes script | Covered | `production-safety` › ST-008 |
| ST-009 | Budget exceeded | Covered | `studio-ai` › budget cap, `production-safety` › ST-009 |
| ST-010 | Worker crashes | Covered (simulated crash and restart) | `production-safety` › ST-011, watchdog |
| ST-011 | Duplicate generation job | Covered | `production-safety` › ST-011 / 011b |
| ST-012 | One clip fails | **Partly**. Other assets are kept and only the failed part is re-made (tested with an image). There is no multi-clip test. | `production-safety` › ST-020, `studio-ai` › vision regen |
| ST-013 | Vision model unavailable | Covered ("not checked", never "passed") | `studio-ai` |
| ST-014 | FFmpeg fails | **Not tested.** The code marks the assembled video as failed with FFmpeg's message, and Retry failed parts can re-run it. | — |
| ST-015 | Account disconnected | Covered | `intel` › ST-015 block |
| ST-016 | Duplicate publish request | Covered | `intel` › P0-D block |
| ST-017 | Delayed metrics | **Not tested** beyond scheduling the collection | `studio-ai` › result collection |
| ST-018 | Cross-tenant asset request | Covered (brand isolation) | `production-safety` › isolation |
| ST-019 | User cancels project | Covered | `production-safety` › ST-019 |
| ST-020 | Retry completed project | Covered | `production-safety` › ST-020 |

---

## 4. Release gates: honest status

| Gate | Status |
|---|---|
| Unit tests for critical logic | Met for money, approvals, state, publishing and media validation |
| Integration tests at provider and queue boundaries | Fake providers only. **No live API test.** |
| No invalid state transitions | Met (transition table plus test) |
| No duplicate external side effects under faults | Met for simulated crashes, timeouts and lost leases. No real chaos testing (killed process, DB restart, full disk). |
| No unreserved spending beyond limits | Met for estimates. **Providers don't report actual charges**, so caps work on estimates. |
| Every paid generation tied to an approval | Met (plan fingerprint) |
| Every post tied to a publish approval | Met (already in place, re-checked at send time) |
| No cross-tenant access | Met for brands. No multi-user auth exists. |
| Every deliverable validated | Met for file type, size, length and placement size. Caption rendering isn't checked visually. |
| Restarts don't lose completed work | Met (simulated) |
| Every project traceable end to end | **Partly.** Ledger rows carry project, slot, attempt, provider, request id and status, and model calls are recorded. There is no single per-project trace view with all the audit's fields. |
| Every failure has a recovery path | Met for the studio flow (Retry, Retry failed parts, paused_confirm, budget pause). |

---

## 5. Not done (deliberately listed)

**Live testing and load:**
- No live provider runs (Higgsfield, ElevenLabs, Veo, Imagen, OpenAI, Zernio). This includes the free key checks.
- No load tests.
- No real chaos tests (killed processes, database restarts, a full disk).
- No browser end-to-end tests (Playwright) for the new screens: Retry failed parts, paused_confirm, publishing "checking".

**Costs:**
- No actual-cost reconciliation, because providers don't report the charge back.

**Security limits:**
- The download guard checks the address as written. It doesn't resolve DNS first, so a public name pointing at a private IP isn't caught.
- No multi-user accounts or roles.

**Observability:**
- Alerts exist only for stuck projects (the watchdog).
- There are no alerts for repeated provider failures, ledger discrepancies, unknown publishing outcomes, storage or LLM usage.
- There is no storage cleanup policy.

**Quality:**
- The vision QA isn't calibrated.
- There are no cross-shot visual consistency metrics.
