import { useEffect, useMemo, useState } from 'react';
import type { DraftDto } from '@foundry/shared';
import { useStore } from '../store';
import { Banner, Btn, Empty, Field, Loading, Modal, Status, Tag, ago, fmtDate, ask } from '../ui';
import { intel } from './api';
import { ClaimTag, NeedBrand, Page, PLATFORMS, useAct, useBrand, useLoad } from './common';

const LIMITS: Record<string, [number, number]> = { instagram: [2200, 30], tiktok: [2200, 30], youtube: [5000, 15], twitter: [280, 5], linkedin: [3000, 10], facebook: [63206, 10], threads: [500, 5], pinterest: [500, 20] };
const STATUS: Record<string, [string, string]> = { draft: ['#8a99ab', 'Draft'], qa_failed: ['#e57f78', 'Needs changes'], qa_passed: ['#5fc9b8', 'Ready'], scheduled: ['#74c7e6', 'Scheduled'], published: ['#5fc9b8', 'Published'], failed: ['#e57f78', 'Failed'] };
const Plat = ({ p }: { p: string }) => <span className={`plat ${p}`} aria-hidden>{p.slice(0, 2).toUpperCase()}</span>;

export function ProductionView() { const b = useBrand(); return b ? <Inner b={b} /> : <Page title="Production" sub="Write, review and approve content."><NeedBrand what="content drafts" /></Page>; }

function Inner({ b }: { b: string }) {
  const rev = useStore((s) => s.intelRev); const setTab = useStore((s) => s.setTab);
  const drafts = useLoad(() => intel.drafts(b), [b, rev]); const camps = useLoad(() => intel.campaigns(b), [b, rev]); const seed = useStore((s) => s.seed); const [sel, setSel] = useState<string | null>(seed?.page === 'production' ? seed.q : null); const [filter, setFilter] = useState('');
  const all = (drafts.data ?? []).filter((d) => !filter || d.campaignId === filter); const cur = all.find((d) => d.id === sel) ?? all[0];
  return (
    <Page title="Production" sub="A focused editor for each draft. Ava checks platform limits, restrictions and claims before anything can be scheduled."
      right={<select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Campaign" style={{ width: 'auto' }}><option value="">All campaigns</option>{(camps.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}>
      {drafts.loading && !drafts.data ? <Loading /> : !all.length ? <Empty title="No drafts yet" action={<Btn kind="primary" onClick={() => setTab('studio')}>Open Campaign Studio</Btn>}>Approve a concept in Campaign Studio and choose “Produce drafts”. Nia writes the first version for each platform and Bobo adds an alternative.</Empty> : (
        <div className="prod">
          <nav className="plist" aria-label="Drafts">{all.map((d) => <button key={d.id} className={d.id === cur?.id ? 'on' : ''} onClick={() => setSel(d.id)}><Plat p={d.platform} /><span><b>{(d.caption || 'Untitled').slice(0, 44)}</b><small><span style={{ color: STATUS[d.status]?.[0] }}>● </span>{STATUS[d.status]?.[1] ?? d.status}{d.variantOf ? ' · alternative' : ''}</small></span></button>)}</nav>
          {cur && <Editor key={cur.id} b={b} d={cur} campaign={(camps.data ?? []).find((c) => c.id === cur.campaignId)} reload={drafts.reload} />}
        </div>)}
    </Page>
  );
}

function Editor({ b, d, campaign, reload }: { b: string; d: DraftDto; campaign?: Awaited<ReturnType<typeof intel.campaign>>; reload: () => void }) {
  const brand = useStore((s) => s.brands.find((x) => x.id === b)); const { busy, run } = useAct(); const rev = useStore((s) => s.intelRev);
  const [f, setF] = useState({ caption: d.caption, script: d.script ?? '', shot: d.shotList.join('\n'), alt: d.altText ?? '', media: d.mediaUrl ?? '', platform: d.platform }); const [sched, setSched] = useState(false);
  useEffect(() => { setF({ caption: d.caption, script: d.script ?? '', shot: d.shotList.join('\n'), alt: d.altText ?? '', media: d.mediaUrl ?? '', platform: d.platform }); }, [d.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const revs = useLoad(() => intel.revisions(b, d.id), [b, d.id, d.updatedAt]); const jobs = useLoad(() => intel.publishing(b), [b, rev]); const guides = useLoad(() => intel.guidelines(b), [b]);
  const job = (jobs.data ?? []).find((j) => j.draftId === d.id && ['awaiting_approval', 'approved', 'publishing', 'scheduled', 'published'].includes(j.status));
  const dirty = f.caption !== d.caption || f.script !== (d.script ?? '') || f.shot !== d.shotList.join('\n') || f.alt !== (d.altText ?? '') || f.media !== (d.mediaUrl ?? '') || f.platform !== d.platform; const locked = ['scheduled', 'published'].includes(d.status) || !!job;
  const [limit, maxTags] = LIMITS[f.platform] ?? [2200, 30]; const tags = useMemo(() => [...new Set(f.caption.match(/#[\p{L}\p{N}_]+/gu) ?? [])], [f.caption]); const concept = campaign?.concepts.find((k) => k.id === d.conceptId);
  const save = () => run('save', () => intel.updateDraft(b, d.id, { caption: f.caption, script: f.script || null, shotList: f.shot.split('\n').map((x) => x.trim()).filter(Boolean), altText: f.alt || null, mediaUrl: f.media || null, platform: f.platform }), 'Saved. Ava re-checked the draft.').then(reload);
  const fails = d.qa?.checks.filter((c) => !c.passed) ?? [];
  return (
    <div className="pgrid">
      <div className="pmain">
        <div className="hstack" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <div className="hstack"><select value={f.platform} onChange={(e) => setF({ ...f, platform: e.target.value })} disabled={locked} aria-label="Platform" style={{ width: 'auto' }}>{PLATFORMS.map((p) => <option key={p}>{p}</option>)}</select><Tag color={STATUS[d.status]?.[0]}>{STATUS[d.status]?.[1] ?? d.status}</Tag><span className="dim" style={{ fontSize: 12.5 }}>by {d.author} · {d.method.startsWith('model:') ? 'model' : d.method}</span></div>
          <div className="hstack"><Btn kind="ghost" disabled={!dirty || locked} onClick={() => setF({ caption: d.caption, script: d.script ?? '', shot: d.shotList.join('\n'), alt: d.altText ?? '', media: d.mediaUrl ?? '', platform: d.platform })}>Discard</Btn><Btn kind="primary" disabled={!dirty || locked || busy === 'save'} onClick={() => void save()}>{busy === 'save' ? 'Saving…' : 'Save and review'}</Btn></div></div>
        {locked && <Banner>This draft is {job?.status.replace('_', ' ') ?? d.status}, so it is locked. Cancel the pending post in Calendar to edit it.</Banner>}
        <div className="pedit">
          <div>
            <h4 className="sh">Preview</h4>
            <div className="preview"><div className="pv-h"><span className="logo-sm" aria-hidden>{(brand?.name ?? 'B')[0]}</span><div><b>{brand?.name}</b><small className="dim">{f.platform} · now</small></div></div>
              {f.media ? (/\.(mp4|webm|mov)(\?|$)/i.test(f.media) ? <div className="pv-media">Video · {f.media.split('/').pop()}</div> : <img className="pv-media" src={f.media} alt={f.alt || 'Post media'} />) : <div className="pv-media empty">{d.format === 'text' ? 'Text post' : `No ${d.format.replace('_', ' ')} attached`}</div>}
              <p className="pv-cap">{f.caption.split(/(#[\p{L}\p{N}_]+)/gu).map((t, i) => t.startsWith('#') ? <span key={i} className="pv-tag">{t}</span> : t)}</p></div>
          </div>
          <div className="stack">
            <Field label={`Caption · ${f.caption.length.toLocaleString()} / ${limit.toLocaleString()}`}><textarea rows={8} value={f.caption} disabled={locked} onChange={(e) => setF({ ...f, caption: e.target.value })} aria-invalid={f.caption.length > limit} /></Field>
            <p className="dim" style={{ fontSize: 12.5, margin: '-8px 0 0', color: tags.length > maxTags ? 'var(--red)' : undefined }}>{tags.length} / {maxTags} hashtags{f.caption.length > limit && <span style={{ color: 'var(--red)' }}> · {f.caption.length - limit} characters over the {f.platform} limit</span>}</p>
            <Field label="Media URL" hint="Public https URL of the final image or video. Required before scheduling."><input value={f.media} disabled={locked} onChange={(e) => setF({ ...f, media: e.target.value })} placeholder="https://…" /></Field>
            <Field label="Alt text"><input value={f.alt} disabled={locked} onChange={(e) => setF({ ...f, alt: e.target.value })} /></Field>
          </div>
        </div>
        {(d.format.includes('video') || d.format === 'ugc' || f.script || f.shot) && <div className="grid2" style={{ marginTop: 16 }}><Field label="Script"><textarea rows={6} value={f.script} disabled={locked} onChange={(e) => setF({ ...f, script: e.target.value })} /></Field><Field label="Shot list" hint="One shot per line."><textarea rows={6} value={f.shot} disabled={locked} onChange={(e) => setF({ ...f, shot: e.target.value })} /></Field></div>}
      </div>

      <aside className="pside">
        <section><h4 className="sh">Review by Ava</h4>{dirty && <p className="dim" style={{ fontSize: 12.5 }}>Showing the last saved version.</p>}
          <div className="qa-list">{(d.qa?.checks ?? []).map((c) => <div key={c.key} className={c.passed ? 'ok' : c.severity === 'block' ? 'bad' : 'warn'}>{c.passed ? '✓' : c.severity === 'block' ? '✕' : '!'} {c.label}{!c.passed && <small> — {c.detail}</small>}</div>)}</div>{d.qa && <p className="dim" style={{ fontSize: 12, marginTop: 6 }}>Reviewed {ago(d.qa.reviewedAt)}</p>}</section>
        <section><h4 className="sh">Approval</h4>
          {job ? <div className="stack sm"><Status color={job.status === 'awaiting_approval' ? 'var(--amber)' : 'var(--teal)'}>{job.status.replace(/_/g, ' ')}</Status><div className="dim" style={{ fontSize: 13 }}>{fmtDate(job.scheduledFor)} · {job.platform}</div>{job.status === 'awaiting_approval' && <Btn small onClick={() => useStore.getState().setTab('approvals')}>Review request</Btn>}{job.platformPostUrl && <a href={job.platformPostUrl} target="_blank" rel="noreferrer noopener">View post ↗</a>}</div>
            : <><p className="muted" style={{ fontSize: 13.5, marginTop: 0 }}>{fails.some((c) => c.severity === 'block') ? 'Fix the failed checks first.' : 'Nothing is sent until you approve the exact caption, account and time.'}</p><Btn kind="primary" disabled={!d.qa?.passed || dirty} onClick={() => setSched(true)}>Request approval to schedule</Btn></>}</section>
        <section><h4 className="sh">Brand voice</h4><dl className="kv" style={{ fontSize: 13 }}><dt>Tone</dt><dd>{brand?.tone ?? <span className="dim">not set</span>}</dd><dt>Values</dt><dd>{brand?.values ?? <span className="dim">not set</span>}</dd><dt>Restrictions</dt><dd>{brand?.restrictions ?? <span className="dim">none</span>}</dd></dl>{(guides.data ?? []).length > 0 && <ul className="plain" style={{ marginTop: 8, fontSize: 13 }}>{(guides.data ?? []).map((g) => <li key={g.id}>{g.text}</li>)}</ul>}</section>
        {campaign && <section><h4 className="sh">Campaign objective</h4><p className="muted" style={{ fontSize: 13.5, margin: 0 }}><b style={{ color: 'var(--hi)' }}>{campaign.name}.</b> {campaign.objective}</p></section>}
        {concept && <section><h4 className="sh">Evidence references</h4>{concept.evidence.length ? <ul className="plain" style={{ fontSize: 13 }}>{concept.evidence.map((e) => <li key={e.id}>{e.label}</li>)}</ul> : <p className="dim" style={{ fontSize: 13 }}>This concept cites no evidence.</p>}</section>}
        <section><h4 className="sh">Revision history</h4><ol className="revs">{(revs.data ?? []).map((r, i) => <li key={r.id}><div className="hstack" style={{ justifyContent: 'space-between' }}><span><b style={{ fontWeight: 500 }}>{r.note ?? 'Edit'}</b><div className="dim" style={{ fontSize: 12 }}>{r.author} · {ago(r.createdAt)}</div></span>{i > 0 && !locked && <button className="linkbtn" onClick={async () => { if (!dirty || await ask('Discard unsaved changes and restore this version?')) void run('rs', () => intel.restoreRevision(b, d.id, r.id), 'Revision restored').then(reload); }}>Restore</button>}{i === 0 && <span className="dim" style={{ fontSize: 12 }}>current</span>}</div></li>)}</ol></section>
      </aside>
      {sched && <ScheduleModal b={b} d={d} onClose={() => { setSched(false); reload(); }} />}
    </div>
  );
}

export function ScheduleModal({ b, d, onClose, initial }: { b: string; d: DraftDto; onClose: () => void; initial?: string }) {
  const acc = useLoad(() => intel.accounts(b), [b]); const ok = (acc.data ?? []).filter((a) => a.authorized && a.platform === d.platform); const { run } = useAct();
  const [aid, setAid] = useState(''); const [when, setWhen] = useState(() => { const t = initial ? new Date(initial) : new Date(Date.now() + 86400_000); if (!initial) t.setMinutes(0, 0, 0); return new Date(t.getTime() - t.getTimezoneOffset() * 60000).toISOString().slice(0, 16); });
  useEffect(() => { if (!aid && ok[0]) setAid(ok[0].id); }, [ok.length]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Modal onClose={onClose} label="Request approval"><h2>Request approval to schedule</h2><p className="muted">This creates an approval request. Nothing is sent to Zernio until you approve the exact caption, account and time in Approvals.</p>
    {!ok.length ? <Banner kind="warn">No authorized {d.platform} account is connected to this brand. Connect one in Social Accounts.</Banner> : <div className="stack"><Field label="Account"><select value={aid} onChange={(e) => setAid(e.target.value)}>{ok.map((a) => <option key={a.id} value={a.id}>@{a.handle}</option>)}</select></Field><Field label="When (your local time)"><input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></Field></div>}
    <div className="modal-f"><Btn onClick={onClose}>Cancel</Btn><Btn kind="primary" disabled={!aid} onClick={() => void run('s', () => intel.schedule(b, { draftId: d.id, accountId: aid, scheduledFor: new Date(when).toISOString() }), 'Approval requested. See Approvals.').then((r) => r && onClose())}>Request approval</Btn></div></Modal>;
}
