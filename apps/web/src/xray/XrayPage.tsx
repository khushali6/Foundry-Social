import { useEffect, useState, type ReactNode } from 'react';
import type { XrayConcept, XrayDto, XrayOpportunity, XrayReport } from '@foundry/shared';
import { useStore } from '../store';
import { Banner, Btn, Card, Empty, Loading, Progress, Tag, ago, cx } from '../ui';
import { Page, useBrand, useLoad } from '../intel/common';
import { downloadCardPng, xray, type XrayStart } from './api';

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
      <small className="dim">Foundry reads your public pages the way a visitor would (it respects robots.txt). Nothing is posted anywhere. No account, no key, no cost.</small>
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

const TEAM_STEPS = [{ at: 10, who: 'Noah', what: 'reads your website' }, { at: 50, who: 'Nia', what: 'compares with competitors' }, { at: 60, who: 'Bobo', what: 'finds opportunities and hooks' }, { at: 90, who: 'Ava', what: 'checks every claim against your site' }];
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
      <footer className="hstack"><Tag>{o.format}</Tag><span className="spacer" /><Btn small kind="primary" onClick={() => start(briefOfOpp(o, r))}>Create this</Btn></footer>
    </article>
  );
}

/** The full report. */
export function XrayReportView({ x, onRerun }: { x: XrayDto; onRerun?: () => void }) {
  const r = x.report!; const start = useStore((s) => s.startBrief); const [anon, setAnon] = useState(false);
  const found = r.signals.filter((s) => s.found).length; const demo = r.brand.domain.endsWith('.example');
  return (
    <div className="stack lg">
      {demo && <Banner kind="warn">This is a <b>demo</b> for a made-up brand. <span className="muted">Run the X-Ray on your own website to get yours.</span></Banner>}
      <Card>
        <div className="xr-hero">
          <div className="stack sm">
            <span className="eyebrow">Brand X-Ray · {r.brand.domain} · {ago(r.generatedAt)}</span>
            <h3 className="xr-title">{r.brand.name}</h3>
            <p className="xr-summary">{r.positioning.summary}</p>
            <div className="pills">{r.positioning.keyTerms.map((t) => <Tag key={t}>{t}</Tag>)}</div>
          </div>
          <div className="xr-score" aria-label={`${found} of ${r.signals.length} basics in place`}><b>{found}<span>/{r.signals.length}</span></b><small>basics in place</small></div>
        </div>
        <div className="hstack" style={{ marginTop: 12 }}>
          <Tag color={r.method === 'model' ? 'var(--cyan)' : 'var(--steel)'} title={r.method === 'model' ? 'An AI model wrote the ideas from the same evidence. Every “From your site” idea cites a real line from your website.' : 'Written by Foundry’s built-in rules — no AI model was used.'}>
            {r.method === 'model' ? `Ideas written by ${r.model ?? 'an AI model'}` : 'Built-in rules · no AI used'}</Tag>
          <Tag>{r.pages.filter((p) => p.ok).length} page{r.pages.filter((p) => p.ok).length === 1 ? '' : 's'} read</Tag>
        </div>
      </Card>

      <Card title="Share it" right={<label className="hstack" style={{ fontSize: 13 }}><input type="checkbox" checked={anon} onChange={(e) => setAnon(e.target.checked)} /> Hide brand name and links</label>}>
        <div className="hstack">
          <a className="btn primary small" href={xray.htmlUrl(x.brandId, x.id, anon)} download>Download report (HTML)</a>
          <Btn small onClick={() => void downloadCardPng(xray.cardUrl(x.brandId, x.id, anon), `xray-${anon ? 'brand' : r.brand.domain}.png`).catch((e) => useStore.getState().toast({ kind: 'error', title: 'Card', body: (e as Error).message }))}>Download share card (PNG)</Btn>
          {onRerun && <Btn small kind="ghost" onClick={onRerun}>Run a new X-Ray</Btn>}
        </div>
        <small className="dim" style={{ display: 'block', marginTop: 8 }}>The files are made on your computer and nothing is uploaded. You decide where to send them.</small>
      </Card>

      <Section title="5 opportunities" sub="Things worth posting, each tied to what your site says or is missing.">
        <div className="xr-grid">{r.opportunities.map((o, i) => <OpportunityCard key={o.title} o={o} r={r} n={i + 1} />)}</div>
      </Section>

      <div className="row2">
        <Card title="What’s missing" right={<Tag color="var(--amber)">{r.gaps.length}</Tag>}>
          {r.gaps.length ? <ul className="xr-list">{r.gaps.map((g) => <li key={g.title}><b>{g.title}</b><p className="muted">{g.detail}</p><p><b>Fix:</b> {g.fix}</p></li>)}</ul> : <p className="muted" style={{ margin: 0 }}>Nothing obvious is missing from the pages read.</p>}
        </Card>
        <Card title="The basics">
          <ul className="xr-checks">{r.signals.map((s) => <li key={s.key} className={s.found ? 'ok' : 'no'}><span aria-hidden>{s.found ? '✓' : '✗'}</span><div><b>{s.label}</b><p className="muted">{s.detail}</p>{s.evidence && <Quote q={s.evidence.quote} url={s.evidence.url} />}</div></li>)}</ul>
        </Card>
      </div>

      <Card title="10 hooks" right={<Btn small kind="ghost" onClick={() => void copy(r.hooks.map((h) => h.text).join('\n'))}>Copy all</Btn>}>
        <ol className="xr-hooks">{r.hooks.map((h) => <li key={h.text}><div><b>{h.text}</b><small className="dim">{h.why}</small></div><Btn small kind="ghost" onClick={() => void copy(h.text)}>Copy</Btn></li>)}</ol>
      </Card>

      <Section title="3 ready-to-make concepts">
        <div className="xr-grid three">{r.concepts.map((c) => (
          <article className="xr-opp" key={c.title}>
            <header><h4>{c.title}</h4></header><p className="muted">{c.angle}</p><p><b>Open with:</b> “{c.hook}”</p>
            <ol className="xr-beats">{c.beats.map((b) => <li key={b}>{b}</li>)}</ol><p><b>End with:</b> {c.cta}</p>
            <footer className="hstack"><span className="spacer" /><Btn small kind="primary" onClick={() => start(briefOfConcept(c, r))}>Create this</Btn></footer>
          </article>))}</div>
      </Section>

      <div className="row2">
        <Card title="Who to talk to">
          <ul className="xr-list">{r.audienceAngles.map((a) => <li key={a.segment}><b>{a.segment}</b><p>{a.angle}</p><p className="dim">{a.why}</p></li>)}</ul>
        </Card>
        <Card title="Your next 7 days">
          <ol className="xr-plan">{r.plan.map((d) => <li key={d.day}><span className="xr-day">{d.day}</span><div><b>{d.idea}</b><small className="muted">{d.format} · “{d.hook}”</small></div></li>)}</ol>
        </Card>
      </div>

      {r.competitors.length > 0 && <Card title="Compared with competitors">
        <div className="xr-grid">{r.competitors.map((c) => <article className="xr-opp" key={c.url}><header><h4>{c.domain}</h4></header>
          {!c.ok ? <p className="muted">Couldn’t read it: {c.error}</p> : <>
            {c.keyTerms.length > 0 && <div className="pills">{c.keyTerms.map((t) => <Tag key={t}>{t}</Tag>)}</div>}
            <p><b>They have, you don’t:</b> {c.theyDo.length ? c.theyDo.join(', ') : 'nothing from the checklist'}</p>
            <p><b>You have, they don’t:</b> {c.youDo.length ? c.youDo.join(', ') : 'nothing from the checklist'}</p></>}
        </article>)}</div>
      </Card>}

      <Card title="How this was made">
        <ul className="xr-list">{r.caveats.map((c) => <li key={c} className="muted">{c}</li>)}</ul>
        <details><summary className="muted">Pages read ({r.pages.length})</summary><ul className="xr-list">{r.pages.map((p) => <li key={p.url}><span className="mono">{p.url}</span>{!p.ok && <span className="dim"> — not read: {p.error}</span>}</li>)}</ul></details>
      </Card>
    </div>
  );
}

function Section({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) { return <section className="stack sm"><div><h3 style={{ margin: 0 }}>{title}</h3>{sub && <p className="muted" style={{ margin: '4px 0 0' }}>{sub}</p>}</div>{children}</section>; }

export function XrayView() {
  const b = useBrand(); const brand = useStore((s) => s.brands.find((x) => x.id === b)); const x = useXray(b); const [form, setForm] = useState(false);
  const cur = x.cur; const show = form ? 'form' : !cur ? 'form' : x.running ? 'progress' : cur.status === 'failed' ? 'failed' : 'report';
  return (
    <Page eyebrow="Free · no keys" title="Brand X-Ray" sub="Your team reads your website and shows what your brand is missing, what to post, and why — grounded in what your site actually says.">
      {x.loading ? <Loading /> : x.error ? <Banner kind="bad">{x.error}</Banner>
        : show === 'form' ? <Card title={cur ? 'Run a new X-Ray' : 'Start here'}><XrayForm initial={brand ? { url: brand.domain ?? '', sells: cur?.input.sells ?? brand.description ?? '', platform: cur?.input.platform } : undefined} onStarted={() => { setForm(false); x.reload(); }} />{cur && <div style={{ marginTop: 12 }}><Btn small kind="ghost" onClick={() => setForm(false)}>Back to the report</Btn></div>}</Card>
        : show === 'progress' ? <XrayProgress x={cur!} />
        : show === 'failed' ? <div className="stack"><Banner kind="bad" action={<Btn small onClick={() => setForm(true)}>Try again</Btn>}><b>The X-Ray couldn’t finish.</b> {cur!.error}</Banner>{x.done && x.done.report && <XrayReportView x={x.done} onRerun={() => setForm(true)} />}</div>
        : <XrayReportView x={cur!} onRerun={() => setForm(true)} />}
    </Page>
  );
}

/** Opportunities: the latest X-Ray's ideas, ready to turn into projects. */
export function OpportunitiesView() {
  const b = useBrand(); const x = useXray(b); const setTab = useStore((s) => s.setTab); const start = useStore((s) => s.startBrief);
  const r = x.done?.report ?? null;
  return (
    <Page title="Opportunities" sub="What your team thinks is worth making next. Each one says where it came from. “Create this” hands it to the studio as a brief.">
      {x.loading ? <Loading /> : !r ? <Card><Empty title={x.running ? 'Your first X-Ray is running' : 'No opportunities yet'} action={<Btn kind="primary" onClick={() => setTab('xray')}>{x.running ? 'Watch it' : 'Run a free Brand X-Ray'}</Btn>}>Opportunities come from your Brand X-Ray. It takes about a minute.</Empty></Card> : <div className="stack lg">
        <div className="xr-grid">{r.opportunities.map((o, i) => <OpportunityCard key={o.title} o={o} r={r} n={i + 1} />)}</div>
        <Card title="Ready-to-make concepts"><div className="xr-grid three">{r.concepts.map((c) => <article className="xr-opp" key={c.title}><header><h4>{c.title}</h4></header><p className="muted">{c.angle}</p><p>“{c.hook}”</p><footer className="hstack"><span className="spacer" /><Btn small kind="primary" onClick={() => start(briefOfConcept(c, r))}>Create this</Btn></footer></article>)}</div></Card>
        <small className="dim">From the X-Ray of {ago(r.generatedAt)}. <button className="linkbtn" onClick={() => setTab('xray')}>Open the full X-Ray</button></small>
      </div>}
    </Page>
  );
}
