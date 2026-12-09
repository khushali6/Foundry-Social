import type { XrayReport } from '@foundry/shared';

/**
 * Shareable Brand X-Ray: one self-contained HTML file (no scripts, no external requests, no tracking) and a 1200×630 SVG card.
 * Everything in a report comes from the public website plus the owner's own short description, so nothing private is in it; the
 * "anonymous" option additionally replaces the brand name and domain, and leaves out the source links.
 */
export interface ShareOpts { anonymous?: boolean }
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** First words too common to hide (hiding “The” or “Coffee” would wreck the text and hide nothing). */
const GENERIC = new Set(['the', 'shop', 'store', 'studio', 'coffee', 'beauty', 'skin', 'home', 'house', 'brand', 'company', 'official', 'online', 'little', 'good', 'best', 'pure', 'true', 'simply', 'natural', 'organic']);
export function anonymize(r: XrayReport, o: ShareOpts = {}): XrayReport {
  if (!o.anonymous) return r;
  // The full name, the domain, and the distinctive first word people actually write (“Juniper started in 2019…”).
  const bare = r.brand.name.replace(/\s*\([^)]*\)\s*/g, ' ').trim(); const label = r.brand.domain.split('.')[0];
  const first = [bare.split(/[\s&+,]+/)[0], label.split(/[-_]/)[0]].filter((w) => w && w.length >= 4 && !GENERIC.has(w.toLowerCase()));
  const names = [...new Set([r.brand.name, bare, r.brand.domain, label, ...first])].filter((x) => x && x.length > 2).sort((a, b) => b.length - a.length);
  const re = new RegExp(names.map((n) => `${/^\w/.test(n) ? '\\b' : ''}${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}${/\w$/.test(n) ? '\\b' : ''}`).join('|'), 'gi');
  const walk = (v: unknown): unknown => typeof v === 'string' ? v.replace(re, 'the brand') : Array.isArray(v) ? v.map(walk) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'url' ? '' : walk(x)])) : v;
  const out = walk(r) as XrayReport;
  return { ...out, brand: { ...out.brand, name: 'A brand', domain: 'hidden', tagline: null }, pages: [], competitors: out.competitors.map((c, k) => ({ ...c, url: '', domain: `Competitor ${k + 1}`, title: null })) };
}

export function xrayHtml(report: XrayReport, o: ShareOpts = {}): string {
  const r = anonymize(report, o);
  const ev = (e: { quote: string; url: string }[]) => e.length ? `<ul class="ev">${e.map((x) => `<li>“${esc(x.quote)}”${x.url && !o.anonymous ? ` <a href="${esc(x.url)}" rel="nofollow noopener">source</a>` : ''}</li>`).join('')}</ul>` : '';
  const basis = { site: 'From your site', gap: 'Missing on your site', suggestion: 'Suggestion' } as const;
  const found = r.signals.filter((s) => s.found).length;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Brand X-Ray · ${esc(r.brand.name)}</title>
<style>
:root{--bg:#0f1218;--card:#171c25;--ink:#eef2f7;--mut:#9aa6b6;--acc:#f2a65a;--ok:#5fc9b8;--warn:#e3b45f;--line:#262d3a}
@media (prefers-color-scheme:light){:root{--bg:#f7f5f1;--card:#fff;--ink:#16191f;--mut:#5b6573;--line:#e6e1d8}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
main{max-width:860px;margin:0 auto;padding:40px 16px 64px}h1{font-size:clamp(28px,5vw,44px);line-height:1.1;margin:.2em 0}h2{font-size:22px;margin:40px 0 12px}
.eyebrow{color:var(--acc);letter-spacing:.14em;text-transform:uppercase;font-size:12px;font-weight:700}.mut{color:var(--mut)}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:18px 20px;margin:12px 0}
.grid{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(240px,1fr))}.tag{display:inline-block;font-size:12px;padding:2px 8px;border-radius:99px;border:1px solid var(--line);color:var(--mut)}
.ok{color:var(--ok)}.warn{color:var(--warn)}.ev{margin:8px 0 0;padding-left:18px;color:var(--mut);font-size:14px}.ev a{color:var(--acc)}
ol.hooks li{margin:6px 0}table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:8px;border-bottom:1px solid var(--line);vertical-align:top;font-size:14px}
.score{font-size:40px;font-weight:700}footer{margin-top:48px;color:var(--mut);font-size:13px;border-top:1px solid var(--line);padding-top:16px}
</style></head><body><main>
<div class="eyebrow">Brand X-Ray</div><h1>${esc(r.brand.name)}</h1>
<p class="mut">${esc(r.brand.sells)} · growing on ${esc(r.brand.platform)}${o.anonymous ? '' : ` · ${esc(r.brand.domain)}`}</p>
<div class="grid"><div class="card"><div class="score">${found}/${r.signals.length}</div><div class="mut">marketing basics found on the website</div></div>
<div class="card"><div class="score">${r.opportunities.length}</div><div class="mut">content opportunities</div></div><div class="card"><div class="score">${r.hooks.length}</div><div class="mut">ready-to-use hooks</div></div></div>
<h2>How the brand presents itself</h2><div class="card"><p>${esc(r.positioning.summary)}</p>${r.positioning.keyTerms.length ? `<p class="mut">Words the site uses most: ${r.positioning.keyTerms.map((t) => `<span class="tag">${esc(t)}</span>`).join(' ')}</p>` : ''}${ev(r.positioning.promises.slice(0, 3))}</div>
<h2>Content opportunities</h2>${r.opportunities.map((x, k) => `<div class="card"><span class="tag">${basis[x.basis]}</span> <span class="tag">${esc(x.format)}</span><h3>${k + 1}. ${esc(x.title)}</h3><p>${esc(x.idea)}</p><p class="mut">${esc(x.why)}</p>${ev(x.evidence)}</div>`).join('')}
<h2>What's missing</h2>${r.gaps.length ? `<table><tr><th>Missing</th><th>Why it matters</th><th>Quick fix</th></tr>${r.gaps.map((g) => `<tr><td class="warn">${esc(g.title)}</td><td>${esc(g.detail)}</td><td>${esc(g.fix)}</td></tr>`).join('')}</table>` : '<p class="ok">Every basic we check for was found.</p>'}
<h2>10 hooks to try</h2><ol class="hooks">${r.hooks.map((h) => `<li><b>${esc(h.text)}</b> <span class="mut">— ${esc(h.why)}</span></li>`).join('')}</ol>
<h2>3 campaign concepts</h2><div class="grid">${r.concepts.map((c) => `<div class="card"><h3>${esc(c.title)}</h3><p><b>Hook:</b> ${esc(c.hook)}</p><ol>${c.beats.map((b) => `<li>${esc(b)}</li>`).join('')}</ol><p class="mut">${esc(c.cta)}</p></div>`).join('')}</div>
<h2>Audience angles</h2><table><tr><th>Who</th><th>Angle</th><th>Why</th></tr>${r.audienceAngles.map((a) => `<tr><td>${esc(a.segment)}</td><td>${esc(a.angle)}</td><td class="mut">${esc(a.why)}</td></tr>`).join('')}</table>
<h2>A 7-day plan</h2><table><tr><th>Day</th><th>Format</th><th>Idea</th><th>Hook</th></tr>${r.plan.map((d) => `<tr><td>${esc(d.day)}</td><td>${esc(d.format)}</td><td>${esc(d.idea)}</td><td>${esc(d.hook)}</td></tr>`).join('')}</table>
${r.competitors.length ? `<h2>Compared with</h2>${r.competitors.map((c) => `<div class="card"><h3>${esc(c.domain)}</h3>${c.ok ? `<p>They have, you don't: ${esc(c.theyDo.join(', ') || 'nothing we check for')}</p><p>You have, they don't: ${esc(c.youDo.join(', ') || 'nothing we check for')}</p>` : `<p class="mut">Couldn't read this site.</p>`}</div>`).join('')}` : ''}
<h2>How this was made</h2><ul class="mut">${r.caveats.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>
<footer>Made with Foundry — a free, local AI marketing team. Generated ${esc(r.generatedAt.slice(0, 10))}. No social accounts were accessed; nothing here predicts views or sales.</footer>
</main></body></html>`;
}

/** A 1200×630 card for social posts (the web app turns it into a PNG). */
export function xraySvg(report: XrayReport, o: ShareOpts = {}): string {
  const r = anonymize(report, o); const found = r.signals.filter((s) => s.found).length;
  const lines = r.opportunities.slice(0, 3).map((x) => (x.title.length > 58 ? `${x.title.slice(0, 57)}…` : x.title));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#141a24"/><stop offset="1" stop-color="#2a1f2e"/></linearGradient></defs>
<rect width="1200" height="630" fill="url(#g)"/><rect x="40" y="40" width="1120" height="550" rx="28" fill="none" stroke="#f2a65a" stroke-opacity=".35"/>
<text x="80" y="110" fill="#f2a65a" font-family="system-ui,sans-serif" font-size="24" font-weight="700" letter-spacing="4">BRAND X-RAY</text>
<text x="80" y="180" fill="#eef2f7" font-family="system-ui,sans-serif" font-size="56" font-weight="700">${esc(r.brand.name.length > 30 ? `${r.brand.name.slice(0, 29)}…` : r.brand.name)}</text>
<text x="80" y="240" fill="#9aa6b6" font-family="system-ui,sans-serif" font-size="28">${r.opportunities.length} content opportunities · ${r.gaps.length} things missing · ${found}/${r.signals.length} basics in place</text>
${lines.map((l, k) => `<text x="80" y="${320 + k * 60}" fill="#eef2f7" font-family="system-ui,sans-serif" font-size="32">${k + 1}. ${esc(l)}</text>`).join('\n')}
<text x="80" y="550" fill="#9aa6b6" font-family="system-ui,sans-serif" font-size="22">Made with Foundry · free, local AI marketing team</text>
</svg>`;
}
