import { useRef, useState } from 'react';
import type { ContentItemDto } from '@foundry/shared';
import { useStore } from '../store';
import { Btn, Card, Empty, Field, Loading, Modal, PageHeader, Tag, ago } from '../ui';
import { intel } from './api';
import { ClaimTag, Conf, Download, FactRow, HBars, NeedBrand, PLATFORMS, num, pct, useAct, useBrand, useLoad } from './common';

function Page({ title, sub, right, children }: { title: string; sub?: string; right?: React.ReactNode; children: React.ReactNode }) { return <div className="view"><div className="view-inner"><PageHeader title={title} sub={sub} right={right} />{children}</div></div>; }
const withBrand = (title: string, C: (p: { b: string }) => JSX.Element) => function V() { const b = useBrand(); return b ? <C b={b} /> : <Page title={title}><NeedBrand /></Page>; };

/* ───────── Social Accounts ───────── */
export const SocialView = withBrand('Social Accounts', ({ b }) => {
  const acc = useLoad(() => intel.accounts(b), [b]); const caps = useLoad(() => intel.caps(), []);
  const z = useLoad(() => (caps.data?.zernio ? intel.zernioAccounts() : Promise.resolve(null)), [caps.data?.zernio]);
  const { busy, run } = useAct(); const setTab = useStore((s) => s.setTab); const [add, setAdd] = useState<{ platform: string; handle: string } | null>(null);
  const linked = (acc.data ?? []).filter((a) => a.authorized); const discovered = (acc.data ?? []).filter((a) => !a.authorized);
  return (
    <Page title="Social Accounts" sub="Only accounts you authorize in Zernio are analysed. Profiles found on websites are listed but never scraped. Each account belongs to one brand."
      right={<>{linked.length > 0 && <Btn kind="primary" disabled={busy === 'sync'} onClick={() => run('sync', () => intel.sync(b), 'Sync queued — posts, metrics and comments are being fetched')}>{busy === 'sync' ? 'Queuing…' : '⟳ Sync now'}</Btn>}<Btn onClick={() => setAdd({ platform: 'instagram', handle: '' })}>＋ Note an account</Btn></>}>
      {!caps.data?.zernio && <div className="banner warn" style={{ marginBottom: 14 }}>Zernio is not connected. Add <b>ZERNIO_API_KEY</b> in <button className="linkbtn" onClick={() => setTab('env')}>Env & Keys</button> to analyse your authorized accounts — or import a CSV export on the <button className="linkbtn" onClick={() => setTab('library')}>Content Library</button>.</div>}
      <div className="grid2">
        <Card title={`Linked to this brand (${linked.length})`}>{!linked.length ? <Empty compact title="No authorized accounts linked" /> : <div className="stack">{linked.map((a) => (
          <div key={a.id} className="acct"><span className={`plat ${a.platform}`}>{a.platform.slice(0, 2).toUpperCase()}</span><div style={{ flex: 1 }}><b>@{a.handle}</b> <small className="muted">{a.displayName}</small><div className="muted" style={{ fontSize: 12 }}>{num(a.followers)} followers · {a.contentItems} posts · {a.lastSyncedAt ? `synced ${ago(a.lastSyncedAt)}` : 'never synced'}</div>{a.syncError && <div style={{ color: 'var(--bad)', fontSize: 12 }}>{a.syncError}</div>}</div>
            <Btn small kind="ghost" onClick={() => run(`u-${a.id}`, () => intel.unlink(b, a.id), 'Unlinked')}>Unlink</Btn></div>))}</div>}</Card>
        <Card title="Connected in Zernio">{!caps.data?.zernio ? <p className="muted">Not connected.</p> : z.loading ? <Loading /> : z.error ? <p style={{ color: 'var(--bad)' }}>{z.error}</p> : !(z.data ?? []).length ? <Empty compact title="No accounts connected in Zernio yet" /> : <div className="stack">{(z.data ?? []).map((a) => (
          <div key={a.id} className="acct"><span className={`plat ${a.platform}`}>{a.platform.slice(0, 2).toUpperCase()}</span><div style={{ flex: 1 }}><b>@{a.username ?? a.id}</b><div className="muted" style={{ fontSize: 12 }}>{a.platform} · {num(a.followers)} followers{!a.active && ' · inactive'}</div></div>
            {a.linkedBrandId === b ? <Tag color="#5be3a8">linked</Tag> : a.linkedBrandId ? <Tag color="#94a3b8">other brand</Tag> : <Btn small kind="primary" disabled={!!busy} onClick={() => run(`l-${a.id}`, () => intel.link(b, a.id), 'Account linked to this brand').then(acc.reload)}>Link</Btn>}</div>))}</div>}</Card>
      </div>
      <Card title={`Discovered, not analysed (${discovered.length})`}>{!discovered.length ? <p className="muted">Research lists public profiles it finds on the brand website here.</p> : <table className="t"><thead><tr><th>Platform</th><th>Handle</th><th>Source</th><th>Status</th><th /></tr></thead><tbody>{discovered.map((a) => <tr key={a.id}><td>{a.platform}</td><td>{a.url ? <a href={a.url} target="_blank" rel="noreferrer noopener">@{a.handle}</a> : `@${a.handle}`}</td><td>{a.source}</td><td className="muted">not authorized — not analysed</td><td><button className="linkbtn" onClick={() => run(`d-${a.id}`, () => intel.removeAccount(b, a.id)).then(acc.reload)}>Remove</button></td></tr>)}</tbody></table>}</Card>
      {add && <Modal onClose={() => setAdd(null)} label="Note an account"><h3 style={{ marginTop: 0 }}>Note a social account</h3><p className="muted">Recorded for reference only. To analyse it, authorize it in Zernio and link it above.</p>
        <div className="grid2"><Field label="Platform"><select value={add.platform} onChange={(e) => setAdd({ ...add, platform: e.target.value })}>{PLATFORMS.map((p) => <option key={p}>{p}</option>)}</select></Field><Field label="Handle"><input value={add.handle} onChange={(e) => setAdd({ ...add, handle: e.target.value })} placeholder="@brand" /></Field></div>
        <div className="hstack" style={{ justifyContent: 'flex-end', marginTop: 12 }}><Btn onClick={() => setAdd(null)}>Cancel</Btn><Btn kind="primary" disabled={!add.handle.trim()} onClick={() => run('add', () => intel.addAccount(b, add), 'Account noted').then(() => { setAdd(null); acc.reload(); })}>Save</Btn></div></Modal>}
    </Page>
  );
});

/* ───────── Content Library ───────── */
export const LibraryView = withBrand('Content Library', ({ b }) => {
  const [f, setF] = useState({ platform: '', kind: '', q: '', sort: 'date', order: 'desc', page: 1 }); const [mode, setMode] = useState<'cards' | 'table'>('cards');
  const lib = useLoad(() => intel.content(b, { ...f, pageSize: mode === 'cards' ? 24 : 50 }), [b, JSON.stringify(f), mode]); const [open, setOpen] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null); const { run } = useAct();
  const pages = lib.data ? Math.max(1, Math.ceil(lib.data.total / lib.data.pageSize)) : 1;
  const importFile = async (file: File) => { const text = await file.text(); const r = await run('imp', () => intel.importCsv(b, text), undefined); if (r) { useStore.getState().toast({ kind: r.skipped ? 'warn' : 'success', title: `Imported ${r.imported} post(s)`, body: r.skipped ? `${r.skipped} skipped: ${r.errors[0] ?? ''}` : undefined }); lib.reload(); } };
  return (
    <Page title="Content Library" sub="Posts from authorized accounts (Zernio) or your own CSV export, with metrics normalised against each account's baseline."
      right={<><input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={(e) => e.target.files?.[0] && void importFile(e.target.files[0])} /><Btn onClick={() => fileRef.current?.click()} title="Columns: platform,url,caption,published_at,views,reach,impressions,likes,comments,shares,saves,kind">Import CSV</Btn><Download href={intel.exportUrl(b, 'content')}>Export CSV</Download></>}>
      <Card title={lib.data ? `${lib.data.total} item${lib.data.total === 1 ? '' : 's'}` : 'Items'} right={<div className="hstack filters">
        <input placeholder="Search captions…" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value, page: 1 })} aria-label="Search captions" />
        <select value={f.platform} onChange={(e) => setF({ ...f, platform: e.target.value, page: 1 })} aria-label="Platform"><option value="">All platforms</option>{PLATFORMS.map((p) => <option key={p}>{p}</option>)}</select>
        <select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value, page: 1 })} aria-label="Format"><option value="">All formats</option>{['short_video', 'video', 'image', 'carousel', 'text'].map((p) => <option key={p}>{p}</option>)}</select>
        <select value={f.sort} onChange={(e) => setF({ ...f, sort: e.target.value })} aria-label="Sort"><option value="date">Newest</option><option value="index">Engagement index</option><option value="views">Views</option><option value="likes">Likes</option><option value="comments">Comments</option></select>
        <div className="segmented">{(['cards', 'table'] as const).map((m) => <button key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>{m}</button>)}</div>
      </div>}>
        {lib.loading ? <Loading /> : !lib.data?.items.length ? <Empty title="No content yet">Link authorized accounts on Social Accounts and sync, or import a CSV export of your own posts.</Empty> : mode === 'cards' ? (
          <div className="cgrid">{lib.data.items.map((i) => <ContentCard key={i.id} i={i} onOpen={() => setOpen(i.id)} />)}</div>
        ) : <table className="t"><thead><tr><th>Date</th><th>Platform</th><th>Format</th><th>Caption</th><th>Views</th><th>Likes</th><th>Comments</th><th>Index</th></tr></thead><tbody>{lib.data.items.map((i) => <tr key={i.id} onClick={() => setOpen(i.id)} style={{ cursor: 'pointer' }}><td>{i.publishedAt?.slice(0, 10) ?? '—'}</td><td>{i.platform}</td><td>{i.kind}</td><td style={{ maxWidth: 340, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i.caption}</td><td>{num(i.metrics.views)}</td><td>{num(i.metrics.likes)}</td><td>{num(i.metrics.comments)}</td><td><Idx v={i.normalized.engagementIndex} /></td></tr>)}</tbody></table>}
        {pages > 1 && <div className="hstack" style={{ justifyContent: 'center', marginTop: 12 }}><Btn small disabled={f.page <= 1} onClick={() => setF({ ...f, page: f.page - 1 })}>‹ Prev</Btn><span className="muted">Page {f.page} of {pages}</span><Btn small disabled={f.page >= pages} onClick={() => setF({ ...f, page: f.page + 1 })}>Next ›</Btn></div>}
      </Card>
      {open && <ItemModal b={b} id={open} onClose={() => setOpen(null)} />}
    </Page>
  );
});
const Idx = ({ v }: { v: number | null | undefined }) => (v == null ? <span className="muted">—</span> : <b style={{ color: v >= 1.2 ? 'var(--good)' : v <= 0.8 ? 'var(--bad)' : 'inherit' }}>{v.toFixed(2)}×</b>);
function ContentCard({ i, onOpen }: { i: ContentItemDto; onOpen: () => void }) {
  return <button className="ccard" onClick={onOpen}>
    <div className="ccard-img" style={i.thumbnail ? { backgroundImage: `url(${i.thumbnail})` } : undefined}>{!i.thumbnail && <span>{i.kind.replace('_', ' ')}</span>}<span className={`plat ${i.platform}`}>{i.platform.slice(0, 2).toUpperCase()}</span></div>
    <div className="ccard-b"><p>{(i.caption ?? '').slice(0, 110) || <i className="muted">No caption</i>}</p><div className="hstack" style={{ justifyContent: 'space-between' }}><small className="muted">{i.publishedAt?.slice(0, 10) ?? ''} · {num(i.metrics.views)} views</small><Idx v={i.normalized.engagementIndex} /></div></div>
  </button>;
}
function ItemModal({ b, id, onClose }: { b: string; id: string; onClose: () => void }) {
  const d = useLoad(() => intel.item(b, id), [b, id]);
  return <Modal onClose={onClose} label="Content item"><div className="modal-wide">{!d.data ? <Loading /> : <>
    <div className="hstack" style={{ justifyContent: 'space-between' }}><h3 style={{ margin: 0 }}>{d.data.item.platform} · {d.data.item.kind.replace('_', ' ')}</h3>{d.data.item.url && <a href={d.data.item.url} target="_blank" rel="noreferrer noopener">Open post ↗</a>}</div>
    <p style={{ whiteSpace: 'pre-wrap' }}>{d.data.item.caption}</p>
    <div className="grid4">{Object.entries(d.data.item.metrics).slice(0, 8).map(([k, v]) => <div key={k} className="stat"><span>{k}</span><b>{num(v)}</b></div>)}</div>
    <p className="muted" style={{ fontSize: 12.5 }}>Engagement index {d.data.item.normalized.engagementIndex?.toFixed(2) ?? '—'}× (account median = 1.00, n={String(d.data.item.normalized.sample ?? '—')}) · {d.data.timeline.length} snapshot(s)</p>
    <h4>Comments ({d.data.comments.length}) <small className="muted">PII-redacted · aggregate analysis</small></h4>
    <div className="stack" style={{ maxHeight: 300, overflow: 'auto', gap: 6 }}>{d.data.comments.map((c, k) => <div key={k} className="msg"><div>{c.text}</div><small className="muted">{c.lang} · sentiment {c.sentiment.toFixed(2)}{c.question ? ' · question' : ''}{c.objection ? ' · objection' : ''}{c.themes.length ? ` · ${c.themes.join(', ')}` : ''}</small></div>)}</div>
    <div style={{ textAlign: 'right', marginTop: 12 }}><Btn onClick={onClose}>Close</Btn></div></>}</div></Modal>;
}

/* ───────── Content / Reel Analysis ───────── */
export const AnalysisView = withBrand('Content Analysis', ({ b }) => {
  const list = useLoad(() => intel.analyses(b), [b]); const caps = useLoad(() => intel.caps(), []); const [sel, setSel] = useState<string | null>(null);
  const [consent, setConsent] = useState(false); const fileRef = useRef<HTMLInputElement>(null); const { busy, run } = useAct();
  const cur = (list.data ?? []).find((a) => a.id === sel) ?? list.data?.[0];
  const upload = (file: File) => run('up', () => intel.upload(b, file, { consentCloud: consent }), 'Uploaded — FFmpeg analysis queued').then((r) => { if (r?.analysisId) setSel(r.analysisId); list.reload(); });
  return (
    <Page title="Content Analysis" sub="Upload a reel or video: FFmpeg measures duration, framing, cuts, keyframes and loudness locally. Transcription runs only with a local engine. Nothing leaves this machine."
      right={<><label className="hstack" style={{ fontSize: 12.5 }} title="Allows cloud models to see derived text from this file. Off by default."><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />Allow cloud models</label><input ref={fileRef} type="file" accept="video/*,audio/*" hidden onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} /><Btn kind="primary" disabled={busy === 'up' || !caps.data?.ffmpeg} onClick={() => fileRef.current?.click()}>{busy === 'up' ? 'Uploading…' : '⤒ Upload video'}</Btn></>}>
      {caps.data && !caps.data.ffmpeg && <div className="banner bad">FFmpeg is not installed on the machine running Foundry, so media cannot be analysed.</div>}
      {caps.data && !caps.data.transcription && <div className="banner" style={{ marginBottom: 14 }}>Transcription: not available — {caps.data.transcriptionHelp}</div>}
      {list.loading ? <Loading /> : !(list.data ?? []).length ? <Card><Empty art="search" title="No media analysed yet">Upload an MP4/MOV/WebM. Foundry never pretends to have analysed media it could not open — failures are shown with the reason.</Empty></Card> : (
        <div className="split">
          <Card title="Uploads">{(list.data ?? []).map((a) => <div key={a.id} className={`list-item${cur?.id === a.id ? ' sel' : ''}`} onClick={() => setSel(a.id)} role="button" tabIndex={0}><b style={{ fontSize: 13 }}>{a.filename}</b><small className="muted">{a.status} · {ago(a.createdAt)}</small></div>)}</Card>
          {cur && <Card title={cur.filename} right={<Tag color={cur.status === 'completed' ? '#5be3a8' : cur.status === 'failed' ? '#ff7a8c' : '#5fd8e8'}>{cur.status}</Tag>}>
            {cur.error && <div className="banner bad">{cur.error}</div>}
            {cur.metadata && <dl className="kv">{[['Duration', `${Number(cur.metadata.duration ?? 0).toFixed(1)} s`], ['Frame', cur.metadata.width ? `${cur.metadata.width}×${cur.metadata.height}` : '—'], ['FPS', String(cur.metadata.fps ?? '—')], ['Codecs', `${cur.metadata.videoCodec ?? '—'} / ${cur.metadata.audioCodec ?? 'no audio'}`], ['Scene changes', String(cur.scenes.length)], ['Loudness', cur.audio ? `${String(cur.audio.meanVolumeDb)} dB mean · ${pct(Number(cur.audio.silenceRatio ?? 0))} silence` : '—']].flatMap(([k, v]) => [<dt key={`k${k}`}>{k}</dt>, <dd key={`v${k}`}>{v}</dd>])}</dl>}
            {cur.keyframes.length > 0 && <><h4>Keyframes</h4><div className="kframes">{cur.keyframes.map((k, n) => <figure key={n}><img src={intel.keyframeUrl(b, cur.id, n)} alt={`Keyframe at ${k.t}s`} loading="lazy" /><figcaption>{k.t.toFixed(1)} s</figcaption></figure>)}</div></>}
            {cur.observations.length > 0 && <><h4>Observations</h4><ul className="plain">{cur.observations.map((o, i) => <li key={i}><ClaimTag t={o.claimType} /> {o.text}</li>)}</ul></>}
            <h4>Transcript</h4>{cur.transcript ? <pre className="srctext">{cur.transcript}</pre> : <p className="muted">{cur.transcriptStatus ? `${cur.transcriptStatus}: ${cur.transcriptReason ?? ''}` : 'Pending'}</p>}
          </Card>}
        </div>
      )}
      <CommentsPanel b={b} />
    </Page>
  );
});
function CommentsPanel({ b }: { b: string }) {
  const s = useLoad(() => intel.commentSummary(b), [b]); const [paste, setPaste] = useState<string | null>(null); const { run } = useAct();
  return <Card title="Comment intelligence" right={<Btn small onClick={() => setPaste('')}>Import comments</Btn>}>
    {!s.data ? <Loading /> : !s.data.total ? <p className="muted">No comments yet. They arrive with Zernio syncs, or paste exported comments (one per line).</p> : <div className="grid2">
      <div><HBars rows={s.data.themes.slice(0, 8).map((t) => ({ label: t.theme, value: t.count, sub: `${t.questions} questions · ${t.objections} objections`, color: t.sentiment > 0.15 ? 'var(--good)' : t.sentiment < -0.15 ? 'var(--bad)' : 'var(--cyan)' }))} fmt={(v) => String(v)} /></div>
      <div className="stack"><div className="grid2"><div className="stat"><span>Comments</span><b>{s.data.total}</b><small>{pct(s.data.positive / s.data.total)} positive · {pct(s.data.negative / s.data.total)} negative</small></div><div className="stat"><span>Questions</span><b>{s.data.questions}</b><small>{s.data.objections} objections</small></div></div><small className="muted">{s.data.method}</small></div>
    </div>}
    {paste !== null && <Modal onClose={() => setPaste(null)} label="Import comments"><h3 style={{ marginTop: 0 }}>Import comments</h3><p className="muted">One comment per line. Emails, phone numbers, links and @handles are removed before storage.</p><textarea rows={10} style={{ width: '100%' }} value={paste} onChange={(e) => setPaste(e.target.value)} />
      <div className="hstack" style={{ justifyContent: 'flex-end', marginTop: 12 }}><Btn onClick={() => setPaste(null)}>Cancel</Btn><Btn kind="primary" disabled={!paste.trim()} onClick={() => run('ic', () => intel.importComments(b, paste.split('\n').map((x) => x.trim()).filter(Boolean)), 'Comments imported').then(() => { setPaste(null); s.reload(); })}>Import</Btn></div></Modal>}
  </Card>;
}

/* ───────── Audience Intelligence ───────── */
export const AudienceView = withBrand('Audience Intelligence', ({ b }) => {
  const ins = useLoad(() => intel.audience(b), [b]); const s = useLoad(() => intel.commentSummary(b), [b]); const { busy, run } = useAct();
  return (
    <Page title="Audience Intelligence" sub="Aggregate insights with claim types and sample sizes. Individual commenters are never profiled." right={<><Download href={intel.exportUrl(b, 'audience')}>Export CSV</Download><Btn disabled={!!busy} onClick={() => run('rb', () => intel.rebuildAudience(b), 'Insights rebuilt').then(ins.reload)}>Rebuild</Btn></>}>
      <div className="grid2">
        <Card title="Insights">{ins.loading ? <Loading /> : !(ins.data ?? []).length ? <Empty compact title="No audience insights yet">Run research, sync comments or import a CSV.</Empty> : <div className="stack" style={{ gap: 8 }}>{(ins.data ?? []).map((i) => <div key={i.id} className="fact"><div className="hstack" style={{ alignItems: 'flex-start', gap: 10 }}><ClaimTag t={i.claimType} /><div style={{ flex: 1 }}><div className="fact-s">{i.statement}</div><div className="muted fact-m">{i.kind.replace(/_/g, ' ')}{i.sampleSize ? ` · n=${i.sampleSize}` : ''}</div></div><Conf v={i.confidence} w={46} /></div></div>)}</div>}</Card>
        <div className="stack">
          <Card title="Languages">{s.data?.languages.length ? <HBars rows={s.data.languages.slice(0, 8).map((l) => ({ label: l.lang, value: l.n }))} fmt={(v) => String(v)} /> : <p className="muted">No comments yet.</p>}</Card>
          <Card title="What people ask">{s.data?.sampleQuestions.length ? <ul className="plain">{s.data.sampleQuestions.slice(0, 8).map((q, i) => <li key={i}>{q}</li>)}</ul> : <p className="muted">—</p>}</Card>
          <Card title="Objections">{s.data?.sampleObjections.length ? <ul className="plain">{s.data.sampleObjections.slice(0, 8).map((q, i) => <li key={i}>{q}</li>)}</ul> : <p className="muted">—</p>}</Card>
        </div>
      </div>
    </Page>
  );
});

/* ───────── Competitor Intelligence ───────── */
export const CompetitorsView = withBrand('Competitors', ({ b }) => {
  const list = useLoad(() => intel.competitors(b), [b]); const [sel, setSel] = useState<string | null>(null); const [add, setAdd] = useState<{ name: string; domain: string } | null>(null); const { busy, run } = useAct();
  const cur = (list.data ?? []).find((c) => c.id === sel) ?? (list.data ?? []).find((c) => c.status === 'confirmed');
  const facts = useLoad(() => (cur ? intel.facts(b, { subject: cur.name }) : Promise.resolve([])), [b, cur?.id]);
  const decide = (id: string, status: 'confirmed' | 'rejected') => run(`c-${id}`, () => intel.decideCompetitor(b, id, status), status === 'confirmed' ? 'Competitor confirmed — re-run competitor analysis to research it' : 'Suggestion rejected').then(list.reload);
  return (
    <Page title="Competitors" sub="Research may suggest competitors, but only ones you confirm are analysed. Facts about competitors come from their own websites." right={<Btn kind="primary" onClick={() => setAdd({ name: '', domain: '' })}>＋ Add competitor</Btn>}>
      {list.loading ? <Loading /> : !(list.data ?? []).length ? <Card><Empty title="No competitors yet" action={<Btn kind="primary" onClick={() => setAdd({ name: '', domain: '' })}>Add one</Btn>}>Add them here or in the brand profile; research can also suggest some for you to confirm.</Empty></Card> : (
        <div className="split">
          <Card title="Competitors">{(list.data ?? []).map((c) => <div key={c.id} className={`list-item${cur?.id === c.id ? ' sel' : ''}`} onClick={() => setSel(c.id)} role="button" tabIndex={0}>
            <div className="hstack" style={{ justifyContent: 'space-between' }}><b>{c.name}</b><Tag color={c.status === 'confirmed' ? '#5be3a8' : c.status === 'suggested' ? '#ffc15e' : '#94a3b8'}>{c.status}</Tag></div>
            <small className="muted">{c.domain ?? 'no website'} · {c.facts} facts · {c.source}</small>
            {c.status === 'suggested' && <div className="hstack" onClick={(e) => e.stopPropagation()}><Btn small kind="primary" disabled={!!busy} onClick={() => decide(c.id, 'confirmed')}>Confirm</Btn><Btn small kind="ghost" disabled={!!busy} onClick={() => decide(c.id, 'rejected')}>Reject</Btn></div>}
            {c.rationale && c.status === 'suggested' && <small className="muted">{c.rationale}</small>}
          </div>)}</Card>
          {cur && <Card title={cur.name} right={<Btn small kind="ghost" onClick={() => run('del', () => intel.deleteCompetitor(b, cur.id), 'Removed').then(() => { setSel(null); list.reload(); })}>Remove</Btn>}>
            {facts.loading ? <Loading /> : !(facts.data ?? []).length ? <Empty compact title="No facts yet">{cur.domain ? 'Run research (competitor analysis stage) to collect facts from its website.' : 'Add a website domain so research can read it.'}</Empty> : <div className="stack" style={{ gap: 6 }}>{(facts.data ?? []).map((f) => <FactRow key={f.id} f={f} />)}</div>}
          </Card>}
        </div>)}
      {add && <Modal onClose={() => setAdd(null)} label="Add competitor"><h3 style={{ marginTop: 0 }}>Add competitor</h3><div className="grid2"><Field label="Name"><input value={add.name} onChange={(e) => setAdd({ ...add, name: e.target.value })} /></Field><Field label="Website" hint="e.g. rival.com"><input value={add.domain} onChange={(e) => setAdd({ ...add, domain: e.target.value })} /></Field></div>
        <div className="hstack" style={{ justifyContent: 'flex-end', marginTop: 12 }}><Btn onClick={() => setAdd(null)}>Cancel</Btn><Btn kind="primary" disabled={!add.name.trim()} onClick={() => run('add', () => intel.addCompetitor(b, add.name.trim(), add.domain.trim()), 'Competitor added').then(() => { setAdd(null); list.reload(); })}>Add</Btn></div></Modal>}
    </Page>
  );
});
