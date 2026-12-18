# Product videos (UGC style)

Create → **Product video** turns photos of your own product into a short, vertical, user-generated-style video. It runs through the same studio pipeline as every other project: research → ideas → script → critique → your approval → production → QA → report. Nothing paid is generated before you approve.

## How existing products do it (what we learned)

These descriptions come from each vendor's own documentation and marketing, and were not tested independently.

| Product | Input | What the user chooses | How the product stays faithful |
|---|---|---|---|
| [HeyGen UGC ads](https://help.heygen.com/en/articles/12814856-create-ugc-ad-video-with-ai-and-avatar-iv) | Product photo | An avatar who holds and presents the product | Product image composited into the avatar's hands |
| [Creatify product-to-video](https://docs.creatify.ai/api-reference/product_to_video/post-apiproduct_to_videos-gen_video) | Product URL or images | A visual-style template (per-template aspect ratios), avatar, "talking" or "display" motion | Product images placed in a template ([template overview](https://creatify.ai/blog/product-to-video-templates-pre-built-ad-formats-for-instant-campaigns)) |
| [Artlist UGC preset](https://artlist.io/ai/presets/ugc-product-ad) | Up to 3 product angles | A preset | Multiple angles as references for a multi-shot video |
| [Photoroom UGC ad maker](https://www.photoroom.com/tools/video-generator/ad-maker/ugc) | Real product photos | A format | Uses the real product photo rather than a redrawn one |

Common practice from model guides ([Krea](https://www.krea.ai/blog/the-5-best-ai-video-models-for-ugc-shorts-in-2026), [getimg](https://getimg.ai/blog/best-image-to-video-model-for-product-ads-test), [Kapwing](https://www.kapwing.com/resources/how-to-turn-a-product-photo-into-an-ai-product-ad-with-seedance-2-5/), [Segwise](https://segwise.ai/blog/ai-ugc-product-consistency), [Arcads](https://intercom.help/arcads/en/articles/13281882-how-to-show-a-product-in-a-video)):

- Give the video model the real product photo as a reference image.
- Use several angles.
- Prefer hands-only shots, because hands with a product look natural and avoid uncanny AI faces.
- Check every result against the real product.

## What Ovelle does

**1. Your product.**
- You give the product name and, optionally, its main benefit.
- You add 1–4 photos, uploaded or picked from your library.
- You tick a box confirming the photos are of your own product and may be sent to your provider. The photos go into the brand library, so they are deduplicated and reusable.

**2. Video style.** Each style has a fixed beat structure that Mira follows. Ideas vary by angle, setting and hook, not by format.

| Style | Default length | Notes |
|---|---|---|
| Product showcase | 15 s | — |
| How it works | 20 s | — |
| Unboxing | 20 s | — |
| Problem → solution | 20 s | — |
| 3 reasons | 20 s | — |
| Customer review | 20 s | Needs real proof |
| Before / after | 15 s | Needs real proof |

**3. Who is on screen.**
- **Hands only** (recommended).
- **Product only.**
- **AI creator**: a generated person uses the product. They do not speak or lip-sync. To choose this, you must confirm the post will be labelled as AI and that the person will not be presented as a customer.

**4. Real proof** (review and before/after only). You paste a genuine customer quote or a real, typical result. It becomes evidence. The script may quote it, attributed to the customer, and may not invent anything beyond it.

## How the product stays faithful

- The product photos are the **first reference images** sent to the video or image provider. Your other reference images follow, up to the provider's limit of 4. Veo, Seedance and OpenAI images accept references.
- Preflight warns when the chosen provider does not accept references, because the product may then not look like yours.
- Every media prompt asks for the product exactly as in the reference photos: same shape, colours, packaging and label. Only *added* text is forbidden, since the label on the product is expected.
- Ava's vision check gets two frames of each clip plus the product photos. A different or redesigned product counts as a major issue, so that slot alone is re-generated (within the re-generation limit).
- When the project has no video provider, the video is made **from your product photos** for free: slow zooms, your voice-over and captions. Photos are letterboxed over a blurred copy of themselves rather than cropped, so the product is never cut off. Preflight states this plainly and offers the keys for AI footage.
- Captions use a UGC style: 4-word chunks, larger type, placed higher so the platform's own buttons do not cover them.

## Honesty rules (enforced, not just prompted)

UGC persuades because it looks like a real customer. A generated "customer" describing results they never had is a fake testimonial. The US FTC's 2024 rule on consumer reviews and testimonials bans these, and EU and UK consumer law treat them as unfair practices. So:

- **Scripts.** First-person experience ("I've been using…", "my skin…", "changed my life") is flagged as a major issue unless it is quoted from your proof. A major issue sends the script back for revision and is shown on the approval card.
- **Opening.** The product must be shown in the opening beats, and the first beat needs on-screen text for people watching without sound. Both are checked.
- **AI creator.** Adds a policy finding: label the post as AI and never present the person as a customer. All generated media also carries the existing platform AI-label finding.
- **Customer review.** Reminds you to have the customer's permission to quote them.
- **Before / after.** Reminds you the result must be real and typical.

## Limits

- **No talking avatar or lip-sync.** Speech is a voice-over over product footage. Lip-synced presenters (as in HeyGen and Creatify) would need an avatar provider; none is integrated.
- **Product fidelity depends on the provider.** Reference images and the vision check reduce drift but cannot guarantee a pixel-exact label. Review the clips before you post.
- **Real generation is untested here.** The automated tests use fake providers. Paid generation needs your own keys and has not been run in this environment.

## Craft skills

UGC projects also use the shared video craft skills: script craft, the attention checklist and the look bible (a phone camera, the same hands or person in every shot, and the product spelled exactly). See [SKILLS.md](SKILLS.md).

## Code map

| File | What it holds |
|---|---|
| `packages/shared/src/ugc.ts` | Style catalog, presenters, request schema (proof and AI acknowledgement rules), brief text |
| `apps/runtime/src/intel/ugc.ts` | Prompt rules for ideas, script and critique; media prompt suffix; deterministic honesty checks; policy findings |
| `apps/runtime/src/intel/studio.ts` | Product photo validation, references (product first), no-video-key photo video, vision comparison, UGC captions, preflight checks |
| `apps/runtime/src/intel/studio-craft.ts` | One-format ideation, shortlist fill, rules hooked into the script and critique |
| `apps/runtime/src/media/vision.ts` | Product reference comparison |
| `apps/runtime/src/media/assembly.ts` | `captionStyle: 'ugc'`, `resizeTo(..., 'contain')` |
| `apps/web/src/studio/UgcFields.tsx` | The product-video form |
| `apps/web/src/studio/BriefForm.tsx` | The post / product video switch |
| `apps/runtime/tests/ugc.test.ts` | Schema, ownership, end-to-end without and with a video provider, honesty checks, captions |
