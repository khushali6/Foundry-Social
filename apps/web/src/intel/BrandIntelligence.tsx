import { useMemo, useState } from 'react';
import type { FactDto } from '@foundry/shared';
import { useStore } from '../store';
import { Banner, Btn, Card, DataTable, Empty, Loading, SearchInput, Tag, ago } from '../ui';
import { intel } from './api';
import { ClaimTag, Conf, Download, NeedBrand, Page, host, pct, useBrand, useLoad } from './common';
import { FactDrawer, SourceDrawer } from './ResearchCenter';

export function IntelView() { const b = useBrand(); return b ? <Inner b={b} /> : <Page title="Brand Intelligence" sub="What Foundry knows about a brand, with the evidence behind every claim."><NeedBrand /></Page>; }

/** Editorial brand profile: identity first, then the substance of the brand, each claim traceable to its evidence. */
function Inner({ b }: { b: string }) {
  const rev = useStore((s) => s.intelRev); const brand = useStore((s) => s.brands.find((x) => x.id === b)); const setTab = useStore((s) => s.setTab); const seed = useStore((s) => s.seed);
  const st = useLoad(() => intel.status(b), [b]); const facts = useLoad(() => intel.facts(b, { status: 'grounded' }), [b, rev]); const aud = useLoad(() => intel.audience(b), [b, rev]); const comp = useLoad(() => intel.competitors(b), [b, rev]);
  const [fact, setFact] = useState<FactDto | null>(null); const [src, setSrc] = useState<string | null>(null);
  const [q, setQ] = useState(seed?.page === 'intel' ? seed.q : ''); const [type, setType] = useState('');
  const all = facts.data ?? []; const run = st.data?.latestRun; const cov = run?.coverage;
  const by = (pred: (f: FactDto) => boolean, n = 6) => all.filter(pred).slice(0, n);
  const positioning = by((f) => f.claimType !== 'stated' && (f.predicate === 'positioning' || (f.predicate === 'describes' && f.subject === brand?.name)), 4);
  const pillars = by((f) => ['values', 'marketing', 'history'].includes(f.predicate) && f.claimType !== 'hypothesis', 6);
  const products = useMemo(() => { const m = new Map<string, FactDto | null>(); for (const p of brand?.products ?? []) m.set(p, null); for (const f of all.filter((x) => x.predicate === 'offers_product' && x.object.length <= 60 && x.claimType !== 'stated')) { if (!m.has(f.object)) m.set(f.object, f); } return [...m.entries()].slice(0, 12); }, [all, brand]);
  const filtered = all.filter((f) => (!type || f.claimType === type) && (!q || f.statement.toLowerCase().includes(q.toLowerCase())));
  if (!brand) return <Page title="Brand Intelligence"><Loading /></Page>;
  const initials = brand.name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  const FactList = ({ rows, empty }: { rows: FactDto[]; empty: string }) => rows.length ? <div>{rows.map((f) => <div className="fact" key={f.id}><div className="hstack nowrap" style={{ alignItems: 'flex-start', gap: 12 }}><div style={{ flex: 1 }} className="fact-s">{f.statement}</div><ClaimTag t={f.claimType} /><button className="linkbtn" onClick={() => setFact(f)}>Evidence</button></div></div>)}</div> : <p className="muted">{empty}</p>;
  return (
    <Page title={brand.name} eyebrow="Brand Intelligence" sub={brand.description ?? 'Positioning, audience, voice and evidence collected for this brand.'}
      right={<><Btn onClick={() => setTab('brands')}>Edit profile</Btn><Btn kind="primary" icon="search" onClick={() => setTab('research')}>Research</Btn></>}>
      <div className="identity">
        <div className="logo-tile" aria-hidden>{initials}</div>
        <dl className="idgrid">
          <div><dt>Official website</dt><dd>{brand.domain ? <a href={`https://${brand.domain}`} target="_blank" rel="noreferrer noopener">{brand.domain}</a> : <span className="dim">Not set</span>}</dd></div>
          <div><dt>Category</dt><dd>{brand.category ?? brand.industry ?? <span className="dim">Not set</span>}</dd></div>
          <div><dt>Region</dt><dd>{brand.geography ?? <span className="dim">Not set</span>}</dd></div>
          <div><dt>Research freshness</dt><dd>{run ? ago(run.endedAt ?? run.createdAt) : <span className="dim">Never researched</span>}</dd></div>
          <div><dt>Data coverage</dt><dd>{cov ? <span className="hstack" style={{ gap: 8 }}>{pct(cov.score)} <Tag color={cov.verdict === 'sufficient' ? '#5fc9b8' : cov.verdict === 'partial' ? '#e3b45f' : '#e57f78'}>{cov.verdict}</Tag></span> : <span className="dim">—</span>}</dd></div>
          <div><dt>Grounded facts</dt><dd>{st.data?.facts.grounded ?? 0}</dd></div>
        </dl>
      </div>
      {cov?.verdict === 'insufficient' && <div style={{ marginTop: 16 }}><Banner kind="bad">The last research run found no usable evidence, so this profile only reflects what was entered by hand. Open the Research Center for the reasons.</Banner></div>}
      {!run && <div style={{ marginTop: 16 }}><Banner action={<Btn small kind="primary" onClick={() => setTab('research')}>Run research</Btn>}>This brand has not been researched yet. Fields below show only what you entered.</Banner></div>}

      <div className="editorial">
        <section><h3>Positioning</h3>{brand.positioning ? <p className="lead">{brand.positioning}<ClaimTag t="stated" /></p> : null}<FactList rows={positioning} empty={brand.positioning ? '' : 'No positioning statement yet. Add one in the brand profile, or run research to find how the brand describes itself.'} /></section>
        <section><h3>Products</h3>{products.length ? <div className="chips">{products.map(([name, f]) => <button key={name} className="chipbtn" onClick={() => f && setFact(f)} disabled={!f} title={f ? 'Show evidence' : 'Entered in the brand profile'}>{name}</button>)}</div> : <p className="muted">No products recorded.</p>}</section>
        <section><h3>Target audiences</h3>{brand.audience && <p className="lead">{brand.audience}<ClaimTag t="stated" /></p>}{(aud.data ?? []).filter((i) => i.claimType !== 'stated').slice(0, 4).map((i) => <div className="fact" key={i.id}><div className="hstack nowrap" style={{ alignItems: 'flex-start', gap: 12 }}><div style={{ flex: 1 }} className="fact-s">{i.statement}{i.sampleSize ? <span className="dim"> · n={i.sampleSize}</span> : null}</div><ClaimTag t={i.claimType} /></div></div>)}{!brand.audience && !(aud.data ?? []).length && <p className="muted">No audience information yet.</p>}<div style={{ marginTop: 8 }}><button className="linkbtn" onClick={() => setTab('audience')}>Open Audience</button></div></section>
        <section><h3>Brand voice</h3>{brand.tone ? <p className="lead">{brand.tone}<ClaimTag t="stated" /></p> : <p className="muted">No tone of voice defined.</p>}{brand.restrictions && <p className="muted" style={{ marginTop: 8 }}><b>Restrictions:</b> {brand.restrictions}</p>}</section>
        <section><h3>Messaging pillars</h3><FactList rows={pillars} empty="No messaging pillars found. They are extracted from the brand's own website and campaigns." /></section>
        <section><h3>Values</h3>{brand.values ? <div className="chips">{brand.values.split(/[,;\n]/).map((v) => v.trim()).filter(Boolean).map((v) => <span key={v} className="chipbtn static">{v}</span>)}</div> : <p className="muted">No values defined.</p>}</section>
        <section><h3>Competitors</h3>{(comp.data ?? []).length ? <ul className="plain">{(comp.data ?? []).map((c) => <li key={c.id}><b style={{ fontWeight: 600 }}>{c.name}</b> {c.domain && <span className="dim mono">{c.domain}</span>} <Tag color={c.status === 'confirmed' ? '#5fc9b8' : c.status === 'suggested' ? '#e3b45f' : '#8a99ab'}>{c.status}</Tag>{c.rationale && <span className="muted"> — {c.rationale}</span>}</li>)}</ul> : <p className="muted">No competitors yet.</p>}<div style={{ marginTop: 8 }}><button className="linkbtn" onClick={() => setTab('competitors')}>Open Competitors</button></div></section>
      </div>

      <section className="section"><div className="section-h"><div><h3>Evidence</h3><p>Every grounded fact, with the quote it rests on. {all.length} total.</p></div><Download href={intel.exportUrl(b, 'facts')}>Export CSV</Download></div>
        <div className="toolbar"><SearchInput value={q} onChange={setQ} placeholder="Search evidence…" label="Search evidence" /><select value={type} onChange={(e) => setType(e.target.value)} aria-label="Claim type"><option value="">All claim types</option>{['stated', 'observed', 'interpretation', 'hypothesis'].map((x) => <option key={x}>{x}</option>)}</select></div>
        {facts.loading && !facts.data ? <Loading /> : <DataTable label="Evidence" rows={filtered} rowKey={(f) => f.id} onRow={setFact} pageSize={10} empty={<Empty compact title="No evidence yet">Facts appear here after research collects and verifies sources.</Empty>} cols={[
          { key: 's', header: 'Claim', sort: (a, c) => a.statement.localeCompare(c.statement), render: (f) => <div style={{ maxWidth: 620 }}>{f.statement}</div> }, { key: 't', header: 'Type', sort: (a, c) => a.claimType.localeCompare(c.claimType), render: (f) => <ClaimTag t={f.claimType} /> },
          { key: 'src', header: 'Source', render: (f) => <span className="muted">{f.evidence[0] ? host(f.evidence[0].sourceUrl) : '—'}</span> }, { key: 'c', header: 'Confidence', sort: (a, c) => a.confidence - c.confidence, render: (f) => <Conf v={f.confidence} w={50} /> }]} />}
      </section>
      {fact && <FactDrawer b={b} f={fact} onClose={() => setFact(null)} onOpenSource={(id) => { setFact(null); setSrc(id); }} onRejected={() => { setFact(null); facts.reload(); }} />}
      {src && <SourceDrawer b={b} id={src} onClose={() => setSrc(null)} />}
    </Page>
  );
}
