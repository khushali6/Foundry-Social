import { useRef, useState } from 'react';
import type { ContentItemDto } from '@foundry/shared';
import { useStore } from '../store';
import { Btn, DataTable, Drawer, Empty, Loading, SearchInput, Status, Tag, fmtDate } from '../ui';
import { I } from '../icons';
import { intel } from './api';
import { Download, NeedBrand, Page, PLATFORMS, num, useAct, useBrand, useLoad } from './common';

const idxLabel = (v: number | null | undefined) => (v == null ? <span className="dim">—</span> : <b style={{ color: v >= 1.2 ? 'var(--teal)' : v <= 0.8 ? 'var(--red)' : 'inherit', fontVariantNumeric: 'tabular-nums' }}>{v.toFixed(2)}×</b>);
export function LibraryView() { const b = useBrand(); return b ? <Inner b={b} /> : <Page title="Library" sub="Posts and media from your authorized accounts."><NeedBrand what="content" /></Page>; }

function Inner({ b }: { b: string }) {
  const rev = useStore((s) => s.intelRev); const setTab = useStore((s) => s.setTab); const campaigns = useLoad(() => intel.campaigns(b), [b]);
  const [f, setF] = useState({ q: '', platform: '', kind: '', perf: '', from: '', to: '', sort: 'date', order: 'desc', page: 1 }); const [mode, setMode] = useState<'grid' | 'table'>(() => (localStorage.getItem('foundry.lib') as 'grid' | 'table') ?? 'grid'); const [open, setOpen] = useState<string | null>(null);
  const size = mode === 'grid' ? 24 : 25; const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, page: 1, ...p }));
  const lib = useLoad(() => intel.content(b, { ...f, pageSize: size }), [b, JSON.stringify(f), mode, rev]); const fileRef = useRef<HTMLInputElement>(null); const { run } = useAct(); const toast = useStore((s) => s.toast);
  const setView = (m: 'grid' | 'table') => { setMode(m); try { localStorage.setItem('foundry.lib', m); } catch { /* ignore */ } };
  const importFile = async (file: File) => { const r = await run('imp', async () => intel.importCsv(b, await file.text())); if (r) { toast({ kind: r.skipped ? 'warn' : 'success', title: `Imported ${r.imported} post(s)`, body: r.skipped ? `${r.skipped} skipped: ${r.errors[0] ?? ''}` : undefined }); lib.reload(); } };
  const total = lib.data?.total ?? 0; const pages = Math.max(1, Math.ceil(total / size)); const filtered = !!(f.q || f.platform || f.kind || f.perf || f.from || f.to);
  return (
    <Page title="Library" sub="Posts from connected accounts or a CSV export, measured against each account's own baseline."
      right={<><input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={(e) => e.target.files?.[0] && void importFile(e.target.files[0])} /><Btn icon="download" onClick={() => fileRef.current?.click()} title="Columns: platform,url,caption,published_at,views,reach,impressions,likes,comments,shares,saves,kind">Import CSV</Btn><Download href={intel.exportUrl(b, 'content')}>Export CSV</Download></>}>
      {/* Filters only help once there is something to filter. */}
      {(total > 0 || filtered) && <><div className="toolbar" role="search">
        <SearchInput value={f.q} onChange={(q) => set({ q })} placeholder="Search captions…" label="Search captions" />
        <select value={f.platform} onChange={(e) => set({ platform: e.target.value })} aria-label="Platform"><option value="">All platforms</option>{PLATFORMS.map((p) => <option key={p}>{p}</option>)}</select>
        <select value={f.kind} onChange={(e) => set({ kind: e.target.value })} aria-label="Format"><option value="">All formats</option>{['short_video', 'video', 'image', 'carousel', 'text'].map((p) => <option key={p} value={p}>{p.replace('_', ' ')}</option>)}</select>
        <select value={f.perf} onChange={(e) => set({ perf: e.target.value })} aria-label="Performance"><option value="">Any performance</option><option value="above">Above baseline</option><option value="below">Below baseline</option></select>
        <input type="date" value={f.from} onChange={(e) => set({ from: e.target.value })} aria-label="From date" style={{ width: 150 }} /><input type="date" value={f.to} onChange={(e) => set({ to: e.target.value })} aria-label="To date" style={{ width: 150 }} />
        <select value={`${f.sort}:${f.order}`} onChange={(e) => { const [sort, order] = e.target.value.split(':'); set({ sort, order }); }} aria-label="Sort"><option value="date:desc">Newest</option><option value="date:asc">Oldest</option><option value="index:desc">Best vs baseline</option><option value="index:asc">Weakest vs baseline</option><option value="views:desc">Most views</option><option value="comments:desc">Most comments</option></select>
        <span className="spacer" /><div className="segmented" role="group" aria-label="View">{(['grid', 'table'] as const).map((m) => <button key={m} className={mode === m ? 'on' : ''} aria-pressed={mode === m} onClick={() => setView(m)}>{m}</button>)}</div>
      </div>
      <p className="muted" style={{ fontSize: 13, margin: '-4px 0 12px' }}>{lib.data ? `${total.toLocaleString()} item${total === 1 ? '' : 's'}${filtered ? ' match your filters' : ''}` : ''}{filtered && <> · <button className="linkbtn" onClick={() => setF({ q: '', platform: '', kind: '', perf: '', from: '', to: '', sort: 'date', order: 'desc', page: 1 })}>Clear filters</button></>}</p></>}
      {lib.loading && !lib.data ? <Loading /> : !lib.data?.items.length ? <Empty title={filtered ? 'Nothing matches these filters' : 'No content yet'} action={!filtered ? <Btn kind="primary" onClick={() => setTab('social')}>Connect an account</Btn> : undefined} secondary={!filtered ? <Btn onClick={() => fileRef.current?.click()}>Import a CSV</Btn> : undefined}>{filtered ? 'Try widening the date range or clearing a filter.' : 'Connect a supported account to collect its available posts and performance data, or import a CSV export of your own posts.'}</Empty>
        : mode === 'grid' ? <div className="cgrid">{lib.data.items.map((i) => <Card2 key={i.id} i={i} onOpen={() => setOpen(i.id)} />)}</div>
        : <DataTable label="Content" rows={lib.data.items} rowKey={(i) => i.id} onRow={(i) => setOpen(i.id)} server={{ total, page: f.page, pageSize: size, onPage: (page) => setF((x) => ({ ...x, page })), sort: f.sort, dir: f.order === 'asc' ? 1 : -1, onSort: (sort, dir) => set({ sort: ({ pub: 'date', idx: 'index', views: 'views', likes: 'likes', comments: 'comments' } as Record<string, string>)[sort] ?? 'date', order: dir === 1 ? 'asc' : 'desc' }) }} cols={[
          { key: 'pub', header: 'Published', render: (i) => i.publishedAt?.slice(0, 10) ?? '—' }, { key: 'p', header: 'Platform', render: (i) => i.platform }, { key: 'k', header: 'Format', render: (i) => i.kind.replace('_', ' ') },
          { key: 'c', header: 'Caption', render: (i) => <div style={{ maxWidth: 380, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i.caption}</div> },
          { key: 'views', header: 'Views', num: true, render: (i) => num(i.metrics.views) }, { key: 'likes', header: 'Likes', num: true, render: (i) => num(i.metrics.likes) }, { key: 'comments', header: 'Comments', num: true, render: (i) => num(i.metrics.comments) }, { key: 'idx', header: 'Index', num: true, render: (i) => idxLabel(i.normalized.engagementIndex) }]} />}
      {mode === 'grid' && pages > 1 && <div className="hstack" style={{ justifyContent: 'center', marginTop: 20 }}><Btn small kind="ghost" icon="chevl" disabled={f.page <= 1} onClick={() => setF({ ...f, page: f.page - 1 })} ariaLabel="Previous page" /><span className="muted">Page {f.page} of {pages}</span><Btn small kind="ghost" icon="chev" disabled={f.page >= pages} onClick={() => setF({ ...f, page: f.page + 1 })} ariaLabel="Next page" /></div>}
      {open && <ItemDrawer b={b} id={open} campaigns={campaigns.data ?? []} onClose={() => setOpen(null)} />}
    </Page>
  );
}
function Card2({ i, onOpen }: { i: ContentItemDto; onOpen: () => void }) {
  return <button className="ccard" onClick={onOpen} aria-label={`${i.platform} ${i.kind}: ${(i.caption ?? '').slice(0, 60)}`}>
    <div className="ccard-img" style={i.thumbnail ? { backgroundImage: `url(${i.thumbnail})` } : undefined}>{!i.thumbnail && <span>{i.kind.replace('_', ' ')}</span>}<span className={`plat ${i.platform}`}>{i.platform.slice(0, 2).toUpperCase()}</span></div>
    <div className="ccard-b"><p>{(i.caption ?? '').slice(0, 96) || <i className="dim">No caption</i>}</p><div className="hstack" style={{ justifyContent: 'space-between' }}><small className="dim">{i.publishedAt?.slice(0, 10) ?? ''}</small><small className="muted">{num(i.metrics.views)} views · {idxLabel(i.normalized.engagementIndex)}</small></div></div></button>;
}
function ItemDrawer({ b, id, campaigns, onClose }: { b: string; id: string; campaigns: { id: string; name: string }[]; onClose: () => void }) {
  const d = useLoad(() => intel.item(b, id), [b, id]); const setTab = useStore((s) => s.setTab); const x = d.data;
  return <Drawer wide title={x ? `${x.item.platform} · ${x.item.kind.replace('_', ' ')}` : 'Content'} sub={x && <span className="mono">{fmtDate(x.item.publishedAt)}</span>} onClose={onClose} footer={x?.item.url ? <a className="btn" href={x.item.url} target="_blank" rel="noreferrer noopener">Open post ↗</a> : undefined}>
    {!x ? <Loading /> : <div className="stack lg">
      <p style={{ whiteSpace: 'pre-wrap', fontSize: 15, lineHeight: 1.6 }}>{x.item.caption}</p>
      <div className="hstack">{x.item.campaignId && <Tag color="#0a1623">{campaigns.find((c) => c.id === x.item.campaignId)?.name ?? 'Campaign'}</Tag>}<Tag>{x.item.source}</Tag>{x.analysis && <Btn small onClick={() => { useStore.setState({ seed: { page: 'analysis', q: x.analysis!.id } }); setTab('analysis'); }}>Open Video Analysis</Btn>}</div>
      <div><h4 style={{ margin: '0 0 8px', fontSize: 14 }}>Measured metrics</h4><dl className="kv">{Object.entries(x.item.metrics).map(([k, v]) => [<dt key={`k${k}`}>{k}</dt>, <dd key={`v${k}`} className="mono">{v.toLocaleString()}</dd>]).flat()}</dl>{!Object.keys(x.item.metrics).length && <p className="muted">The platform reported no metrics for this post.</p>}</div>
      <div><h4 style={{ margin: '0 0 8px', fontSize: 14 }}>Interpretation</h4><p className="muted" style={{ fontSize: 13.5 }}>Engagement index <b style={{ color: 'var(--hi)' }}>{x.item.normalized.engagementIndex != null ? `${x.item.normalized.engagementIndex.toFixed(2)}×` : 'n/a'}</b> compared with this account's median post{x.item.normalized.sample ? ` (${x.item.normalized.sample} posts)` : ''}. {x.timeline.length} snapshot(s) preserved.</p></div>
      <div><h4 style={{ margin: '0 0 8px', fontSize: 14 }}>Comments ({x.comments.length}) <span className="dim" style={{ fontWeight: 400 }}>· personal details removed</span></h4><div className="stack sm" style={{ maxHeight: 320, overflow: 'auto' }}>{x.comments.map((c, k) => <div key={k} className="msg"><div>{c.text}</div><small className="dim">{c.lang} · sentiment {c.sentiment.toFixed(2)}{c.question ? ' · question' : ''}{c.objection ? ' · objection' : ''}</small></div>)}{!x.comments.length && <p className="muted">No comments collected.</p>}</div></div></div>}
  </Drawer>;
}
