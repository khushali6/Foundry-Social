import { useMemo, useState } from 'react';
import type { DraftDto, PublishJobDto } from '@foundry/shared';
import { useStore } from '../store';
import { Banner, Btn, DataTable, Drawer, Loading, Status, Tag, fmtDate } from '../ui';
import { intel } from './api';
import { NeedBrand, Page, PLATFORMS, useAct, useBrand, useLoad } from './common';
import { ScheduleModal } from './Production';

type View = 'month' | 'week' | 'day' | 'list';
interface Item { id: string; kind: 'post' | 'draft' | 'content'; at: string | null; platform: string; status: string; title: string; job?: PublishJobDto; draft?: DraftDto; url?: string | null }
const COLOR: Record<string, string> = { awaiting_approval: '#a35a00', approved: '#374151', publishing: '#0a1623', unknown: '#a35a00', scheduled: '#0a1623', published: '#0f7a24', partial: '#a35a00', failed: '#c23526', rejected: '#6b7280', cancelled: '#6b7280', draft: '#6b7280', qa_failed: '#c23526', qa_passed: '#0f7a24' };
const LABEL: Record<string, string> = { unknown: 'Checking if it went out', publishing: 'Sending', partial: 'Partly published', awaiting_approval: 'Awaiting approval', approved: 'Approved', scheduled: 'Scheduled', published: 'Published', failed: 'Failed', draft: 'Draft', qa_failed: 'Draft · needs changes', qa_passed: 'Draft · ready', rejected: 'Rejected', cancelled: 'Cancelled' };
const startOfWeek = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const hm = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const Plat = ({ p }: { p: string }) => <span className={`plat ${p}`} style={{ width: 18, height: 18, fontSize: 8 }} aria-hidden>{p.slice(0, 2).toUpperCase()}</span>;

export function CalendarView() { const b = useBrand(); return b ? <Inner b={b} /> : <Page title="Calendar" sub="Everything scheduled, drafted and published."><NeedBrand what="calendar" /></Page>; }

function Inner({ b }: { b: string }) {
  const rev = useStore((s) => s.intelRev); const setTab = useStore((s) => s.setTab);
  const [view, setView] = useState<View>('month'); const [anchor, setAnchor] = useState(() => new Date()); const [plat, setPlat] = useState(''); const [stat, setStat] = useState(''); const [open, setOpen] = useState<Item | null>(null); const [resched, setResched] = useState<Item | null>(null);
  const range = useMemo(() => { if (view === 'month') { const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1); const s = startOfWeek(first); return { from: s, to: addDays(s, 42) }; } if (view === 'week') { const s = startOfWeek(anchor); return { from: s, to: addDays(s, 7) }; } if (view === 'day') { const s = new Date(anchor); s.setHours(0, 0, 0, 0); return { from: s, to: addDays(s, 1) }; } return { from: addDays(new Date(), -90), to: addDays(new Date(), 365) }; }, [view, anchor]);
  const jobs = useLoad(() => intel.publishing(b), [b, rev]); const drafts = useLoad(() => intel.drafts(b), [b, rev]); const content = useLoad(() => intel.content(b, { from: range.from.toISOString().slice(0, 10), to: range.to.toISOString().slice(0, 10), pageSize: 200, sort: 'date', order: 'asc' }), [b, range.from.getTime(), range.to.getTime(), rev]);
  const items: Item[] = useMemo(() => {
    const jobIds = new Set((jobs.data ?? []).map((j) => j.draftId)); const dr = new Map((drafts.data ?? []).map((d) => [d.id, d]));
    const posts: Item[] = (jobs.data ?? []).map((j) => ({ id: j.id, kind: 'post', at: j.scheduledFor, platform: j.platform, status: j.status, title: j.caption ?? '', job: j, draft: dr.get(j.draftId), url: j.platformPostUrl }));
    const loose: Item[] = (drafts.data ?? []).filter((d) => !jobIds.has(d.id)).map((d) => ({ id: d.id, kind: 'draft', at: null, platform: d.platform, status: d.status === 'draft' ? 'draft' : d.status, title: d.caption, draft: d }));
    const known = new Set((jobs.data ?? []).map((j) => j.zernioPostId).filter(Boolean)); const pub: Item[] = (content.data?.items ?? []).filter((i) => i.publishedAt && !known.has(i.externalId)).map((i) => ({ id: i.id, kind: 'content', at: i.publishedAt, platform: i.platform, status: 'published', title: i.caption ?? '', url: i.url }));
    return [...posts, ...pub, ...loose].filter((i) => (!plat || i.platform === plat) && (!stat || i.status === stat || (stat === 'draft' && i.kind === 'draft')));
  }, [jobs.data, drafts.data, content.data, plat, stat]);
  const dated = items.filter((i) => i.at); const undated = items.filter((i) => !i.at);
  const inDay = (d: Date) => dated.filter((i) => same(new Date(i.at!), d)).sort((a, c) => a.at!.localeCompare(c.at!));
  const nav = (n: number) => setAnchor((a) => { const x = new Date(a); if (view === 'month') x.setMonth(x.getMonth() + n); else if (view === 'week') x.setDate(x.getDate() + 7 * n); else x.setDate(x.getDate() + n); return x; });
  const title = view === 'month' ? anchor.toLocaleString(undefined, { month: 'long', year: 'numeric' }) : view === 'week' ? `${startOfWeek(anchor).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${addDays(startOfWeek(anchor), 6).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}` : view === 'day' ? anchor.toLocaleDateString(undefined, { dateStyle: 'full' }) : 'All dated items';
  const chip = (i: Item) => <button key={i.id} className="cal-e" style={{ ['--c' as string]: COLOR[i.status] ?? '#6b7280' }} onClick={() => setOpen(i)} title={`${LABEL[i.status] ?? i.status} · ${i.title.slice(0, 80)}`}><Plat p={i.platform} /><span>{i.at ? hm(i.at) : ''} {i.title.slice(0, 24)}</span></button>;
  const days = view === 'month' ? Array.from({ length: 42 }, (_, k) => addDays(range.from, k)) : view === 'week' ? Array.from({ length: 7 }, (_, k) => addDays(range.from, k)) : [];
  const loading = (jobs.loading && !jobs.data) || (drafts.loading && !drafts.data);
  return (
    <Page title="Calendar" sub="Scheduled posts, drafts, failures and published content. Every post needs your approval of the exact caption, account and time before it is handed to Zernio."
      right={<Btn onClick={() => setTab('approvals')} icon="check">Approvals</Btn>}>
      <div className="toolbar">
        <div className="segmented" role="tablist" aria-label="Calendar view">{(['month', 'week', 'day', 'list'] as View[]).map((v) => <button key={v} role="tab" aria-selected={view === v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>{v}</button>)}</div>
        {view !== 'list' && <><Btn small kind="ghost" icon="chevl" ariaLabel="Previous" onClick={() => nav(-1)} /><b style={{ minWidth: 190, textAlign: 'center' }}>{title}</b><Btn small kind="ghost" icon="chev" ariaLabel="Next" onClick={() => nav(1)} /><Btn small onClick={() => setAnchor(new Date())}>Today</Btn></>}
        <span className="spacer" />
        <select value={plat} onChange={(e) => setPlat(e.target.value)} aria-label="Platform"><option value="">All platforms</option>{PLATFORMS.map((p) => <option key={p}>{p}</option>)}</select>
        <select value={stat} onChange={(e) => setStat(e.target.value)} aria-label="Status"><option value="">All statuses</option>{['draft', 'awaiting_approval', 'scheduled', 'published', 'failed'].map((s) => <option key={s} value={s}>{LABEL[s]}</option>)}</select>
      </div>
      <div className="legend" style={{ marginBottom: 12 }}>{['awaiting_approval', 'scheduled', 'published', 'failed', 'draft'].map((s) => <span key={s}><i style={{ ['--c' as string]: COLOR[s] }} />{LABEL[s]}</span>)}</div>
      {loading ? <Loading /> : <div className="calwrap">
        <div className="calmain">
          {view === 'month' && <div className="cal">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="cal-h">{d}</div>)}{days.map((d) => { const its = inDay(d); return <div key={d.toISOString()} className={`cal-d${d.getMonth() !== anchor.getMonth() ? ' out' : ''}${same(d, new Date()) ? ' today' : ''}`}><button className="cal-n" onClick={() => { setAnchor(d); setView('day'); }} aria-label={`Open ${d.toDateString()}`}>{d.getDate()}</button>{its.slice(0, 3).map(chip)}{its.length > 3 && <button className="linkbtn" style={{ fontSize: 11.5 }} onClick={() => { setAnchor(d); setView('day'); }}>+{its.length - 3} more</button>}</div>; })}</div>}
          {view === 'week' && <div className="calweek">{days.map((d) => <div key={d.toISOString()} className={`wk${same(d, new Date()) ? ' today' : ''}`}><button className="wk-h" onClick={() => { setAnchor(d); setView('day'); }}><span>{d.toLocaleDateString(undefined, { weekday: 'short' })}</span><b>{d.getDate()}</b></button>{inDay(d).map(chip)}{!inDay(d).length && <span className="dim" style={{ fontSize: 12, padding: '4px 6px' }}>—</span>}</div>)}</div>}
          {view === 'day' && <div className="stack">{inDay(anchor).length ? inDay(anchor).map((i) => <button key={i.id} className="dayrow" onClick={() => setOpen(i)} style={{ ['--c' as string]: COLOR[i.status] }}><span className="mono">{hm(i.at!)}</span><Plat p={i.platform} /><span style={{ flex: 1, textAlign: 'left' }}>{i.title.slice(0, 140)}</span><Status color={COLOR[i.status]}>{LABEL[i.status] ?? i.status}</Status></button>) : <p className="muted" style={{ padding: '24px 0' }}>Nothing on this day.</p>}</div>}
          {view === 'list' && <DataTable label="All items" rows={[...dated].sort((a, c) => a.at!.localeCompare(c.at!))} rowKey={(i) => `${i.kind}-${i.id}`} onRow={setOpen} pageSize={15} empty={<span className="muted">Nothing is scheduled, drafted or published yet.</span>} cols={[{ key: 'at', header: 'When', render: (i) => fmtDate(i.at), sort: (a, c) => a.at!.localeCompare(c.at!) }, { key: 'p', header: 'Platform', render: (i) => <span className="hstack nowrap"><Plat p={i.platform} />{i.platform}</span> }, { key: 'c', header: 'Caption', render: (i) => <div style={{ maxWidth: 420, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i.title}</div> }, { key: 's', header: 'Status', render: (i) => <Status color={COLOR[i.status]}>{LABEL[i.status] ?? i.status}</Status> }]} />}
        </div>
        <aside className="calside"><h4 className="sh">Unscheduled drafts ({undated.length})</h4>{undated.length ? <div className="stack sm">{undated.map((i) => <button key={i.id} className="undr" onClick={() => setOpen(i)}><Plat p={i.platform} /><span>{i.title.slice(0, 70)}<small className="dim">{LABEL[i.status] ?? i.status}</small></span></button>)}</div> : <p className="muted" style={{ fontSize: 13 }}>No drafts waiting. Produce drafts from an approved concept in Campaign scoring.</p>}</aside>
      </div>}
      {open && <ItemDrawer b={b} item={open} onClose={() => setOpen(null)} onResched={() => { setResched(open); setOpen(null); }} reload={() => { jobs.reload(); drafts.reload(); }} />}
      {resched?.draft && <ScheduleModal b={b} d={resched.draft} initial={resched.at ?? undefined} onClose={() => { setResched(null); jobs.reload(); }} />}
    </Page>
  );
}

function ItemDrawer({ b, item, onClose, onResched, reload }: { b: string; item: Item; onClose: () => void; onResched: () => void; reload: () => void }) {
  const setTab = useStore((s) => s.setTab); const { run } = useAct(); const j = item.job;
  const edit = () => { if (item.draft) useStore.setState({ seed: { page: 'production', q: item.draft.id } }); setTab('production'); };
  const cancelThen = (then?: () => void) => run('c', () => intel.cancelPost(b, j!.id), 'Pending post cancelled').then(() => { reload(); then ? then() : onClose(); });
  return <Drawer title={item.kind === 'draft' ? 'Draft' : item.kind === 'content' ? 'Published post' : 'Scheduled post'} sub={<span className="hstack"><Tag color={COLOR[item.status]}>{LABEL[item.status] ?? item.status}</Tag><span>{item.platform}</span></span>} onClose={onClose}
    footer={<>{item.url && <a className="btn" href={item.url} target="_blank" rel="noreferrer noopener">Open post ↗</a>}{item.draft && item.kind !== 'content' && <Btn onClick={edit}>Edit draft</Btn>}{j && ['awaiting_approval', 'approved'].includes(j.status) && <><Btn onClick={() => void cancelThen(onResched)}>Reschedule</Btn><Btn kind="danger" onClick={() => void cancelThen()}>Cancel post</Btn></>}{j && ['failed', 'rejected', 'cancelled'].includes(j.status) && item.draft && <Btn kind="primary" onClick={onResched}>Request again</Btn>}{item.kind === 'draft' && item.draft?.qa?.passed && <Btn kind="primary" onClick={onResched}>Schedule…</Btn>}</>}>
    <div className="stack lg">
      {item.at && <dl className="kv"><dt>When</dt><dd>{fmtDate(item.at)}</dd>{j && <><dt>Attempts</dt><dd>{j.attempts}</dd></>}</dl>}
      <p style={{ whiteSpace: 'pre-wrap', fontSize: 15, lineHeight: 1.6 }}>{item.title}</p>
      {j?.error && <Banner kind="bad">{j.error}</Banner>}
      {item.draft?.qa && !item.draft.qa.passed && <Banner kind="warn" action={<Btn small onClick={edit}>Fix in the draft</Btn>}>
        <div className="stack sm"><b>Before this can be scheduled:</b><ul style={{ margin: 0, paddingLeft: 18 }}>{item.draft.qa.checks.filter((c) => !c.passed).map((c) => <li key={c.key}>{c.label}: {c.detail}</li>)}</ul></div>
      </Banner>}
      {j?.status === 'scheduled' && <Banner>This post has been handed to Zernio. To change or cancel it, use Zernio.</Banner>}
      {j?.status === 'awaiting_approval' && <Banner kind="warn" action={<Btn small onClick={() => setTab('approvals')}>Review</Btn>}>Waiting for your approval in Approvals.</Banner>}
    </div></Drawer>;
}
