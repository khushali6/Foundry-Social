import { z } from 'zod';

/**
 * Product videos in the style of user-generated content (UGC): the owner adds photos of their own product, picks a video style
 * and who appears on screen, and the normal studio pipeline (research → ideas → script → critique → approval → production) makes it.
 *
 * The product photos are sent to the video/image model as reference images so the generated footage shows the owner's actual
 * product. That is the approach the commercial tools use (product photo in, styled template out); see docs/UGC.md.
 */

export const UGC_STYLE_IDS = ['showcase', 'demo', 'unboxing', 'problem_solution', 'reasons', 'review', 'before_after'] as const;
export type UgcStyleId = (typeof UGC_STYLE_IDS)[number];

export const UGC_PRESENTERS = ['hands', 'product', 'creator'] as const;
export type UgcPresenter = (typeof UGC_PRESENTERS)[number];

export interface UgcStyle {
  id: UgcStyleId;
  label: string;
  /** One line for the style picker. */
  blurb: string;
  /** When this style works best, shown under the card. */
  bestFor: string;
  /** Beat-by-beat structure Mira follows when writing the script. */
  beats: string[];
  /** The studio archetype the concepts are filed under (used for history and variety across projects). */
  archetype: 'product_demo' | 'tutorial' | 'storytelling' | 'ugc_testimonial' | 'transformation';
  defaultSec: number;
  presenter: UgcPresenter;
  /**
   * The style rests on something only the owner can supply truthfully (a real customer's words, a real result).
   * Without it the studio would have to invent a testimonial, so the style cannot start.
   */
  needsProof: boolean;
}

export const UGC_STYLES: readonly UgcStyle[] = [
  {
    id: 'showcase', label: 'Product showcase', blurb: 'Close-up hero shots of the product in a real setting. No people.', bestFor: 'Launches, new colours, anything that sells on looks.',
    beats: ['Hook: the most striking close-up of the product, with a one-line on-screen promise', 'Detail shots: texture, finish, size in context', 'The product in its natural setting', 'Product name and one clear call to action'],
    archetype: 'product_demo', defaultSec: 15, presenter: 'product', needsProof: false,
  },
  {
    id: 'demo', label: 'How it works', blurb: 'Hands use the product step by step, with a voice-over that explains.', bestFor: 'Products people need to see in use before they buy.',
    beats: ['Hook: show the end result or the problem in the first 2 seconds', 'Step 1 shown with hands', 'Step 2 shown with hands', 'The result, close up', 'Call to action'],
    archetype: 'tutorial', defaultSec: 20, presenter: 'hands', needsProof: false,
  },
  {
    id: 'unboxing', label: 'Unboxing', blurb: 'Hands open the package and reveal the product, detail by detail.', bestFor: 'Gifts, premium packaging, subscription boxes.',
    beats: ['Hook: the closed box and a line that builds curiosity', 'Opening the package', 'The reveal: product lifted out', 'Two or three details up close', 'First use or how it fits in, then the call to action'],
    archetype: 'product_demo', defaultSec: 20, presenter: 'hands', needsProof: false,
  },
  {
    id: 'problem_solution', label: 'Problem → solution', blurb: 'An everyday frustration, then the product that fixes it.', bestFor: 'Products that solve a clear, relatable annoyance.',
    beats: ['Hook: the frustrating moment, shown not told', 'Why the usual fix falls short', 'The product enters', 'It solves the problem, shown in use', 'Call to action'],
    archetype: 'storytelling', defaultSec: 20, presenter: 'hands', needsProof: false,
  },
  {
    id: 'reasons', label: '3 reasons', blurb: 'A quick list: three concrete reasons to try it, one shot each.', bestFor: 'Products with several distinct benefits.',
    beats: ['Hook: “3 reasons …” with the product in frame', 'Reason 1, shown', 'Reason 2, shown', 'Reason 3, shown', 'Call to action'],
    archetype: 'tutorial', defaultSec: 20, presenter: 'hands', needsProof: false,
  },
  {
    id: 'review', label: 'Customer review', blurb: 'Real words from a real customer, quoted over product footage.', bestFor: 'When you have a genuine review you may quote.',
    beats: ['Hook: the strongest line of the real review on screen', 'The product in use while the review is read', 'The detail the customer praised, close up', 'Who said it (as you allow) and the call to action'],
    archetype: 'ugc_testimonial', defaultSec: 20, presenter: 'hands', needsProof: true,
  },
  {
    id: 'before_after', label: 'Before / after', blurb: 'A real, typical result you can stand behind, shown side by side.', bestFor: 'Cleaning, organising, home and DIY. Not for health or beauty claims without evidence.',
    beats: ['Hook: the “before” state', 'The product being used', 'The “after” state, same angle', 'What made the difference, and the call to action'],
    archetype: 'transformation', defaultSec: 15, presenter: 'hands', needsProof: true,
  },
];

export const UGC_PRESENTER_INFO: Record<UgcPresenter, { label: string; blurb: string }> = {
  hands: { label: 'Hands only', blurb: 'First-person view of hands holding and using the product. Looks like real UGC and avoids AI faces.' },
  product: { label: 'Product only', blurb: 'No people at all. Cleanest look and the most reliable result.' },
  creator: { label: 'AI creator', blurb: 'A generated person uses the product on camera. They do not speak or lip-sync; the voice-over plays over the footage.' },
};

export const ugcStyle = (id: string): UgcStyle | undefined => UGC_STYLES.find((s) => s.id === id);

export const ugcRequestSchema = z.object({
  style: z.enum(UGC_STYLE_IDS),
  presenter: z.enum(UGC_PRESENTERS),
  /** The owner's own product photos (uploaded to the brand library). The first is the main reference. */
  productAssetIds: z.array(z.string().max(64)).min(1, 'Add at least one photo of the product').max(4),
  productName: z.string().trim().min(1, 'Name the product').max(120),
  keyBenefit: z.string().trim().max(300).nullish(),
  /** A real customer quote or a real, typical result the owner can stand behind. Required by styles marked needsProof. */
  proof: z.string().trim().max(800).nullish(),
  /** The owner has read that a generated person must not be presented as a real customer and that the post must be labelled as AI. */
  acknowledgedAi: z.boolean().optional(),
}).superRefine((u, ctx) => {
  const s = ugcStyle(u.style);
  if (s?.needsProof && !(u.proof && u.proof.trim().length >= 10)) ctx.addIssue({ code: 'custom', path: ['proof'], message: `${s.label} needs real proof: paste a genuine customer quote or a real, typical result (at least a sentence).` });
  if (u.presenter === 'creator' && !u.acknowledgedAi) ctx.addIssue({ code: 'custom', path: ['acknowledgedAi'], message: 'Confirm that the AI creator will be labelled as AI and not presented as a real customer.' });
});
export type UgcRequest = z.infer<typeof ugcRequestSchema>;

/** The brief text the studio works from, written from the owner's choices so the rest of the pipeline needs no special case. */
export function ugcBrief(u: Pick<UgcRequest, 'style' | 'productName' | 'keyBenefit'>, extra?: string | null): string {
  const s = ugcStyle(u.style);
  return [`A ${s?.label.toLowerCase() ?? 'product'} video in a user-generated (UGC) style for ${u.productName}.`, u.keyBenefit ? `Main benefit: ${u.keyBenefit}.` : '', extra?.trim() ?? ''].filter(Boolean).join(' ');
}
