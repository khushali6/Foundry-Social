import { z } from 'zod';

/**
 * Video themes: the kind of short video the owner wants. Product videos in a UGC style have their own flow (see ugc.ts);
 * these are the other formats. Choosing one fixes the structure, the tone and the rules Mira writes to, and Ovelle writes
 * every spoken line, on-screen line and the closing punchline in full: nothing is left as a template for the owner to fill in.
 *
 * Structures are our own wording of common short-video formats. Honesty rules are part of each theme, not an add-on:
 * a theme never licenses invented data, results, customers or predictions.
 */

export const THEME_IDS = ['whats_the_difference', 'explainer', 'candlestick', 'read_along', 'promo', 'myth_bust', 'quick_tips'] as const;
export type ThemeId = (typeof THEME_IDS)[number];

export interface VideoTheme {
  id: ThemeId;
  label: string;
  /** One line for the picker. */
  blurb: string;
  bestFor: string;
  /** Beat-by-beat structure Mira follows. */
  beats: string[];
  /** The studio archetype the concepts are filed under (history and variety across projects). */
  archetype: 'comparison' | 'tutorial' | 'storytelling' | 'product_demo' | 'myth_bust';
  defaultSec: number;
  /** silent = no voice-over: the words are on screen and read at reading speed. */
  sound: 'voice' | 'silent';
  /** What the owner types in the brief box. */
  placeholder: string;
  /** Rules for writing the script (added to Mira's scripting prompt). */
  craft: string[];
  /** Look of the footage, added to every shot prompt. */
  look: string;
  /** Honesty and safety rules that apply to this theme. */
  care: string[];
  /** A line the caption must carry (e.g. an educational disclaimer), or null. */
  disclaimer: string | null;
}

export const VIDEO_THEMES: readonly VideoTheme[] = [
  {
    id: 'whats_the_difference', label: 'What’s the difference?', blurb: 'Two things people mix up, side by side, with the one difference that matters.',
    bestFor: 'Products, terms, tools or habits that get confused. Works well on a loop.',
    beats: ['Hook: both things in one frame and the question “What’s the difference between X and Y?”', 'X: its one defining trait, shown', 'Y: its one defining trait, shown the same way', 'The difference in one plain sentence', 'Punchline and one action (save it, or try the right one)'],
    archetype: 'comparison', defaultSec: 20, sound: 'voice',
    placeholder: 'e.g. Cold brew vs iced coffee',
    craft: [
      'Name exactly two things, X and Y, taken from the brief. Do not add a third.',
      'Give X and Y the same screen time, the same framing and the same background, so the viewer compares the things and not the pictures.',
      'Each gets ONE trait, the one that actually separates them. No lists of five differences.',
      'The punchline is the difference in one sentence a person could repeat to a friend.',
    ],
    look: 'Two clearly different subjects shown one after the other with identical framing, lighting and background; clean uncluttered frame.',
    care: ['Do not claim one is better unless the evidence says so. Describe the difference, do not rank the brand’s own product without evidence.'],
    disclaimer: null,
  },
  {
    id: 'explainer', label: 'Explainer', blurb: 'One idea explained in under a minute, one picture at a time.',
    bestFor: 'Anything people ask “how does that work?” about.',
    beats: ['Hook: the surprising question or the payoff, as a picture that works on mute', 'The idea in one everyday comparison', 'Step or part 1, shown', 'Step or part 2, shown', 'The point in one line, and the last frame echoes the first'],
    archetype: 'tutorial', defaultSec: 30, sound: 'voice',
    placeholder: 'e.g. How a heat pump moves heat instead of making it',
    craft: [
      'One concept only. If the topic is bigger, pick the single part a newcomer needs first.',
      'Use one everyday comparison the viewer already knows, and keep using that same one.',
      'A new picture every 2–3 seconds; every beat shows its point, it does not just describe it.',
      'Frame 1 has to work as a still poster: the subject is clear with no motion and no sound.',
      'The last beat visually echoes the first so the video loops cleanly.',
    ],
    look: 'Simple, clear explanatory shots: one subject per shot, large and centred, plain background, no clutter.',
    care: ['State only facts that are in the evidence. A simplified drawing or model is described as simplified; do not present it as exact or to scale.'],
    disclaimer: null,
  },
  {
    id: 'candlestick', label: 'Candlestick charts', blurb: 'Teach one chart idea in the candlestick look: green and red candles, wicks and bodies.',
    bestFor: 'Trading and markets education: what a candle shows, one named pattern, and its limits.',
    beats: ['Hook: one candle on screen and a question about what it shows', 'Anatomy: the body and the wicks, i.e. open, close, high and low', 'One named pattern, described by its shape', 'The limit: patterns fail often and need context and risk limits', 'Punchline and the line “Educational, not financial advice”'],
    archetype: 'tutorial', defaultSec: 30, sound: 'voice',
    placeholder: 'e.g. What a doji candle means and why it is not a signal',
    craft: [
      'Teach how to READ a chart. Never say what a price will do.',
      'Describe each candle by its shape: where the open and close sit, how long the wicks are. Do not invent prices, dates, percentages or tickers.',
      'Name at most one pattern. Say plainly that it is a description of what already happened, and that it fails often.',
      'Every claim about how often a pattern works, or what it earns, needs a source in the evidence. With none, leave it out.',
      'The punchline is a lesson about reading charts or managing risk, never a promise.',
    ],
    look: 'A clean stylised candlestick chart graphic: separate green and red candles with thin wicks on a dark, uncluttered background; candles drawn as simple shapes, no readable numbers, tickers, logos or price labels.',
    care: [
      'Never write buy or sell calls, trade signals, price targets, “this will go up/down”, “guaranteed”, “easy money”, or income or win-rate claims.',
      'No screenshots of profits, no “my results”, no testimonials about gains. The chart shown is an illustration, and the video says so.',
      'Say that trading carries risk of loss. Do not address the viewer’s finances or tell them what to do with their money.',
    ],
    disclaimer: 'Educational only, not financial advice. Trading carries risk of loss.',
  },
  {
    id: 'read_along', label: 'Read-along story', blurb: 'A silent story told in short lines of text, with a beat of quiet before the punchline.',
    bestFor: 'Short stories, confessions, small funny moments. Needs no voice or lip-sync.',
    beats: ['Hook line, readable within 3 seconds', 'Setup, one line', 'The turn: something goes wrong or surprises', 'A beat of quiet before the punchline', 'Punchline, and a last frame that rhymes with the first'],
    archetype: 'storytelling', defaultSec: 20, sound: 'silent',
    placeholder: 'e.g. A barista who has memorised every regular’s order',
    craft: [
      'No voice-over: leave every voiceover empty. The story is the on-screen text, one short line per beat, at most 10 words.',
      'Give every line time to be read: at least 1 second plus 0.3 seconds per word, and never under 1.5 seconds.',
      'Plan silence: the beat just before the punchline carries no new text, only a held picture.',
      'The first line is the hook and works as the poster frame. The last frame echoes it so the video loops.',
      'The punchline is the last line of text, short and surprising, and it lands because everything before it set it up.',
    ],
    look: 'Calm, readable footage with space for text: plain background areas, nothing busy behind where the words appear, held moments rather than fast cuts.',
    care: ['Present it as a story. Do not present invented events as something that really happened to a real person or customer.'],
    disclaimer: null,
  },
  {
    id: 'promo', label: 'Promo / launch', blurb: 'A short promo for a product, service or launch: problem, product, why it matters, one action.',
    bestFor: 'Launches and announcements when you have no customer footage.',
    beats: ['Hook: the problem or the result, shown', 'The product, named and shown in use', 'The one benefit that matters, shown', 'Proof, only if you supplied real proof', 'Call to action: one action, where to get it'],
    archetype: 'product_demo', defaultSec: 20, sound: 'voice',
    placeholder: 'e.g. Launching our refillable cold brew bottle next Friday',
    craft: [
      'One product, one benefit, one action. Say the product name in the first 5 seconds and again near the end.',
      'The offer, price or date appears only if it is in the brief. Never invent a discount, a deadline or a number.',
      'Show the benefit happening; do not list features.',
      'End with one specific action (where and what to do), not “check it out”.',
    ],
    look: 'Bright, honest product footage in everyday surroundings, the product clearly visible and well lit, simple composition.',
    care: ['No customer quotes, star ratings, sales counts or “as seen on” claims unless they are in the evidence or the brief.'],
    disclaimer: null,
  },
  {
    id: 'myth_bust', label: 'Myth vs truth', blurb: 'Say the myth, show why it is wrong, give the truth in one line.',
    bestFor: 'Misconceptions in your field. Builds trust when the facts are cited.',
    beats: ['Hook: the myth, said the way people say it', 'Why people believe it', 'The truth, shown', 'The reason, in one sentence', 'Punchline: the thing to remember'],
    archetype: 'myth_bust', defaultSec: 20, sound: 'voice',
    placeholder: 'e.g. “You need to wash your hair every day”',
    craft: [
      'Open on the myth in the exact words people use, then turn on a clear “but”.',
      'The truth is one plain sentence, supported by a fact from the evidence.',
      'Be kind to the people who believed it: explain why it is a reasonable thing to think.',
      'The punchline is the sentence the viewer will repeat.',
    ],
    look: 'Two clear moments: the myth shown as people picture it, then the truth shown plainly; clean frame, one subject.',
    care: ['Only call something a myth if the evidence says so. Health, money and safety claims need a source in the evidence or are left out.'],
    disclaimer: null,
  },
  {
    id: 'quick_tips', label: 'Quick tips', blurb: 'Three short, concrete tips with one picture each and a keeper line at the end.',
    bestFor: 'Practical how-to content people save and come back to.',
    beats: ['Hook: the promise, “3 things…”, with the result shown', 'Tip 1, shown', 'Tip 2, shown', 'Tip 3, shown', 'Punchline and one reason to save it'],
    archetype: 'tutorial', defaultSec: 20, sound: 'voice',
    placeholder: 'e.g. Three ways to make home coffee taste better',
    craft: [
      'Exactly the number of tips the hook promises, each one a single action a person can do today.',
      'Each tip is one sentence plus one picture of someone doing it. Put the strongest tip first or last, never in the middle.',
      'Each tip is specific (a quantity, a place, a moment), not general advice.',
      'The last line gives a reason to save the video, in the viewer’s terms.',
    ],
    look: 'Ordinary hands doing one clear action per shot in a real setting, close and well lit, nothing else in frame.',
    care: ['Tips about health, money, safety or law need a source in the evidence; otherwise keep to everyday, low-risk advice.'],
    disclaimer: null,
  },
];

export const videoTheme = (id: string | null | undefined): VideoTheme | undefined => VIDEO_THEMES.find((t) => t.id === id);

/** Words that mean a line was left as a placeholder instead of being written. */
export const PLACEHOLDER_RX = /\[(?:insert|your|add|name|product|brand|hook|punchline|x|y|tbd)[^\]]{0,40}\]|\{\{[^}]*\}\}|\b(?:tbd|lorem ipsum|insert (?:name|product|text|line|hook|punchline)|your (?:product|brand|name) here|add (?:your|a) (?:line|joke|punchline) here)\b/i;
