import { useEffect, useState, type ReactNode } from 'react';
import type { XrayConcept, XrayDto, XrayOpportunity, XrayReport } from '@ovelle/shared';
import { useStore } from '../store';
import { Banner, Btn, Card, Empty, Loading, Progress, Tag, ago, cx } from '../ui';
import { Page, useBrand, useLoad } from '../intel/common';
import { downloadCardPng, xray, type XrayStart } from './api';
import { Ring } from './brand';

const PLATFORMS: XrayStart['platform'][] = ['instagram', 'tiktok', 'linkedin', 'youtube'];
const BASIS: Record<XrayOpportunity['basis'], { label: string; color: string; tip: string }> = {
  site: { label: 'From your site', color: 'var(--teal)', tip: 'Built on something your website actually says (quoted below).' },
  gap: { label: 'Fills a gap', color: 'var(--amber)', tip: 'Built on something your website is missing.' },
  suggestion: { label: 'Suggestion', color: 'var(--steel)', tip: 'A general idea for this kind of brand — not based on a specific line from your site.' },
};

/** The three-field form. Used by the first-run screen and by “Run a new X-Ray”. */
export function XrayForm({ onStarted, initial, big }: { onStarted?: (x: XrayDto) => void; initial?: Partial<XrayStart>; big?: boolean }) {
  const toast = useStore((s) => s.toast); const setTab = useStore((s) => s.setTab);
  const [url, setUrl] = useState(initial?.url ?? ''); const [sells, setSells] = useState(initial?.sells ?? ''); const [platform, setPlatform] = useState<XrayStart['platform']>(initial?.platform ?? 'instagram');
  const [more, setMore] = useState(false); const [name, setName] = useState(initial?.brandName ?? ''); const [rivals, setRivals] = useState((initial?.competitors ?? []).join('\n'));
  const [busy, setBusy] = useState<'run' | 'demo' | null>(null); const [err, setErr] = useState<string | null>(null);
  const ok = url.trim().length >= 4 && sells.trim().length >= 3;
  const go = async () => {
    setBusy('run'); setErr(null);
    try {
      const competitors = rivals.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean).slice(0, 3);
      const x = await xray.start({ url: url.trim(), sells: sells.trim(), platform, ...(name.trim() ? { brandName: name.trim() } : {}), ...(competitors.length ? { competitors } : {}) });
      await useStore.getState().refreshBrands(); useStore.setState({ activeBrandId: x.brandId, intelRev: useStore.getState().intelRev + 1 });
      onStarted ? onStarted(x) : setTab('xray');
    } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
  };
  const demo = async () => {
    setBusy('demo'); setErr(null);
    try { const x = await xray.demo(); await useStore.getState().refreshBrands(); useStore.setState({ activeBrandId: x.brandId, intelRev: useStore.getState().intelRev + 1 }); toast({ kind: 'info', title: 'Demo brand opened', body: 'Juniper Coffee is made up. Enter your own website any time.' }); onStarted ? onStarted(x) : setTab('xray'); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
  };
  return (
    <form className={cx('stack', big && 'xr-form-big')} onSubmit={(e) => { e.preventDefault(); if (ok && !busy) void go(); }}>
      <label className="field"><span>Your website</span><input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="yourbrand.com" autoFocus={big} inputMode="url" autoComplete="url" aria-required /></label>
      <label className="field"><span>What you sell, in a few words</span><input value={sells} onChange={(e) => setSells(e.target.value)} placeholder="e.g. handmade candles for people who love cosy evenings" maxLength={300} aria-required />
        <small>Say who it is for if you can (“… for new parents”). Your team uses this to write for the right people.</small></label>
      <div className="field"><span>Where you post most</span>
        <div className="segmented" role="radiogroup" aria-label="Main platform">{PLATFORMS.map((p) => <button type="button" key={p} role="radio" aria-checked={platform === p} className={platform === p ? 'on' : ''} onClick={() => setPlatform(p)}>{p === 'tiktok' ? 'TikTok' : p === 'linkedin' ? 'LinkedIn' : p === 'youtube' ? 'YouTube' : 'Instagram'}</button>)}</div></div>
      {more ? <div className="row2">
        <label className="field"><span>Brand name (optional)</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Taken from the website if empty" maxLength={80} /></label>
        <label className="field"><span>Competitor websites (optional, up to 3)</span><textarea rows={3} value={rivals} onChange={(e) => setRivals(e.target.value)} placeholder={'rival-one.com\nrival-two.com'} /></label>
      </div> : <button type="button" className="linkbtn" style={{ alignSelf: 'flex-start' }} onClick={() => setMore(true)}>+ Add brand name or competitors</button>}
      {err && <Banner kind="bad">{err}</Banner>}
      <div className="hstack">
        <Btn type="submit" kind="primary" disabled={!ok || !!busy}>{busy === 'run' ? 'Starting…' : 'Run my free Brand X-Ray'}</Btn>
        <Btn kind="ghost" disabled={!!busy} onClick={() => void demo()}>{busy === 'demo' ? 'Opening…' : 'No website handy? See a demo'}</Btn>
      </div>
      <small className="dim">Ovelle reads your public pages the way a visitor would (it respects robots.txt). Nothing is posted anywhere, and it works without an AI key.</small>
    </form>
  );
}

/** Latest X-Ray of the active brand (any status), refreshed by live events and, while running, a gentle poll. */
export function useXray(b: string | null) {
  const list = useLoad(() => (b ? xray.list(b) : Promise.resolve([] as XrayDto[])), [b]);
  const cur = list.data?.[0] ?? null; const running = cur?.status === 'queued' || cur?.status === 'running';
  useEffect(() => { if (!running) return; const t = setInterval(list.reload, 2500); return () => clearInterval(t); }, [running]); // eslint-disable-line react-hooks/exhaustive-deps
  const done = list.data?.find((x) => x.status === 'completed') ?? null;
  return { cur, done, running, loading: list.loading && !list.data, error: list.error, reload: list.reload };
}

const TEAM_STEPS = [{ at: 10, who: 'Noah', what: 'reads your website' }, { at: 50, who: 'Mira', what: 'compares with competitors' }, { at: 60, who: 'Mira', what: 'finds opportunities and hooks' }, { at: 90, who: 'Ava', what: 'checks every claim against your site' }];
export function XrayProgress({ x }: { x: XrayDto }) {
  return (
    <Card title={`X-Raying ${x.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}`} right={<Tag color="var(--cyan)">{x.progress}%</Tag>}>
      <div className="stack">
        <Progress value={x.progress / 100} />
        <p style={{ margin: 0 }} aria-live="polite">{x.stage ?? 'Waiting to start'}…</p>
        <ol className="xr-steps">{TEAM_STEPS.map((s) => <li key={s.who} className={x.progress >= s.at ? 'on' : ''}><b>{s.who}</b> {s.what}</li>)}</ol>
        <small className="dim">Usually under a minute. You can leave this page — it keeps going.</small>
      </div>
    </Card>
  );
}

function briefOfOpp(o: XrayOpportunity, r: XrayReport) { return `${o.title}\n\n${o.idea}\n\nFormat: ${o.format}\nWhy: ${o.why}\nBrand: ${r.brand.name} — ${r.brand.sells}`.slice(0, 3900); }
function briefOfConcept(c: XrayConcept, r: XrayReport) { return `${c.title}: ${c.angle}\n\nOpening line: ${c.hook}\nBeats:\n${c.beats.map((b) => `- ${b}`).join('\n')}\nEnd with: ${c.cta}\nBrand: ${r.brand.name} — ${r.brand.sells}`.slice(0, 3900); }
const copy = async (t: string) => { try { await navigator.clipboard.writeText(t); useStore.getState().toast({ kind: 'success', title: 'Copied' }); } catch { useStore.getState().toast({ kind: 'warn', title: 'Copy is blocked in this browser' }); } };
const Quote = ({ q, url }: { q: string; url?: string }) => <blockquote className="xr-quote">“{q}”{url && <a href={url} target="_blank" rel="noreferrer" className="dim"> — source</a>}</blockquote>;

export function OpportunityCard({ o, r, n }: { o: XrayOpportunity; r: XrayReport; n: number }) {
  const start = useStore((s) => s.startBrief); const b = BASIS[o.basis];
  return (
    <article className="xr-opp">
      <header className="hstack nowrap"><span className="xr-n">{n}</span><h4>{o.title}</h4><span className="spacer" /><Tag color={b.color} title={b.tip}>{b.label}</Tag></header>
      <p>{o.idea}</p>
      <p className="muted"><b>Why:</b> {o.why}</p>
      {o.evidence.slice(0, 2).map((e) => <Quote key={e.quote} q={e.quote} url={e.url} />)}
      <footer className="hstack"><Tag>{o.format}</Tag><span className="spacer" /><Btn small onClick={() => start(briefOfOpp(o, r))}>Create this</Btn></footer>
    </article>
  );
}

/** The full report — laid out like a research document: index on the left, evidence always one click away. */
export function XrayReportView({ x, onRerun }: { x: XrayDto; onRerun?: () => void }) {
  const r = x.report!; const start = useStore((s) => s.startBrief); const [anon, setAnon] = useState(false);
  const found = r.signals.filter((s) => s.found).length; const demo = r.brand.domain.endsWith('.example');
  const [sel, setSel] = useState(() => Math.max(0, r.signals.findIndex((s) => !s.found)));
  const sig = r.signals[sel];
  const okPages = r.pages.filter((p) => p.ok).length;
  // One shared note on every hook is noise; show notes only when they differ.
  const sameWhy = r.hooks.length > 1 && r.hooks.every((h) => h.why === r.hooks[0].why);
  const sections: [string, string][] = [['xr-overview', 'Overview'], ['xr-basics', 'The 11 basics'], ['xr-missing', 'What’s missing'], ['xr-ideas', 'Ideas'], ['xr-hooks', 'Hooks'], ['xr-concepts', 'Concepts'], ['xr-audience', 'Audience & plan'], ...(r.competitors.length ? [['xr-rivals', 'Competitors'] as [string, string]] : []), ['xr-method', 'How it was made']];
  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return (
    <div className="xl">
      <nav className="xl-index" aria-label="Report sections">
        <span className="mono">Contents</span>
        <ol>{sections.map(([id, t], i) => <li key={id}><button onClick={() => jump(id)}><span className="mono">{String(i + 1).padStart(2, '0')}</span>{t}</button></li>)}</ol>
      </nav>
      <div className="xl-body">
        {demo && <Banner kind="warn">This is a <b>demo</b> for a made-up brand. <span className="muted">Run the X-Ray on your own website to get yours.</span></Banner>}

        <section id="xr-overview" className="xl-hero">
          <div className="xl-hero-l">
            <span className="xl-meta">Brand X-Ray · {r.brand.domain} · {ago(r.generatedAt)}</span>
            <h2>{r.brand.name}</h2>
            <p className="xl-summary">{r.positioning.summary}</p>
            <div className="xl-terms">{r.positioning.keyTerms.map((t) => <span key={t}>{t}</span>)}</div>
            <div className="xl-facts">
              <span><i className={r.method === 'model' ? 'c' : 's'} />{r.method === 'model' ? `Ideas written by ${r.model ?? 'an AI model'}` : 'Built-in rules · no AI used'}</span>
              <span><i className="t" />{okPages} page{okPages === 1 ? '' : 's'} read</span>
              <span><i className="a" />{r.signals.length - found} basics missing</span>
            </div>
          </div>
          <div className="xl-hero-r">
            <Ring value={found} total={r.signals.length} size={170} label="basics in place" />
            <div className="xl-share">
              <a className="btn primary small" href={xray.htmlUrl(x.brandId, x.id, anon)} download>Download report</a>
              <Btn small onClick={() => void downloadCardPng(xray.cardUrl(x.brandId, x.id, anon), `xray-${anon ? 'brand' : r.brand.domain}.png`).catch((e) => useStore.getState().toast({ kind: 'error', title: 'Card', body: (e as Error).message }))}>Share card (PNG)</Btn>
              <label className="hstack xl-anon"><input type="checkbox" checked={anon} onChange={(e) => setAnon(e.target.checked)} /> Hide brand name and links</label>
              {onRerun && <button className="linkbtn" onClick={onRerun}>Run a new X-Ray</button>}
            </div>
          </div>
        </section>
        {r.positioning.promises.length > 0 && <div className="xl-promises">{r.positioning.promises.slice(0, 3).map((e) => <figure key={e.quote}><span className="mono">From your site</span><blockquote><mark>“{e.quote}”</mark></blockquote>{e.url && <a href={e.url} target="_blank" rel="noreferrer" className="dim">source ↗</a>}</figure>)}</div>}

        <XlSection id="xr-basics" n={2} title="The 11 basics" sub="What a visitor expects to find. Select one to see the evidence.">
          <div className="xl-matrix">
            <div className="xl-cells" role="listbox" aria-label="Basics">{r.signals.map((s, i) => (
              <button key={s.key} role="option" aria-selected={i === sel} className={cx('xl-cell', s.found ? 'ok' : 'no', i === sel && 'on')} onClick={() => setSel(i)}>
                <span className="xl-dot" aria-hidden /><b>{s.label}</b><small>{s.found ? 'Found' : 'Missing'}</small>
              </button>))}</div>
            {sig && <aside className={cx('xl-evidence', sig.found ? 'ok' : 'no')} aria-live="polite">
              <span className="mono">{sig.found ? 'Found on your site' : 'Not found on the pages read'}</span>
              <h4>{sig.label}</h4>
              <p>{sig.detail}</p>
              {sig.evidence ? <blockquote><mark>“{sig.evidence.quote}”</mark>{sig.evidence.url && <a href={sig.evidence.url} target="_blank" rel="noreferrer" className="dim"> source ↗</a>}</blockquote>
                : <p className="dim">No sentence to quote{sig.found ? '' : ' — that is what makes it a gap'}.</p>}
            </aside>}
          </div>
        </XlSection>

        <XlSection id="xr-missing" n={3} title="What’s missing" sub={r.gaps.length ? `${r.gaps.length} fixes, most useful first.` : undefined}>
          {r.gaps.length ? <ol className="xl-gaps">{r.gaps.map((g) => <li key={g.title}><div><b>{g.title}</b><p className="muted">{g.detail}</p></div><p className="xl-fix"><span className="mono">Fix</span>{g.fix}</p></li>)}</ol> : <p className="muted">Nothing obvious is missing from the pages read.</p>}
        </XlSection>

        <XlSection id="xr-ideas" n={4} title={`${r.opportunities.length} ideas worth posting`} sub="Each idea names its source: a line from your site, a gap, or a suggestion.">
          <div className="xr-grid">{r.opportunities.map((o, i) => <OpportunityCard key={o.title} o={o} r={r} n={i + 1} />)}</div>
        </XlSection>

        <XlSection id="xr-hooks" n={5} title="10 hooks" right={<Btn small kind="ghost" onClick={() => void copy(r.hooks.map((h) => h.text).join('\n'))}>Copy all</Btn>}>
          <ol className="xr-hooks">{r.hooks.map((h) => <li key={h.text}><div><b>{h.text}</b>{!sameWhy && <small className="dim">{h.why}</small>}</div><Btn small kind="ghost" onClick={() => void copy(h.text)}>Copy</Btn></li>)}</ol>
        </XlSection>

        <XlSection id="xr-concepts" n={6} title="3 ready-to-make concepts">
          <div className="xr-grid three">{r.concepts.map((c) => (
            <article className="xr-opp" key={c.title}>
              <header><h4>{c.title}</h4></header><p className="muted">{c.angle}</p><p><b>Open with:</b> “{c.hook}”</p>
              <ol className="xr-beats">{c.beats.map((b) => <li key={b}>{b}</li>)}</ol><p><b>End with:</b> {c.cta}</p>
              <footer className="hstack"><span className="spacer" /><Btn small onClick={() => start(briefOfConcept(c, r))}>Create this</Btn></footer>
            </article>))}</div>
        </XlSection>

        <XlSection id="xr-audience" n={7} title="Who to talk to, and your next 7 days">
          <div className="row2">
            <ul className="xr-list">{r.audienceAngles.map((a) => <li key={a.segment}><b>{a.segment}</b><p>{a.angle}</p><p className="dim">{a.why}</p></li>)}</ul>
            <ol className="xr-plan">{r.plan.map((d) => <li key={d.day}><span className="xr-day">{d.day}</span><div><b>{d.idea}</b><small className="muted">{d.format} · “{d.hook}”</small></div></li>)}</ol>
          </div>
        </XlSection>

        {r.competitors.length > 0 && <XlSection id="xr-rivals" n={8} title="Compared with competitors">
          <div className="xr-grid">{r.competitors.map((c) => <article className="xr-opp" key={c.url}><header><h4>{c.domain}</h4></header>
            {!c.ok ? <p className="muted">Couldn’t read it: {c.error}</p> : <>
              {c.keyTerms.length > 0 && <div className="pills">{c.keyTerms.map((t) => <Tag key={t}>{t}</Tag>)}</div>}
              <p><b>They have, you don’t:</b> {c.theyDo.length ? c.theyDo.join(', ') : 'nothing from the checklist'}</p>
              <p><b>You have, they don’t:</b> {c.youDo.length ? c.youDo.join(', ') : 'nothing from the checklist'}</p></>}
          </article>)}</div>
        </XlSection>}

        <XlSection id="xr-method" n={sections.length} title="How this was made">
          <ul className="xr-list">{r.caveats.map((c) => <li key={c} className="muted">{c}</li>)}</ul>
          <details><summary className="muted">Pages read ({r.pages.length})</summary><ul className="xr-list">{r.pages.map((p) => <li key={p.url}><span className="mono">{p.url}</span>{!p.ok && <span className="dim"> — not read: {p.error}</span>}</li>)}</ul></details>
        </XlSection>
      </div>
    </div>
  );
}

function XlSection({ id, n, title, sub, right, children }: { id: string; n: number; title: string; sub?: string; right?: ReactNode; children: ReactNode }) {
  return <section id={id} className="xl-sec"><header><span className="mono">{String(n).padStart(2, '0')}</span><div><h3>{title}</h3>{sub && <p className="muted">{sub}</p>}</div>{right && <div className="xl-sec-r">{right}</div>}</header>{children}</section>;
}

function Section({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) { return <section className="stack sm"><div><h3 style={{ margin: 0 }}>{title}</h3>{sub && <p className="muted" style={{ margin: '4px 0 0' }}>{sub}</p>}</div>{children}</section>; }

export function XrayView() {
  const b = useBrand(); const brand = useStore((s) => s.brands.find((x) => x.id === b)); const x = useXray(b); const [form, setForm] = useState(false);
  const cur = x.cur; const show = form ? 'form' : !cur ? 'form' : x.running ? 'progress' : cur.status === 'failed' ? 'failed' : 'report';
  return (
    <Page title="Brand X-Ray" sub="Reads your website and reports what is missing, what to post and why, quoting the site.">
      {x.loading ? <Loading /> : x.error ? <Banner kind="bad">{x.error}</Banner>
        : show === 'form' ? <Card title={cur ? 'Run a new X-Ray' : 'Start here'}><XrayForm initial={brand ? { url: brand.domain ?? '', sells: cur?.input.sells ?? brand.description ?? '', platform: cur?.input.platform } : undefined} onStarted={() => { setForm(false); x.reload(); }} />{cur && <div style={{ marginTop: 12 }}><Btn small kind="ghost" onClick={() => setForm(false)}>Back to the report</Btn></div>}</Card>
        : show === 'progress' ? <XrayProgress x={cur!} />
        : show === 'failed' ? <div className="stack"><Banner kind="bad" action={<Btn small onClick={() => setForm(true)}>Try again</Btn>}><b>The X-Ray couldn’t finish.</b> {cur!.error}</Banner>{x.done && x.done.report && <XrayReportView x={x.done} onRerun={() => setForm(true)} />}</div>
        : <XrayReportView x={cur!} onRerun={() => setForm(true)} />}
    </Page>
  );
}

type IdeaFilter = 'all' | XrayOpportunity['basis'];
/** How ideas get made, shown under the empty Ideas page so it says what happens next. */
function IdeaSteps() {
  const steps = [
    ['Noah reads your site', 'Your pages, your products and what people say about them, with a source kept for every fact.'],
    ['Mira pitches ideas', 'Each idea says where it came from: your site, a gap in your market, or a suggestion.'],
    ['You choose what to make', 'Open an idea, check its evidence and send it to Create. Nothing is filmed until you approve.'],
  ];
  return <ol className="idea-steps" aria-label="How ideas get made">{steps.map(([t, d], i) => <li key={t}><span className="n">{i + 1}</span><b>{t}</b><p>{d}</p></li>)}</ol>;
}
/** Ideas: a gallery of the latest X-Ray's ideas. Every tile says where it came from; open one to see the evidence and send it to Create. */
export function OpportunitiesView() {
  const b = useBrand(); const x = useXray(b); const setTab = useStore((s) => s.setTab); const start = useStore((s) => s.startBrief);
  const r = x.done?.report ?? null;
  const [f, setF] = useState<IdeaFilter>('all'); const [q, setQ] = useState(''); const [open, setOpen] = useState<number | null>(null);
  useEffect(() => { if (open === null) return; const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [open]);
  if (x.loading) return <Page title="Ideas"><Loading /></Page>;
  if (!r) return <Page title="Ideas" sub="Ideas come from the Brand X-Ray."><Card><Empty title={x.running ? 'The first X-Ray is running' : 'No ideas yet'} action={<Btn kind="primary" onClick={() => setTab('xray')}>{x.running ? 'Open X-Ray' : 'Run X-Ray'}</Btn>}>Run a Brand X-Ray to get ideas. It takes about a minute.</Empty></Card><IdeaSteps /></Page>;
  const ops = r.opportunities.map((o, i) => ({ o, i }));
  const count = (k: IdeaFilter) => (k === 'all' ? ops.length : ops.filter(({ o }) => o.basis === k).length);
  const shown = ops.filter(({ o }) => (f === 'all' || o.basis === f) && (!q.trim() || `${o.title} ${o.idea} ${o.format}`.toLowerCase().includes(q.trim().toLowerCase())));
  const cur = open !== null ? r.opportunities[open] : null;
  return (
    <div className="view"><div className="view-inner ig">
      <header className="ig-head">
        <div><h1>Ideas</h1><p>From the Brand X-Ray of {r.brand.name}, {ago(r.generatedAt)}. Open an idea to see the evidence behind it.</p></div>
        <input className="ig-search" type="search" placeholder="Search ideas…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search ideas" />
      </header>
      <div className="ig-filters" role="tablist" aria-label="Filter ideas">{(['all', 'site', 'gap', 'suggestion'] as IdeaFilter[]).map((k) => (
        <button key={k} role="tab" aria-selected={f === k} className={cx(f === k && 'on', k !== 'all' && `b-${k}`)} onClick={() => setF(k)}>{k === 'all' ? 'All' : BASIS[k].label}<span>{count(k)}</span></button>))}</div>
      {shown.length === 0 ? <p className="hm-note">No ideas match. <button className="linkbtn" onClick={() => { setF('all'); setQ(''); }}>Clear filters</button></p> :
        <div className="ig-grid">{shown.map(({ o, i }) => (
          <article key={o.title} className={`ig-tile b-${o.basis}`}>
            <header className="ig-t-h"><span className="ig-basis">{BASIS[o.basis].label}</span><span className="ig-fmt">{o.format}</span></header>
            <h3><button className="ig-open" onClick={() => setOpen(i)}>{o.title}</button></h3>
            <p className="ig-idea">{o.idea}</p>
            {o.evidence[0] && <blockquote className="ig-quote">“{o.evidence[0].quote}”</blockquote>}
            <p className="ig-why">{o.why}</p>
            <footer><button className="linkbtn" onClick={() => setOpen(i)} aria-label={`Details: ${o.title}`}>Details</button><Btn small onClick={() => start(briefOfOpp(o, r))} aria-label={`Create: ${o.title}`}>Create this</Btn></footer>
          </article>))}</div>}

      <section className="ig-concepts">
        <div className="hm-sec-h"><h2>Ready-to-make concepts</h2><button className="linkbtn" onClick={() => setTab('xray')}>Open the X-Ray</button></div>
        <div className="ig-clist">{r.concepts.map((c, k) => (
          <article key={c.title} className="ig-concept">
            <span className="ig-n">{String.fromCharCode(65 + k)}</span>
            <div><h3>{c.title}</h3><p className="muted">{c.angle}</p><p className="ig-hook">“{c.hook}”</p>
              <ol className="xr-beats">{c.beats.map((bt) => <li key={bt}>{bt}</li>)}</ol></div>
            <Btn small onClick={() => start(briefOfConcept(c, r))}>Create this</Btn>
          </article>))}</div>
      </section>

      {cur && <>
        <div className="ig-scrim" onClick={() => setOpen(null)} />
        <aside className={`ig-drawer b-${cur.basis}`} role="dialog" aria-modal="true" aria-label={cur.title}>
          <header><span className="ig-basis mono">{BASIS[cur.basis].label}</span><button className="iconbtn" onClick={() => setOpen(null)} aria-label="Close">✕</button></header>
          <h2>{cur.title}</h2>
          <p className="ig-d-idea">{cur.idea}</p>
          <dl className="ig-dl"><dt>Why it matters</dt><dd>{cur.why}</dd><dt>Format</dt><dd>{cur.format}</dd><dt>Where it came from</dt><dd>{BASIS[cur.basis].tip}</dd></dl>
          {cur.evidence.length > 0 && <div className="ig-ev"><span className="mono">Evidence from your site</span>{cur.evidence.map((e) => <blockquote key={e.quote}><mark>“{e.quote}”</mark>{e.url && <a href={e.url} target="_blank" rel="noreferrer" className="dim"> source ↗</a>}</blockquote>)}</div>}
          <footer><Btn kind="primary" onClick={() => { setOpen(null); start(briefOfOpp(cur, r)); }}>Create this</Btn><Btn kind="ghost" onClick={() => void copy(`${cur.title}\n${cur.idea}`)}>Copy</Btn></footer>
        </aside>
      </>}
    </div></div>
  );
}
