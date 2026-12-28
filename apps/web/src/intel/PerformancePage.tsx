import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { BarList, C, LineChart } from '../charts';
import { Banner, Btn, Card, DataTable, Drawer, Empty, Loading, Section, Tag, fmtDate } from '../ui';
import { intel, type PerfFilters } from './api';
import { PacingSection, WatchTimeSection } from './growth';
import { ClaimTag, Download, NeedBrand, Page, PLATFORMS, num, useAct, useBrand, useLoad } from './common';

const METRICS: { key: string; label: string; help: string }[] = [
  { key: 'reach', label: 'Reach', help: 'Unique accounts that saw the content. Reported by some platforms only.' }, { key: 'impressions', label: 'Impressions', help: 'Total times the content was shown, including repeats.' },
  { key: 'views', label: 'Views', help: 'Times a video or post was viewed. Definitions differ by platform.' }, { key: 'engagement', label: 'Engagement', help: 'Likes + comments + shares + saves.' },
  { key: 'shares', label: 'Shares', help: 'Times the content was shared or reposted.' }, { key: 'saves', label: 'Saves', help: 'Times the content was bookmarked.' }, { key: 'comments', label: 'Comments', help: 'Comments left on the content.' }];
const eng = (m: Record<string, number>) => (m.likes ?? 0) + (m.comments ?? 0) + (m.shares ?? 0) + (m.saves ?? 0) + (m.reposts ?? 0);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const wk = (s: string) => new Date(s).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

export function PerformanceView() { const b = useBrand(); return b ? <Inner b={b} /> : <Page title="Growth & Learnings" sub="Measured results from your authorized accounts."><NeedBrand what="performance" /></Page>; }

function Inner({ b }: { b: string }) {
  const rev = useStore((s) => s.intelRev); const setTab = useStore((s) => s.setTab); const { run } = useAct();
  const [f, setF] = useState<{ from: string; to: string; platform: string; campaignId: string }>({ from: '', to: '', platform: '', campaignId: '' }); const [metric, setMetric] = useState('views'); const [open, setOpen] = useState<string | null>(null);
  const filt: PerfFilters = { from: f.from || undefined, to: f.to || undefined, platform: f.platform || undefined, campaignId: f.campaignId || undefined }; const key = JSON.stringify(filt);
  const camps = useLoad(() => intel.campaigns(b), [b, rev]); const sum = useLoad(() => intel.performance(b, filt), [b, key, rev]); const ser = useLoad(() => intel.perfSeries(b, filt), [b, key, rev]); const learn = useLoad(() => intel.learnings(b), [b, rev]); const cm = useLoad(() => intel.commentSummary(b), [b, rev]);
  const [sortS, setSortS] = useState({ sort: 'index', order: 'desc' }); const [page, setPage] = useState(1);
  const items = useLoad(() => intel.content(b, { ...filt, sort: sortS.sort, order: sortS.order, page, pageSize: 10 }), [b, key, sortS.sort, sortS.order, page, rev]);
  const plats = (sum.data?.byPlatform ?? []).map((p) => p.key); const perPlat = useLoad(() => Promise.all(plats.map((p) => intel.performance(b, { ...filt, platform: p }).then((r) => ({ p, r })))), [b, key, plats.join(','), rev]);
  const campIds = (sum.data?.byCampaign ?? []).map((c) => c.key); const s = sum.data;
  const quick = (days: number | null) => setF({ ...f, from: days ? iso(new Date(Date.now() - days * 86400_000)) : '', to: '' });
  const points = useMemo(() => (ser.data ?? []).map((w) => ({ x: w.week, y: metric === 'engagement' ? eng(w as unknown as Record<string, number>) : metric === 'posts' ? (w.posts as number) : ((w[metric] as number | undefined) ?? null) })), [ser.data, metric]);
  const figs = (k: string) => k === 'engagement' ? { v: s ? eng(s.totals) : 0, n: s ? Math.max(s.reported.likes ?? 0, s.reported.comments ?? 0, s.reported.shares ?? 0, s.reported.saves ?? 0) : 0 } : { v: s?.totals[k] ?? 0, n: s?.reported[k] ?? 0 };
  const propose = (id: string) => run('p', () => intel.proposeGuideline(b, id), 'Sent for your approval').then(learn.reload);
  return (
    <Page title="Growth & Learnings" sub="Measured results only. A dash means the platform did not report the metric; each post is compared with its own account's baseline."
      right={<><Download href={intel.exportUrl(b, 'performance')}>Export CSV</Download><Btn kind="primary" onClick={() => void run('l', () => intel.learn(b), 'Learnings updated').then(learn.reload)}>Derive learnings</Btn></>}>
      <div className="toolbar" role="search" aria-label="Performance filters">
        <div className="segmented" role="group" aria-label="Quick range"><button onClick={() => quick(30)}>30 days</button><button onClick={() => quick(90)}>90 days</button><button onClick={() => quick(null)} className={!f.from && !f.to ? 'on' : ''}>All time</button></div>
        <input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} aria-label="From" style={{ width: 150 }} /><input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} aria-label="To" style={{ width: 150 }} />
        <select value={f.platform} onChange={(e) => setF({ ...f, platform: e.target.value })} aria-label="Platform"><option value="">All platforms</option>{PLATFORMS.map((p) => <option key={p}>{p}</option>)}</select>
        <select value={f.campaignId} onChange={(e) => setF({ ...f, campaignId: e.target.value })} aria-label="Campaign"><option value="">All content</option>{(camps.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
      </div>
      {sum.loading && !s ? <Loading /> : !s?.items ? <Card><Empty title="No performance data" action={<Btn kind="primary" onClick={() => setTab('social')}>Connect an account</Btn>} secondary={<Btn onClick={() => setTab('library')}>Import a CSV</Btn>}>{f.from || f.to || f.platform || f.campaignId ? 'No posts match these filters.' : 'Connect a supported account to collect its available posts and performance data, or import a CSV export.'}</Empty></Card> : <>
        <div className="keyfigs wrap7">{METRICS.map((m) => { const x = figs(m.key); return <div className="keyfig" key={m.key} title={m.help}><span>{m.label}</span><b>{x.n ? num(x.v) : '—'}</b><small>{x.n ? `${x.n} of ${s.items} posts` : 'not reported'}</small></div>; })}</div>
        <details className="adv" style={{ marginTop: 12 }}><summary>What these metrics mean</summary><dl className="kv" style={{ marginTop: 10, fontSize: 14 }}>{METRICS.flatMap((m) => [<dt key={`k${m.key}`}>{m.label}</dt>, <dd key={`v${m.key}`}>{m.help}</dd>])}</dl></details>

        <Section title="Performance trend" sub="Totals for posts published each week, as last reported by the platform. Metrics accumulate after publishing, so recent weeks may still be rising." right={<select value={metric} onChange={(e) => setMetric(e.target.value)} aria-label="Trend metric" style={{ width: 'auto' }}>{[...METRICS.filter((m) => ['views', 'reach', 'impressions', 'engagement'].includes(m.key)), { key: 'posts', label: 'Posts published' }].map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}</select>}>
          <Card>{ser.loading && !ser.data ? <Loading /> : <LineChart series={[{ name: METRICS.find((m) => m.key === metric)?.label ?? 'Posts published', points, color: C.cyan }]} xLabels={(x) => wk(String(x))} empty="At least two weeks of published posts are needed for a trend." />}</Card></Section>

        <Section title="Content performance" sub="Engagement index compares each post with the median of its own account (1.00× is typical). Select a post to see its preserved snapshots.">
          {items.loading && !items.data ? <Loading /> : <DataTable label="Content performance" rows={items.data?.items ?? []} rowKey={(i) => i.id} onRow={(i) => setOpen(i.id)} server={{ total: items.data?.total ?? 0, page, pageSize: 10, onPage: setPage, sort: ({ index: 'idx', date: 'pub' } as Record<string, string>)[sortS.sort] ?? sortS.sort, dir: sortS.order === 'asc' ? 1 : -1, onSort: (k, dir) => { setSortS({ sort: ({ idx: 'index', pub: 'date' } as Record<string, string>)[k] ?? k, order: dir === 1 ? 'asc' : 'desc' }); setPage(1); } }} cols={[
            { key: 'pub', header: 'Published', render: (i) => i.publishedAt?.slice(0, 10) ?? '—' }, { key: 'p', header: 'Platform', render: (i) => i.platform }, { key: 'k', header: 'Format', render: (i) => i.kind.replace('_', ' ') }, { key: 'c', header: 'Post', render: (i) => <div style={{ maxWidth: 360, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i.caption}</div> },
            { key: 'views', header: 'Views', num: true, render: (i) => (i.metrics.views != null ? num(i.metrics.views) : '—') }, { key: 'eng', header: 'Engagement', num: true, render: (i) => num(eng(i.metrics)) }, { key: 'idx', header: 'Index', num: true, render: (i) => i.normalized.engagementIndex != null ? <b style={{ color: i.normalized.engagementIndex >= 1.2 ? 'var(--teal)' : i.normalized.engagementIndex <= 0.8 ? 'var(--red)' : 'inherit' }}>{i.normalized.engagementIndex.toFixed(2)}×</b> : '—' }]} />}
        </Section>

        <div className="grid2" style={{ marginTop: 48 }}>
          <Card title="Platform comparison">{(perPlat.data ?? []).length ? <DataTable label="Platforms" rows={perPlat.data ?? []} rowKey={(x) => x.p} pageSize={8} cols={[{ key: 'p', header: 'Platform', render: (x) => x.p }, { key: 'n', header: 'Posts', num: true, render: (x) => x.r.items }, { key: 'v', header: 'Views', num: true, render: (x) => (x.r.reported.views ? num(x.r.totals.views) : '—') }, { key: 'e', header: 'Engagement', num: true, render: (x) => num(eng(x.r.totals)) }, { key: 'i', header: 'Median index', num: true, render: (x) => { const m = s.byPlatform.find((y) => y.key === x.p); return m ? `${m.medianIndex.toFixed(2)}×` : '—'; } }]} /> : <p className="muted">Needs at least three posts on a platform.</p>}</Card>
          <Card title="Formats vs. baseline">{s.byFormat.length ? <BarList rows={s.byFormat.map((x) => ({ label: x.key, value: x.medianIndex, sub: `n=${x.n}`, color: x.medianIndex >= 1 ? C.teal : C.amber }))} fmt={(n) => `${n.toFixed(2)}×`} /> : <p className="muted">Needs at least three posts per format.</p>}</Card>
          <Card title="Campaign comparison">{campIds.length ? <BarList rows={s.byCampaign.map((x) => ({ label: (camps.data ?? []).find((c) => c.id === x.key)?.name ?? x.key, value: x.medianIndex, sub: `n=${x.n}` }))} fmt={(n) => `${n.toFixed(2)}×`} /> : <p className="muted">No collected posts are linked to a campaign yet. Posts published through Ovelle are linked automatically.</p>}</Card>
          <Card title="Audience themes" right={<Btn small onClick={() => setTab('audience')}>Open Audience</Btn>}>{cm.data?.themes.length ? <BarList rows={cm.data.themes.slice(0, 6).map((t) => ({ label: t.theme, value: t.count, color: t.sentiment < -0.15 ? C.red : t.sentiment > 0.15 ? C.teal : C.cyan }))} fmt={(n) => String(n)} /> : <p className="muted">No comments analysed.</p>}</Card>
        </div></>}

      <WatchTimeSection b={b} />
      <PacingSection b={b} />
      <Section title="Learnings" sub="Observed patterns with their sample sizes. Turning one into a brand guideline always needs your approval.">
        {(learn.data ?? []).length === 0 ? <Card><p className="muted" style={{ margin: 0 }}>Derive learnings once there are at least three posts per format.</p></Card> : <DataTable label="Learnings" rows={learn.data ?? []} rowKey={(l) => l.id} pageSize={8} cols={[{ key: 's', header: 'Learning', render: (l) => <div style={{ maxWidth: 560 }}>{l.statement}{l.proposedGuideline && <div className="dim" style={{ fontSize: 13 }}>Proposed guideline: {l.proposedGuideline}</div>}</div> }, { key: 't', header: 'Type', render: (l) => <ClaimTag t={l.claimType} /> }, { key: 'n', header: 'Sample', num: true, render: (l) => l.sampleSize },
          { key: 'st', header: 'Status', render: (l) => l.status === 'proposed' ? (l.proposedGuideline ? <Btn small onClick={() => void propose(l.id)}>Propose guideline</Btn> : <span className="dim">observation</span>) : <Tag color={l.status === 'accepted' ? '#0f7a24' : l.status === 'rejected' ? '#6b7280' : '#a35a00'}>{l.status.replace('_', ' ')}</Tag> }]} />}
      </Section>
      <Section title="Brand guidelines" sub="Used by Ava's quality checks when reviewing drafts.">
        <Card><GuidelineList b={b} /></Card></Section>
      {open && <SnapshotDrawer b={b} id={open} onClose={() => setOpen(null)} />}
    </Page>
  );
}

function SnapshotDrawer({ b, id, onClose }: { b: string; id: string; onClose: () => void }) {
  const d = useLoad(() => intel.item(b, id), [b, id]); const x = d.data;
  return <Drawer wide title={x ? `${x.item.platform} · ${x.item.kind.replace('_', ' ')}` : 'Post'} sub={x && fmtDate(x.item.publishedAt)} onClose={onClose}>{!x ? <Loading /> : <div className="stack lg">
    <p style={{ whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>{x.item.caption}</p>
    <div><h4 className="sh">Measured</h4><dl className="kv">{Object.entries(x.item.metrics).flatMap(([k, v]) => [<dt key={`k${k}`}>{k}</dt>, <dd key={`v${k}`} className="mono">{v.toLocaleString()}</dd>])}</dl></div>
    <div><h4 className="sh">Historical snapshots ({x.timeline.length})</h4>{x.timeline.length >= 2 ? <LineChart height={200} series={[{ name: 'Views', color: C.cyan, points: x.timeline.map((t) => ({ x: t.at, y: t.metrics.views ?? null })) }, { name: 'Engagement', color: C.amber, points: x.timeline.map((t) => ({ x: t.at, y: eng(t.metrics) })) }]} xLabels={(v) => new Date(String(v)).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} /> : <p className="muted">Only one snapshot so far. More are preserved at each sync, so changes over time appear here.</p>}</div>
    <p className="muted" style={{ fontSize: 14 }}><b style={{ color: 'var(--hi)' }}>Interpretation:</b> engagement index {x.item.normalized.engagementIndex != null ? `${x.item.normalized.engagementIndex.toFixed(2)}×` : 'n/a'} against this account's median.</p></div>}</Drawer>;
}

function GuidelineList({ b }: { b: string }) {
  const rev = useStore((s) => s.intelRev); const g = useLoad(() => intel.guidelines(b), [b, rev]); const { run } = useAct(); const [txt, setTxt] = useState('');
  return <div className="stack">{(g.data ?? []).length ? <ul className="plain">{(g.data ?? []).map((x) => <li key={x.id} className="hstack" style={{ justifyContent: 'space-between' }}><span>{x.text} <small className="muted">({x.origin})</small></span><button className="linkbtn" onClick={() => void run('r', () => intel.removeGuideline(b, x.id)).then(g.reload)}>Remove</button></li>)}</ul> : <p className="muted" style={{ margin: 0 }}>No guidelines yet.</p>}
    <div className="hstack"><input style={{ flex: 1 }} aria-label="New guideline" value={txt} onChange={(e) => setTxt(e.target.value)} placeholder="Add a guideline, e.g. Never use the word ‘cheap’" /><Btn disabled={txt.trim().length < 3} onClick={() => void run('a', () => intel.addGuideline(b, txt.trim()), 'Guideline added').then(() => { setTxt(''); g.reload(); })}>Add</Btn></div></div>;
}
