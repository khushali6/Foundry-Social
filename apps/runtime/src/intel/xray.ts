import type { BrandDto, XrayCompetitor, XrayConcept, XrayDay, XrayDto, XrayEvidence, XrayInput, XrayOpportunity, XrayReport, XraySignal } from '@foundry/shared';
import { xrayInputSchema } from '@foundry/shared';
import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import type { ModelGateway } from '../providers/gateway.js';
import type { BrandService } from '../services/brands.js';
import { FoundryError } from '../errors.js';
import { newId, nowIso, safeJson } from '../util/ids.js';
import { UNTRUSTED_RULE, fence, screen } from '../security/untrusted.js';
import type { WebConnector, FetchedPage } from './connectors.js';
import type { EvidenceService } from './evidence.js';
import type { JobCtx, JobQueue } from './jobs.js';
import type { Crew } from './crew.js';
import { parseJson } from './studio-craft.js';
import { STOP, norm, sentences, tokens } from './text.js';

/**
 * Brand X-Ray. Reads a brand's public website (robots.txt respected, nothing logged-in, no social scraping) and turns it into:
 * what the site promises, what a marketer would notice is missing, 5 content opportunities, 10 hooks, 3 campaign concepts, audience
 * angles and a 7-day plan. It always works with NO AI and NO keys (built-in rules, every point backed by a quote or labelled as a
 * suggestion). With any model — a free local Ollama model included — the ideas are written by the model from the same evidence,
 * and anything the model cites that is not really on the site is dropped.
 */
export interface XrayDeps { db: DB; bus: EventBus; jobs: JobQueue; web: WebConnector; brands: BrandService; evidence: EvidenceService; gateway: ModelGateway; crew: Crew; hasModel: () => boolean }

const SOCIAL: [string, RegExp][] = [['instagram', /instagram\.com\//i], ['tiktok', /tiktok\.com\//i], ['youtube', /youtube\.com\/|youtu\.be\//i], ['linkedin', /linkedin\.com\//i], ['facebook', /facebook\.com\//i], ['x', /(twitter|x)\.com\//i], ['pinterest', /pinterest\./i]];
const SKIP_PAGES = /\/(cart|checkout|account|login|log-in|signin|sign-in|register|search|privacy|terms|cookies?|legal|policies|policy|wishlist)(\/|$|\.)|\.(pdf|jpe?g|png|gif|webp|zip|mp4)$/i;
const PAGE_HINTS = /\/(about|our-story|story|faq|faqs|help|shop|products?|collections?|store|menu|services|pricing|reviews|testimonials|blog|journal)(\/|$|\.)/i;
/** Bundled pages for the demo workspace: a fictional roaster on a reserved, never-real domain (.example). Deliberately missing a few basics so the demo shows gaps. */
const DEMO = {
  name: 'Juniper Coffee (demo)', domain: 'juniper-coffee.example', sells: 'Small-batch single-origin coffee beans for home brewers',
  pages: [
    { url: 'https://juniper-coffee.example/', ok: true, title: 'Juniper Coffee — small-batch beans, roasted on Mondays', description: 'Single-origin coffee roasted every Monday and shipped within 48 hours.',
      text: 'Juniper Coffee. Small-batch single-origin coffee, roasted every Monday and shipped within 48 hours. We buy directly from three farms in Ethiopia, Colombia and Guatemala. Every bag lists the farm, the altitude and the roast date. Shop now. Free shipping on orders over $40. Whole bean or ground for your brewer: V60, AeroPress, French press or espresso. Our Ethiopia Guji tastes of blueberry and jasmine. Our Colombia Huila tastes of caramel and red apple. Subscribe and save 10% on every bag. 250g bags from $16.',
      links: ['https://juniper-coffee.example/shop', 'https://juniper-coffee.example/about', 'https://www.instagram.com/juniper.coffee.example'] },
    { url: 'https://juniper-coffee.example/about', ok: true, title: 'Our story — Juniper Coffee', description: '',
      text: 'Our story. Juniper started in 2019 in a garage with a 1kg roaster, because we could not find fresh coffee in our town. We still roast every batch by hand. We visit each farm we buy from and we pay above Fairtrade minimum prices. Our mission is simple: fresh coffee, honest prices, and knowing who grew it.',
      links: [] },
    { url: 'https://juniper-coffee.example/shop', ok: true, title: 'Shop — Juniper Coffee', description: '',
      text: 'Shop. Ethiopia Guji, 250g, $18. Colombia Huila, 250g, $16. Guatemala Huehuetenango, 250g, $17. The Trio sampler, 3 x 100g, $22. Add to cart. Choose whole bean or a grind for your brewer.',
      links: [] },
  ] as Page[],
};
const FORMAT: Record<string, string[]> = { instagram: ['Reel', 'Carousel', 'Reel', 'Story', 'Reel', 'Carousel', 'Post'], tiktok: ['Video', 'Video', 'Photo carousel', 'Video', 'Video', 'Video', 'Live/Q&A'], linkedin: ['Post', 'Carousel (PDF)', 'Post', 'Video', 'Post', 'Poll', 'Article'], youtube: ['Short', 'Short', 'Long video', 'Short', 'Community post', 'Short', 'Short'] };
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const CTA: Record<string, string> = { instagram: 'Save this and follow for more', tiktok: 'Follow for part 2', linkedin: 'Tell us in the comments', youtube: 'Subscribe for more' };

export const normalizeUrl = (raw: string) => {
  const s = raw.trim(); const bad = () => new FoundryError('bad_request', 'Use a website address like yourbrand.com');
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s) && !/^https?:\/\//i.test(s)) throw bad();
  let u: URL; try { u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`); } catch { throw bad(); }
  if (!/^https?:$/.test(u.protocol) || !(u.hostname.includes('.') || u.hostname === 'localhost')) throw bad();
  u.hash = ''; return u.toString();
};
const domainOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
/** The site a brand lives on, keeping a non-standard port (so research can reach the same address later). */
const siteOf = (u: string) => { try { return new URL(/^[a-z]+:\/\//i.test(u) ? u : `http://${u}`).host.replace(/^www\./, '').toLowerCase(); } catch { return u.toLowerCase(); } };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** What the owner sells, as a short noun phrase for templates ("skincare products for young adults" → "skincare products"). */
export function productPhrase(sells: string) { return sells.split(/[.,;:\n]|\bfor\b|\bthat\b|\bwhich\b|\bwith\b/i)[0].trim().replace(/^(we sell|we make|i sell|selling)\s+/i, '').toLowerCase() || sells.toLowerCase(); }
export function audienceOf(sells: string) { return sells.match(/\bfor\s+([^.,;]{3,60})/i)?.[1]?.trim() ?? null; }

interface Page { url: string; title: string; description: string; text: string; links: string[]; ok: boolean; error?: string }
interface Sent { s: string; url: string }

/** Deterministic website checks a marketer would make. Each "found" carries the sentence it was found in. */
export function signalsOf(pages: Page[], platform: string): XraySignal[] {
  const ok = pages.filter((p) => p.ok); const links = ok.flatMap((p) => p.links); const sents: Sent[] = ok.flatMap((p) => sentences(p.text).map((s) => ({ s, url: p.url })));
  const find = (re: RegExp) => sents.find((x) => re.test(x.s) && x.s.length < 400) ?? null;
  const ev = (x: Sent | null): XrayEvidence | null => (x ? { quote: clip(x.s, 240), url: x.url } : null);
  const home = ok[0];
  const socials = SOCIAL.filter(([, re]) => links.some((l) => re.test(l))).map(([k]) => k);
  const out: XraySignal[] = [];
  const add = (key: string, label: string, found: boolean, yes: string, no: string, e: XrayEvidence | null = null) => out.push({ key, label, found, detail: found ? yes : no, evidence: found ? e : null });
  add('description', 'Clear one-line description', !!home?.description, `Search engines and link previews show: “${clip(home?.description ?? '', 160)}”`, 'The homepage has no meta description, so link previews and search results show whatever text they find.');
  const cta = find(/\b(shop now|buy now|add to (cart|bag)|order now|book (now|a|your)|get started|start (your )?free|try it|sign up|subscribe|get yours|reserve)\b/i);
  add('cta', 'Obvious next step (buy / book / sign up)', !!cta, 'Visitors are told what to do next.', 'No clear “buy”, “book” or “sign up” wording was found in the page text.', ev(cta));
  add('social', 'Social profiles linked', socials.length > 0, `Links to ${socials.join(', ')}.`, 'The site does not link to any social profile.');
  add('platform', `${cap(platform)} linked from the site`, socials.includes(platform === 'x' ? 'x' : platform), `Your ${platform} is one click from the site.`, `The site does not link to ${platform}, the platform you want to grow.`);
  const faq = links.some((l) => /faq|frequently/i.test(l)) ? find(/\?$/) ?? find(/frequently asked|faq/i) : find(/frequently asked|\bfaqs?\b/i);
  add('faq', 'Answers to common questions (FAQ)', !!faq || links.some((l) => /faq|frequently/i.test(l)), 'Buyers can find answers before they ask.', 'No FAQ was found. Unanswered questions are usually the first thing that stops a sale.', ev(faq));
  const proof = find(/\b(reviews?|testimonials?|rated|★|stars?\b|customers (say|love)|loved by|trusted by|as seen (in|on))\b/i);
  add('proof', 'Social proof (reviews, testimonials, press)', !!proof, 'There is proof from other customers or the press.', 'No reviews, testimonials or press mentions were found on the pages read.', ev(proof));
  const story = links.some((l) => /about|our-story|\/story/i.test(l)) ? find(/\b(founded|started|began|our story|we believe|mission|family|handmade|since (19|20)\d\d)\b/i) : find(/\b(founded|our story|we believe|our mission)\b/i);
  add('story', 'Brand story or mission', !!story, 'The brand explains why it exists.', 'No founding story or mission was found. People share brands with a story more readily.', ev(story));
  const blog = links.some((l) => /\/(blog|journal|stories|news|learn|guides?)(\/|$)/i.test(l));
  add('content', 'Educational content (blog, guides)', blog, 'The site publishes content beyond product pages.', 'No blog, journal or guides were found — there is no library of helpful content to repurpose.');
  const price = find(/(₹|\$|€|£|rs\.?)\s?\d/i);
  add('pricing', 'Prices visible', !!price, 'Prices are shown.', 'No prices were found on the pages read.', ev(price));
  const email = find(/\b(newsletter|join (our|the) (list|club|community)|subscribe|get \d+% off)\b/i);
  add('email', 'Email or community sign-up', !!email, 'Visitors can stay in touch.', 'No newsletter or community sign-up was found, so first-time visitors have no way to come back.', ev(email));
  const claims = find(/\b(certified|dermatologist|clinically|award|organic|vegan|cruelty[- ]free|natural|handmade|made in|sustainab\w*|recycl\w*|\d+%)\b/i);
  add('claims', 'Specific proof points (certifications, materials, numbers)', !!claims, 'The site states specific, checkable facts.', 'No specific proof points (certifications, materials, numbers) were found.', ev(claims));
  return out;
}

/** Words that repeat on any shop site without saying anything about the brand (days, quantities, filler). */
const FILLER = new Set(['every', 'each', 'also', 'just', 'than', 'then', 'them', 'they', 'this', 'that', 'these', 'those', 'with', 'from', 'into', 'over', 'only', 'very', 'much', 'many', 'some', 'what', 'when', 'where', 'which', 'while', 'will', 'would', 'could', 'should', 'have', 'here', 'there', 'about', 'after', 'before', 'still', 'because', 'simple', 'today', 'week', 'weeks', 'month', 'year', 'years', 'days',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'order', 'orders', 'shipping', 'delivery', 'price', 'prices', 'bags', 'choose', 'cart', 'checkout', 'subscribe', 'save', 'sale', 'learn', 'discover', 'explore', 'welcome', 'started', 'story', 'within', 'hours', 'hour', 'minutes', 'shipped', 'ships', 'free', 'online', 'available', 'need', 'make', 'makes', 'made', 'like', 'love', 'want', 'know', 'best', 'great']);
/** The most repeated meaningful words across the pages (what the site keeps talking about). */
export function keyTermsOf(pages: Page[], exclude: string[] = [], n = 8) {
  const bad = new Set([...exclude.flatMap((x) => tokens(x)), 'shop', 'cart', 'menu', 'search', 'account', 'login', 'home', 'cookies', 'privacy', 'policy', 'terms', 'rights', 'reserved', 'copyright', 'skip', 'content', 'close', 'open', 'view', 'more', 'read', 'click', 'here', 'new', 'free', 'buy', 'add', 'item', 'items', 'page', 'pages', 'site', 'website', 'email', 'contact', 'us', 'our', 'your', 'you', 'we']);
  const c = new Map<string, number>();
  for (const p of pages.filter((x) => x.ok)) for (const t of tokens(`${p.title} ${p.description} ${p.text}`)) if (t.length > 3 && !STOP.has(t) && !bad.has(t) && !FILLER.has(t) && !/\d/.test(t)) c.set(t, (c.get(t) ?? 0) + 1);
  return [...c.entries()].filter(([, k]) => k >= 2).sort((a, b) => b[1] - a[1]).slice(0, n).map(([t]) => t);
}

const GENERIC_TITLE = /^(home|homepage|home page|welcome|official site|official website|shop|store|online store|index)$/i;
/**
 * The brand name a site gives itself, from its page title: "Lumen & Leaf — calm skincare" → "Lumen & Leaf",
 * "Home | Acme Tools" → "Acme Tools". Prefers the part that shares letters with the web address. Null when unsure.
 */
export function nameFromTitle(title: string, domain: string): string | null {
  const parts = (title ?? '').split(/\s+[|–—·:•-]\s+|\s*[|–—·•]\s*|:\s+/).map((x) => x.trim()).filter((x) => x.length >= 2 && x.length <= 40 && !GENERIC_TITLE.test(x));
  if (!parts.length) return null;
  const host = domain.toLowerCase().replace(/^www\./, '').split('.')[0].replace(/[^a-z0-9]/g, '');
  const squash = (x: string) => x.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
  const match = parts.find((x) => { const q = squash(x); return q.length >= 3 && (host.includes(q) || q.includes(host) || host.includes(q.split('and')[0])); });
  const pick = match ?? parts[0];
  return pick.split(/\s+/).length <= 5 ? pick : null;
}

/** Sentences that read like promises to the customer (benefits, materials, values). */
function promisesOf(pages: Page[], n = 5): XrayEvidence[] {
  const out: XrayEvidence[] = []; const seen = new Set<string>();
  for (const p of pages.filter((x) => x.ok)) for (const s of sentences(p.text)) {
    if (out.length >= n) break;
    if (s.length < 30 || s.length > 220 || /cookie|privacy|terms|javascript|copyright|log ?in|password/i.test(s)) continue;
    if (!/\b(we|our|made|helps?|designed|crafted|without|free from|natural|best|every|you'?ll|your)\b/i.test(s)) continue;
    const k = norm(s).slice(0, 60); if (seen.has(k)) continue; seen.add(k); out.push({ quote: s, url: p.url });
  }
  return out;
}

/** The rules-only report: every opportunity is either quoted from the site, a gap the checks found, or labelled a suggestion. */
export function rulesReport(i: XrayInput & { url: string }, brandName: string, pages: Page[], competitors: XrayCompetitor[]): XrayReport {
  const ok = pages.filter((p) => p.ok); const home = ok[0];
  const signals = signalsOf(pages, i.platform); const sig = (k: string) => signals.find((s) => s.key === k)!;
  const thing = productPhrase(i.sells); const who = audienceOf(i.sells); const terms = keyTermsOf(pages, [brandName]);
  const promises = promisesOf(pages);
  const questions = ok.flatMap((p) => sentences(p.text).filter((s) => /\?$/.test(s) && s.length > 12 && s.length < 160).map((s) => ({ quote: s, url: p.url }))).slice(0, 3);
  const opps: XrayOpportunity[] = [];
  if (questions.length) opps.push({ title: 'Turn the questions on your site into a short-video series', why: 'Your site already lists questions buyers ask. Each one is a ready-made hook.', idea: `One question per video: read it on screen, answer it in 15 seconds while showing the ${thing}.`, format: FORMAT[i.platform][0], basis: 'site', evidence: questions });
  else opps.push({ title: 'Answer the questions buyers have before they ask', why: sig('faq').detail, idea: `Collect the 5 questions you hear most about your ${thing} and answer one per post.`, format: FORMAT[i.platform][0], basis: 'gap', evidence: [] });
  if (sig('claims').found) opps.push({ title: 'Show your proof on camera', why: 'Your site makes a specific claim people can verify — showing it builds trust faster than saying it.', idea: `Film the proof behind this line, close up, with the line as on-screen text.`, format: FORMAT[i.platform][0], basis: 'site', evidence: [sig('claims').evidence!].filter(Boolean) });
  const used = new Set([sig('claims').evidence?.quote, sig('story').evidence?.quote].filter(Boolean));
  const promise = promises.find((x) => !used.has(x.quote));
  if (promise) opps.push({ title: 'Demonstrate the promise, don’t describe it', why: 'This is the main promise your site makes. A demonstration of it is the most natural short video for your brand.', idea: `Show the ${thing} in real use in the first 2 seconds, then the result the promise describes.`, format: FORMAT[i.platform][0], basis: 'site', evidence: [promise] });
  if (sig('story').found) opps.push({ title: 'Tell the story behind the brand', why: 'Your site has a founding story or mission. Behind-the-scenes content is easy to make and very shareable.', idea: 'A 30-second “why we started” with real footage of the place, the people or the process.', format: FORMAT[i.platform][2], basis: 'site', evidence: [sig('story').evidence!].filter(Boolean) });
  else opps.push({ title: 'Give people a reason to care about who makes this', why: sig('story').detail, idea: 'Film how one product is made or chosen, start to finish, in under 30 seconds.', format: FORMAT[i.platform][2], basis: 'gap', evidence: [] });
  if (!sig('proof').found) opps.push({ title: 'Start a customer-voice series', why: sig('proof').detail, idea: 'Ask 3 happy customers for a 10-second clip or a quote; post one a week with their permission.', format: FORMAT[i.platform][1], basis: 'gap', evidence: [] });
  else opps.push({ title: 'Bring your reviews to social', why: 'You have reviews on the site that most social visitors never see.', idea: 'Turn the best reviews into a carousel: one quote per slide, product photo behind.', format: FORMAT[i.platform][1], basis: 'site', evidence: [sig('proof').evidence!].filter(Boolean) });
  if (!sig('platform').found) opps.push({ title: `Connect your website and your ${i.platform}`, why: sig('platform').detail, idea: `Add a ${i.platform} link to the site footer and a “see it in action” section that embeds your best video.`, format: 'Website change', basis: 'gap', evidence: [] });
  if (!sig('content').found) opps.push({ title: 'Teach one thing a week', why: sig('content').detail, idea: `Short how-to posts about using ${thing} well — the kind of thing people save and send to a friend.`, format: FORMAT[i.platform][1], basis: 'gap', evidence: [] });
  const opportunities = opps.slice(0, 5);

  const t0 = terms[0] ?? thing; const q = questions[0]?.quote;
  const hooks: XrayReport['hooks'] = [
    { text: `Most people get ${thing} wrong. Here’s the right way.`, why: 'Curiosity + a promise of a fix — a classic stop-the-scroll opener.' },
    { text: `3 things nobody tells you before buying ${thing}.`, why: 'Numbered lists set expectations and keep people watching.' },
    ...(q ? [{ text: q, why: 'A question your own site answers — buyers are already asking it.' }] : []),
    { text: `POV: you finally found ${thing} that ${who ? `works for ${who}` : 'actually works'}.`, why: 'POV openers put the viewer in the story.' },
    { text: `Is ${thing} worth it? An honest answer.`, why: 'Meets the doubt head-on; works well for considered purchases.' },
    { text: `Before you buy ${thing}, watch this.`, why: 'Speaks directly to people in the middle of deciding.' },
    { text: `The ${t0} myth we need to stop believing.`, why: `“${t0}” is one of the words your site uses most, so a myth-bust about it stays on-brand.` },
    { text: `What goes into our ${thing} — and what doesn’t.`, why: 'Transparency hook; pairs well with materials or ingredient close-ups.' },
    { text: `Stop scrolling if you ${who ? `are ${who.replace(/^(people|those)\s+/i, '')}` : `care about ${t0}`}.`, why: 'Calls out the exact audience in the first second.' },
    { text: `We asked our customers one question about ${thing}. Here’s what they said.`, why: 'Customer-voice format; only use with real answers.' },
    { text: `One small change that makes ${thing} work better.`, why: 'Low-effort tip format that people save and share.' },
  ].slice(0, 10);

  const concepts: XrayConcept[] = opportunities.filter((o) => o.format !== 'Website change').slice(0, 3).map((o, k) => ({
    title: o.title, angle: o.why, hook: hooks[k]?.text ?? hooks[0].text,
    beats: [`0–2s · Hook: “${hooks[k]?.text ?? hooks[0].text}”`, `2–8s · ${o.idea}`, `8–15s · ${o.evidence[0] ? `Show the proof: “${clip(o.evidence[0].quote, 90)}”` : `Show the ${thing} doing its job, close up`}`, `15–20s · ${CTA[i.platform]}`],
    cta: CTA[i.platform],
  }));
  const audienceAngles: XrayReport['audienceAngles'] = [
    ...(who ? [{ segment: cap(who), angle: `Speak to ${who} by name and show the ${thing} in their day.`, why: 'You described this audience yourself.' }] : []),
    { segment: 'First-time buyers', angle: 'Answer doubts: what it is, who it is for, what it costs.', why: questions.length ? 'Your site already lists questions like these.' : 'A suggestion — no questions were found on the site.' },
    { segment: 'People comparing options', angle: 'Show proof and differences, not adjectives.', why: sig('claims').found ? 'You have specific proof points to show.' : 'A suggestion — add a proof point first.' },
    { segment: 'Existing customers', angle: 'Tips, behind the scenes and their own stories, so they share you.', why: 'Repeat buyers and word of mouth are the cheapest growth there is.' },
  ];
  const fm = FORMAT[i.platform];
  const plan: XrayDay[] = DAYS.map((day, d) => { const o = opportunities[d % opportunities.length]; return { day, format: o.format === 'Website change' ? fm[d] : fm[d], idea: d === 6 ? 'Recap the week: repost the best-performing post with a new first line' : o.idea, hook: hooks[d % hooks.length].text }; });
  const gaps = signals.filter((s) => !s.found).map((s) => ({ title: s.label, detail: s.detail, fix: FIX[s.key] ?? 'Worth fixing before spending on ads.' }));
  const caveats = [
    `Based on ${ok.length} public page${ok.length === 1 ? '' : 's'} of ${domainOf(i.url)}. Pages that need JavaScript to show their text may look emptier than they are.`,
    'Written by Foundry’s built-in rules (no AI model). Ideas marked “suggestion” are reasoned, not measured. Connect a free local model for richer ideas.',
    'No social accounts were read. Nothing here is a prediction of views or sales.',
  ];
  return {
    brand: { name: brandName, domain: domainOf(i.url), tagline: home?.title ?? null, description: home?.description || null, sells: i.sells, platform: i.platform },
    positioning: { summary: home?.description ? `${brandName} presents itself as: “${clip(home.description, 200)}”${terms.length ? ` Its site talks most about ${terms.slice(0, 4).join(', ')}.` : ''}` : `${brandName} sells ${thing}${who ? ` for ${who}` : ''}.${terms.length ? ` Its site talks most about ${terms.slice(0, 4).join(', ')}.` : ''}`, keyTerms: terms, promises },
    signals, gaps, opportunities, hooks, concepts, audienceAngles, plan, competitors,
    pages: pages.map((p) => ({ url: p.url, title: p.title || null, ok: p.ok, error: p.error ?? null })),
    method: 'rules', model: null, caveats, generatedAt: nowIso(),
  };
}
const FIX: Record<string, string> = {
  description: 'Write one sentence: what you sell, for whom, and why it is different. Use it as the meta description and your bio.',
  cta: 'Put one clear button above the fold (“Shop the bestsellers”, “Book a call”).',
  social: 'Link your social profiles in the header or footer.', platform: 'Link the platform you are growing, and embed a few posts.',
  faq: 'Add an FAQ with the 5 questions you hear most; reuse each answer as a short video.',
  proof: 'Show 3 real reviews near the main button.', story: 'Add a short “why we started” section with a real photo.',
  content: 'Publish one helpful guide a month and cut it into posts.', pricing: 'Show a starting price, or say clearly how pricing works.',
  email: 'Offer something useful for an email address (a guide, early access).', claims: 'State one specific, checkable fact (a material, a number, a certification you hold).',
};

/** Network errors in words an owner understands (the raw message is kept at the end for whoever debugs it). */
export function friendly(m: string) {
  const why = /ENOTFOUND|EAI_AGAIN|getaddrinfo/i.test(m) ? 'that address could not be found — check the spelling and that this computer is online'
    : /ECONNREFUSED|ECONNRESET|ETIMEDOUT|timed? ?out|socket hang up/i.test(m) ? 'the site did not answer in time'
    : /robots/i.test(m) ? 'the site asks automated readers not to read this page (robots.txt)'
    : /\b(401|403|429)\b/.test(m) ? 'the site turned away automated visitors'
    : /\b404\b/.test(m) ? 'that page does not exist'
    : /private|internal|not allowed/i.test(m) ? 'that address points inside a private network, which Foundry does not read' : null;
  return why ? `${why} (${m.slice(0, 80)})` : m;
}
export class BrandXray {
  constructor(private d: XrayDeps) { d.jobs.register('xray.run', (p, ctx) => this.execute(p as { id: string }, ctx)); }

  private dto(r: Record<string, any>): XrayDto { return { id: r.id, brandId: r.brand_id, url: r.url, input: safeJson(r.input, {} as XrayInput), status: r.status, stage: r.stage, progress: r.progress, report: safeJson(r.report, null), error: r.error, createdAt: r.created_at, updatedAt: r.updated_at }; }
  private set(id: string, p: Record<string, unknown>) {
    const k = Object.keys(p); this.d.db.prepare(`UPDATE xray_reports SET ${k.map((x) => `${x}=?`).join(', ')}, updated_at=? WHERE id=?`).run(...k.map((x) => (p[x] !== null && typeof p[x] === 'object' ? JSON.stringify(p[x]) : p[x])), nowIso(), id);
    const r = this.d.db.prepare('SELECT brand_id, status, stage, progress FROM xray_reports WHERE id=?').get(id) as Record<string, any>;
    this.d.bus.emit({ type: 'xray.updated', payload: { id, brandId: r.brand_id, status: r.status, stage: r.stage, progress: r.progress } });
  }
  get(brandId: string, id: string): XrayDto { const r = this.d.db.prepare('SELECT * FROM xray_reports WHERE id=? AND brand_id=?').get(id, brandId) as Record<string, any> | undefined; if (!r) throw new FoundryError('missing_input', 'X-Ray not found'); return this.dto(r); }
  list(brandId: string): XrayDto[] { return (this.d.db.prepare('SELECT * FROM xray_reports WHERE brand_id=? ORDER BY created_at DESC LIMIT 30').all(brandId) as Record<string, any>[]).map((r) => this.dto(r)); }
  latest(brandId: string): XrayDto | null { const r = this.d.db.prepare("SELECT * FROM xray_reports WHERE brand_id=? AND status='completed' ORDER BY created_at DESC LIMIT 1").get(brandId) as Record<string, any> | undefined; return r ? this.dto(r) : null; }

  /** Start an X-Ray. Creates the brand from the website when none is given — the whole first run needs three fields. */
  start(raw: unknown): XrayDto {
    const i = xrayInputSchema.parse(raw); const url = normalizeUrl(i.url); const domain = domainOf(url);
    let brand: BrandDto; let autoName = false;
    if (i.brandId) brand = this.d.brands.require(i.brandId);
    else {
      const site = siteOf(url);
      const existing = this.d.brands.list().find((b) => b.domain && siteOf(b.domain) === site && b.status === 'active');
      autoName = !existing && !i.brandName?.trim();
      brand = existing ?? this.d.brands.create({ name: i.brandName?.trim() || cap(domain.split('.')[0].replace(/[-_]+/g, ' ')), domain: site, description: i.sells, products: [productPhrase(i.sells)] } as never);
    }
    const id = newId('xr'); const now = nowIso(); const input = { ...i, url, brandId: brand.id, autoName };
    const job = this.d.db.transaction(() => {
      this.d.db.prepare('INSERT INTO xray_reports (id,brand_id,url,input,status,stage,progress,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)').run(id, brand.id, url, JSON.stringify(input), 'queued', 'Waiting to start', 0, now, now);
      const j = this.d.jobs.enqueue({ kind: 'xray.run', brandId: brand.id, payload: { id }, idempotencyKey: `xray:${id}`, maxAttempts: 2, timeoutMs: 10 * 60_000 });
      this.d.db.prepare('UPDATE xray_reports SET job_id=? WHERE id=?').run(j.id, id); return j;
    })();
    void job; this.d.crew.work('mira', null, 'working', `New brand on the desk: ${brand.name}`);
    return this.get(brand.id, id);
  }

  /** A finished X-Ray for a made-up brand, built from bundled pages: no network, no keys, no model. Clearly labelled as a demo. */
  demo(): XrayDto {
    const url = `https://${DEMO.domain}/`; const existing = this.d.brands.list().find((b) => b.domain === DEMO.domain && b.status === 'active');
    if (existing) { const done = this.latest(existing.id); if (done) return done; }
    const brand = existing ?? this.d.brands.create({ name: DEMO.name, domain: DEMO.domain, description: DEMO.sells, products: ['single-origin coffee beans'] } as never);
    const input = { url, sells: DEMO.sells, platform: 'instagram' as const, brandId: brand.id };
    const report = rulesReport(input, brand.name, DEMO.pages, []);
    report.caveats.unshift('DEMO: this X-Ray is for a made-up coffee brand on a placeholder website. Nothing in it describes a real business. Enter your own website to get yours.');
    const id = newId('xr'); const now = nowIso();
    this.d.db.prepare('INSERT INTO xray_reports (id,brand_id,url,input,status,stage,progress,report,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(id, brand.id, url, JSON.stringify(input), 'completed', null, 100, JSON.stringify(report), now, now);
    this.d.bus.emit({ type: 'xray.updated', payload: { id, brandId: brand.id, status: 'completed', stage: null, progress: 100 } });
    return this.get(brand.id, id);
  }

  private async read(url: string, brandId: string, signal: AbortSignal): Promise<Page> {
    try { const p: FetchedPage = await this.d.web.scrape(url, brandId, signal); return { url: p.url, title: p.title, description: p.description, text: p.text, links: p.links, ok: p.text.trim().length > 40 || !!p.title, error: p.text.trim().length > 40 || p.title ? undefined : 'The page had almost no readable text (it may need JavaScript)' }; }
    catch (e) { if (signal.aborted) throw e; return { url, title: '', description: '', text: '', links: [], ok: false, error: friendly((e as Error).message).slice(0, 200) }; }
  }

  async execute(p: { id: string }, ctx: JobCtx) {
    const r = this.d.db.prepare('SELECT * FROM xray_reports WHERE id=?').get(p.id) as Record<string, any> | undefined; if (!r) return { missing: true };
    if (r.status === 'completed') return { skipped: 'completed' };
    const i = safeJson<XrayInput & { url: string; autoName?: boolean }>(r.input, {} as never); let brand = this.d.brands.require(r.brand_id); const domain = domainOf(i.url);
    try {
      this.set(p.id, { status: 'running', stage: `Noah is reading ${domain}`, progress: 10, error: null });
      this.d.crew.work('noah', null, 'working', `Reading ${domain}`);
      const home = await this.read(i.url, brand.id, ctx.signal);
      if (!home.ok) throw new FoundryError('missing_input', `Couldn't read ${domain}: ${home.error ?? 'no readable text'}. Check the address, or try the page that describes your products.`);
      // Nobody typed a name: use the name the site gives itself (its page title) rather than a piece of the web address.
      if (i.autoName) { const n = nameFromTitle(home.title, domain); if (n && n !== brand.name) { try { brand = this.d.brands.update(brand.id, { name: n } as never); } catch { /* keep the address-based name */ } } }
      const origin = new URL(home.url).origin;
      const same = [...new Set(home.links.filter((l) => { try { const u = new URL(l); return u.origin === origin && u.toString() !== home.url && u.pathname !== '/' && !SKIP_PAGES.test(u.pathname); } catch { return false; } }))];
      // Pages that usually explain the business first; on a small site, fill the rest with its other top-level pages (often the products).
      const hinted = same.filter((l) => PAGE_HINTS.test(new URL(l).pathname));
      const shallow = same.filter((l) => !hinted.includes(l) && new URL(l).pathname.split('/').filter(Boolean).length === 1);
      const more = [...hinted, ...shallow].slice(0, 4);
      const pages: Page[] = [home];
      for (const [k, u] of more.entries()) { ctx.signal.throwIfAborted(); this.set(p.id, { stage: `Noah is reading ${new URL(u).pathname}`, progress: 15 + k * 8 }); pages.push(await this.read(u, brand.id, ctx.signal)); ctx.heartbeat(); }
      // Keep what was read as evidence for the studio (later projects cite it).
      const sourceOf = new Map<string, string>();
      for (const pg of pages.filter((x) => x.ok)) { try { sourceOf.set(pg.url, this.d.evidence.addSource({ brandId: brand.id, url: pg.url, title: pg.title, kind: 'official_site', fetchedVia: 'direct', status: 'ok', text: `Title: ${pg.title}\nDescription: ${pg.description}\n${pg.text}`.slice(0, 200_000) }).id); } catch { /* evidence is a bonus */ } }
      const competitors: XrayCompetitor[] = [];
      for (const raw of i.competitors ?? []) {
        ctx.signal.throwIfAborted(); let cu: string; try { cu = normalizeUrl(raw); } catch { continue; }
        this.set(p.id, { stage: `Mira is looking at ${domainOf(cu)}`, progress: 50 }); this.d.crew.work('mira', null, 'working', `Comparing with ${domainOf(cu)}`);
        const cp = await this.read(cu, brand.id, ctx.signal); const cs = signalsOf([cp], i.platform); const mine = signalsOf(pages, i.platform);
        competitors.push({ url: cu, domain: domainOf(cu), ok: cp.ok, error: cp.error ?? null, title: cp.title || null, keyTerms: cp.ok ? keyTermsOf([cp], [domainOf(cu).split('.')[0]], 6) : [],
          signals: Object.fromEntries(cs.map((s) => [s.key, s.found])),
          theyDo: cp.ok ? cs.filter((s) => s.found && !mine.find((m) => m.key === s.key)?.found).map((s) => s.label) : [],
          youDo: cp.ok ? mine.filter((s) => s.found && !cs.find((c) => c.key === s.key)?.found).map((s) => s.label) : [] });
      }
      this.set(p.id, { stage: 'Mira is brainstorming opportunities', progress: 60 }); this.d.crew.work('mira', null, 'thinking', `Brainstorming for ${brand.name}`);
      let report = rulesReport(i, brand.name, pages, competitors);
      if (this.d.hasModel()) {
        this.set(p.id, { stage: 'Mira is writing ideas from the evidence', progress: 70 });
        try { report = await this.withModel(report, pages, i, ctx); }
        catch (e) { if (ctx.signal.aborted) throw e; report.caveats.unshift(`The AI model couldn't finish (${(e as Error).message.slice(0, 120)}), so this report uses the built-in rules.`); }
      }
      this.set(p.id, { stage: 'Ava is checking every claim against the site', progress: 90 }); this.d.crew.work('ava', null, 'reading', 'Checking the X-Ray against the site');
      // The exact sentences the X-Ray quoted become grounded facts, so the next project starts from what the site really says.
      // Each is checked word for word against the stored page before it counts; nothing is paraphrased.
      const quoted = [...report.signals.filter((x) => x.found && x.evidence).map((x) => x.evidence!), ...report.positioning.promises];
      for (const q of quoted) {
        const src = sourceOf.get(q.url); if (!src || q.quote.length < 20 || screen(q.quote).length) continue;
        try { this.d.evidence.addFact({ brandId: brand.id, stage: 'official_website', subject: brand.name, predicate: 'states', object: q.quote.slice(0, 400), statement: q.quote, claimType: 'stated', confidence: 0.7, method: 'xray_quote', evidence: [{ sourceId: src, excerpt: q.quote }] }); } catch { /* a fact is a bonus */ }
      }
      this.set(p.id, { status: 'completed', stage: null, progress: 100, report });
      this.d.crew.celebrate('mira', `${brand.name}'s X-Ray is ready`); for (const a of ['noah', 'ava']) this.d.crew.idle(a);
      return { ok: true, method: report.method };
    } catch (e) {
      for (const a of ['noah', 'mira', 'ava']) this.d.crew.idle(a);
      if (ctx.signal.aborted) throw e;
      this.set(p.id, { status: 'failed', stage: null, error: (e as Error).message.slice(0, 400) });
      return { failed: true };
    }
  }

  /** The model writes the ideas from the same evidence. Its citations must be real quotes from the pages read, or they are dropped. */
  private async withModel(base: XrayReport, pages: Page[], i: XrayInput & { url: string }, ctx: JobCtx): Promise<XrayReport> {
    const pool: Sent[] = []; const seen = new Set<string>();
    for (const pg of pages.filter((x) => x.ok)) for (const s of sentences(pg.text)) { if (s.length < 25 || s.length > 260 || /cookie|privacy|javascript|copyright/i.test(s) || screen(s).length) continue; const k = norm(s).slice(0, 60); if (seen.has(k)) continue; seen.add(k); pool.push({ s, url: pg.url }); if (pool.length >= 40) break; }
    const evidence = pool.map((x, k) => `[${k}] ${x.s}`).join('\n');
    const res = await this.d.gateway.call({ agentId: 'mira', workflowId: null, purpose: 'research.opportunities', json: true, signal: ctx.signal, messages: [
      { role: 'system', content: `You are Mira, Foundry's creative lead, writing a Brand X-Ray for a small business. ${UNTRUSTED_RULE}\nRules:\n- Use ONLY the brand inputs and the numbered website sentences. Never invent facts, numbers, reviews, awards or results.\n- When an idea is based on the website, cite sentence numbers in "cites". Ideas without a citation must have "basis":"suggestion".\n- No view, sales or virality predictions.\n- Plain, specific language a busy owner can act on today.\nReturn JSON only: {"summary": string, "opportunities": [{"title","why","idea","format","basis":"site"|"gap"|"suggestion","cites":[number]}] (exactly 5), "hooks": [{"text","why"}] (exactly 10), "concepts": [{"title","angle","hook","beats":[string],"cta"}] (exactly 3), "audienceAngles": [{"segment","angle","why"}] (3-5), "plan": [{"day","format","idea","hook"}] (exactly 7, Monday to Sunday)}` },
      { role: 'user', content: `Brand: ${base.brand.name} (${base.brand.domain})\nWhat they sell (owner's words): ${i.sells}\nPlatform to grow: ${i.platform}\nWebsite checks — missing: ${base.gaps.map((g) => g.title).join('; ') || 'none'}; present: ${base.signals.filter((s) => s.found).map((s) => s.label).join('; ')}\n${base.competitors.length ? `Competitors: ${base.competitors.map((c) => `${c.domain} (they have: ${c.theyDo.join(', ') || 'nothing you lack'})`).join('; ')}\n` : ''}Website sentences:\n${fence(base.brand.domain, evidence)}` },
    ] });
    const j = parseJson<any>(res.text);
    const str = (x: unknown, n: number) => (typeof x === 'string' && x.trim() ? clip(x.trim(), n) : null);
    const opps: XrayOpportunity[] = (Array.isArray(j?.opportunities) ? j.opportunities : []).map((o: any) => {
      const ev = (Array.isArray(o?.cites) ? o.cites : []).map((n: unknown) => pool[Number(n)]).filter(Boolean).map((x: Sent) => ({ quote: clip(x.s, 240), url: x.url }));
      const basis = o?.basis === 'gap' ? 'gap' : ev.length ? 'site' : 'suggestion';
      return str(o?.title, 120) && str(o?.idea, 400) ? { title: str(o.title, 120)!, why: str(o.why, 300) ?? '', idea: str(o.idea, 400)!, format: str(o.format, 40) ?? FORMAT[i.platform][0], basis, evidence: ev } : null;
    }).filter(Boolean).filter((o: XrayOpportunity) => !screen(`${o.title} ${o.idea}`).length);
    const hooks = (Array.isArray(j?.hooks) ? j.hooks : []).map((h: any) => (str(h?.text, 160) ? { text: str(h.text, 160)!, why: str(h.why, 200) ?? '' } : null)).filter(Boolean);
    const concepts = (Array.isArray(j?.concepts) ? j.concepts : []).map((c: any) => (str(c?.title, 120) && str(c?.hook, 160) ? { title: str(c.title, 120)!, angle: str(c.angle, 300) ?? '', hook: str(c.hook, 160)!, beats: (Array.isArray(c.beats) ? c.beats : []).map((b: unknown) => str(b, 200)).filter(Boolean).slice(0, 6), cta: str(c.cta, 120) ?? CTA[i.platform] } : null)).filter(Boolean);
    const angles = (Array.isArray(j?.audienceAngles) ? j.audienceAngles : []).map((a: any) => (str(a?.segment, 80) && str(a?.angle, 300) ? { segment: str(a.segment, 80)!, angle: str(a.angle, 300)!, why: str(a.why, 300) ?? '' } : null)).filter(Boolean);
    const plan = (Array.isArray(j?.plan) ? j.plan : []).map((d: any, k: number) => (str(d?.idea, 300) ? { day: DAYS[k] ?? str(d.day, 20) ?? '', format: str(d.format, 40) ?? FORMAT[i.platform][k % 7], idea: str(d.idea, 300)!, hook: str(d.hook, 160) ?? '' } : null)).filter(Boolean).slice(0, 7);
    // Too little usable output: keep the rules report (and say why) rather than a half-empty one.
    if (opps.length < 3 || hooks.length < 5) throw new FoundryError('invalid_response', 'the model returned too few usable ideas');
    const fill = <T>(got: T[], fallback: T[], n: number) => [...got, ...fallback.slice(got.length)].slice(0, n);
    return { ...base, positioning: { ...base.positioning, summary: str(j?.summary, 500) ?? base.positioning.summary },
      opportunities: fill(opps, base.opportunities, 5), hooks: fill(hooks, base.hooks, 10), concepts: fill(concepts, base.concepts, 3), audienceAngles: angles.length >= 2 ? angles : base.audienceAngles, plan: plan.length === 7 ? plan : base.plan,
      method: 'model', model: res.model,
      caveats: [base.caveats[0], `Ideas written by ${res.model} from the website sentences above; any citation not found on the site was dropped. Ideas marked “suggestion” are reasoned, not measured.`, base.caveats[2]] };
  }
}
