import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { Banner, Btn, DataTable, Empty, Loading, Status, Tabs, Tag, ago, fmtDate } from '../ui';
import { intel } from './api';
import { ClaimTag, NeedBrand, Page, num, useAct, useBrand, useLoad } from './common';

const mmss = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
export function AnalysisView() { const b = useBrand(); return b ? <Inner b={b} /> : <Page title="Content Analysis" sub="Understand what is inside a video: pacing, hook, speech and how it performed."><NeedBrand what="media analysis" /></Page>; }

/** Media-analysis workspace: player + timeline on the left, linked transcript and analysis on the right. */
function Inner({ b }: { b: string }) {
  const seed = useStore((s) => s.seed); const rev = useStore((s) => s.intelRev);
  const list = useLoad(() => intel.analyses(b), [b]); const caps = useLoad(() => intel.caps(), []); const { busy, run } = useAct(); const fileRef = useRef<HTMLInputElement>(null);
  const [sel, setSel] = useState<string | null>(seed?.page === 'analysis' ? seed.q : null); const [consent, setConsent] = useState(false);
  const items = list.data ?? []; const cur = items.find((a) => a.id === sel) ?? items[0];
  const upload = (file: File) => run('up', () => intel.upload(b, file, { consentCloud: consent }), 'Uploaded. FFmpeg analysis is running.').then((r) => { if (r?.analysisId) setSel(r.analysisId); list.reload(); });
  useEffect(() => { if (items.some((a) => ['queued', 'running'].includes(a.status))) list.reload(); }, [rev]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Page title="Content Analysis" sub="Upload a video or reel. FFmpeg measures it on this machine; nothing leaves it unless you allow it."
      right={<>{items.length > 1 && <select aria-label="Choose media" value={cur?.id ?? ''} onChange={(e) => setSel(e.target.value)} style={{ width: 'auto', maxWidth: 260 }}>{items.map((a) => <option key={a.id} value={a.id}>{a.filename}</option>)}</select>}
        <label className="hstack nowrap" style={{ gap: 6, fontSize: 13 }} title="Allows text derived from this file to be used in research that the configured model can read."><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />Allow model use</label>
        <input ref={fileRef} type="file" accept="video/*,audio/*" hidden onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} /><Btn kind="primary" icon="download" disabled={busy === 'up' || caps.data?.ffmpeg === false} onClick={() => fileRef.current?.click()}>{busy === 'up' ? 'Uploading…' : 'Upload media'}</Btn></>}>
      {caps.data && !caps.data.ffmpeg && <Banner kind="bad">FFmpeg is not installed on the machine running Foundry, so media cannot be analysed.</Banner>}
      {list.loading && !list.data ? <Loading /> : !cur ? <Empty title="No media analysed yet" action={<Btn kind="primary" onClick={() => fileRef.current?.click()}>Upload media</Btn>}>Upload an MP4, MOV or WebM. Foundry never pretends to have analysed media it could not open; failures are shown with the reason.</Empty> : <Workspace key={cur.id} b={b} id={cur.id} status={cur.status} caps={caps.data} />}
    </Page>
  );
}

function Workspace({ b, id, status, caps }: { b: string; id: string; status: string; caps: Awaited<ReturnType<typeof intel.caps>> | null }) {
  const rev = useStore((s) => s.intelRev); const full = useLoad(() => intel.analysisFull(b, id), [b, id, status, rev]); const [tab, setTab] = useState<'transcript' | 'scenes' | 'creative' | 'comments' | 'performance' | 'evidence'>('transcript');
  const vref = useRef<HTMLVideoElement & HTMLAudioElement>(null); const [now, setNow] = useState(0); const [dur, setDur] = useState(0); const x = full.data;
  const seek = (t: number) => { const v = vref.current; if (!v) return; v.currentTime = Math.max(0, t); void v.play().catch(() => { /* autoplay may be blocked */ }); };
  if (!x) return <Loading />;
  const a = x.analysis; const total = dur || Number(a.metadata?.duration ?? 0); const isVideo = x.asset.mime.startsWith('video/');
  const active = a.segments.findIndex((s) => now >= s.start && now < s.end);
  return (
    <div className="aw">
      <div className="aw-main">
        <div className="player">{isVideo ? <video ref={vref} src={intel.mediaUrl(b, x.asset.id)} controls preload="metadata" onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)} onLoadedMetadata={(e) => setDur(e.currentTarget.duration)} aria-label={x.asset.filename} /> : <audio ref={vref} src={intel.mediaUrl(b, x.asset.id)} controls onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)} onLoadedMetadata={(e) => setDur(e.currentTarget.duration)} style={{ width: '100%' }} />}</div>
        {total > 0 && <div className="tline" role="slider" aria-label="Timeline" aria-valuemin={0} aria-valuemax={Math.round(total)} aria-valuenow={Math.round(now)} tabIndex={0} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); seek(((e.clientX - r.left) / r.width) * total); }} onKeyDown={(e) => { if (e.key === 'ArrowRight') seek(now + 2); if (e.key === 'ArrowLeft') seek(now - 2); }}>
          {a.segments.map((s, i) => <i key={i} className={`seg${i === active ? ' on' : ''}`} style={{ left: `${(s.start / total) * 100}%`, width: `${Math.max(0.5, ((s.end - s.start) / total) * 100)}%` }} />)}
          {a.scenes.map((s, i) => <b key={i} className="cut" style={{ left: `${(s.t / total) * 100}%` }} title={`Scene change at ${mmss(s.t)}`} />)}<span className="head" style={{ left: `${(now / total) * 100}%` }} /></div>}
        <div className="hstack" style={{ justifyContent: 'space-between', fontSize: 12.5 }}><span className="mono dim">{mmss(now)} / {mmss(total)}</span><span className="dim"><i className="lgs seg" />speech <i className="lgs cut" />scene change</span></div>
        {a.keyframes.length > 0 && <div className="kstrip" aria-label="Keyframes">{a.keyframes.map((k, n) => <button key={n} onClick={() => seek(k.t)} aria-label={`Jump to ${mmss(k.t)}`}><img src={intel.keyframeUrl(b, a.id, n)} alt="" loading="lazy" /><span>{mmss(k.t)}</span></button>)}</div>}
        <dl className="kv" style={{ marginTop: 16 }}>
          <dt>File</dt><dd>{x.asset.filename} <span className="dim">· {(x.asset.bytes / 1e6).toFixed(1)} MB · uploaded {ago(x.asset.createdAt)}</span></dd>
          <dt>Status</dt><dd><Status color={a.status === 'completed' ? 'var(--teal)' : a.status === 'failed' ? 'var(--red)' : 'var(--cyan)'} live={a.status === 'running'}>{a.status}</Status></dd>
          {a.metadata && <><dt>Duration</dt><dd className="mono">{Number(a.metadata.duration ?? 0).toFixed(1)} s</dd><dt>Frame</dt><dd className="mono">{a.metadata.width ? `${a.metadata.width}×${a.metadata.height} · ${a.metadata.fps} fps` : '—'}</dd><dt>Codecs</dt><dd className="mono">{String(a.metadata.videoCodec ?? '—')} / {String(a.metadata.audioCodec ?? 'no audio')}</dd></>}
        </dl>
        {a.error && <Banner kind="bad">{a.error}</Banner>}
      </div>
      <div className="aw-side">
        <Tabs label="Analysis" value={tab} onChange={setTab} tabs={[{ id: 'transcript', label: 'Transcript' }, { id: 'scenes', label: 'Scenes', count: a.scenes.length }, { id: 'creative', label: 'Creative' }, { id: 'comments', label: 'Comments', count: x.comments.length }, { id: 'performance', label: 'Performance' }, { id: 'evidence', label: 'Evidence' }]} />
        {tab === 'transcript' && (a.segments.length ? <ol className="transcript">{a.segments.map((s, i) => <li key={i}><button className={i === active ? 'on' : ''} onClick={() => seek(s.start)}><span className="mono">{mmss(s.start)}</span><span>{s.text}</span></button></li>)}</ol>
          : a.transcript ? <pre className="srctext">{a.transcript}</pre>
          : <Empty compact title={`Transcript ${a.transcriptStatus ?? 'pending'}`}>{a.transcriptReason ?? 'The transcript is generated after analysis.'}{caps && !caps.transcription ? ` ${caps.transcriptionHelp ?? ''}` : ''}</Empty>)}
        {tab === 'scenes' && <DataTable label="Scene changes" rows={a.scenes} rowKey={(s) => String(s.t)} onRow={(s) => seek(s.t)} pageSize={12} empty={<span className="muted">No scene changes were detected.</span>} cols={[{ key: 't', header: 'Time', mono: true, render: (s) => mmss(s.t), sort: (p, c) => p.t - c.t }, { key: 's', header: 'Change strength', num: true, render: (s) => s.score.toFixed(2), sort: (p, c) => p.score - c.score }]} />}
        {tab === 'creative' && <div className="stack lg"><div><h4 className="sh">Measured</h4>{a.observations.filter((o) => o.claimType === 'observed').map((o, i) => <div className="fact" key={i}><div className="hstack nowrap" style={{ alignItems: 'flex-start' }}><ClaimTag t="observed" /><span className="fact-s">{o.text}</span></div></div>)}{!a.observations.some((o) => o.claimType === 'observed') && <p className="muted">No measurements yet.</p>}</div>
          <div><h4 className="sh">Interpretation</h4>{a.observations.filter((o) => o.claimType !== 'observed').map((o, i) => <div className="fact" key={i}><div className="hstack nowrap" style={{ alignItems: 'flex-start' }}><ClaimTag t={o.claimType} /><span className="fact-s">{o.text}</span></div></div>)}{!a.observations.some((o) => o.claimType !== 'observed') && <p className="muted">No interpretations. These are readings of the measurements, not facts.</p>}</div>
          {a.audio && <dl className="kv"><dt>Mean loudness</dt><dd className="mono">{String(a.audio.meanVolumeDb)} dB</dd><dt>Peak</dt><dd className="mono">{String(a.audio.maxVolumeDb)} dB</dd><dt>Silence</dt><dd className="mono">{a.audio.silenceRatio != null ? `${Math.round(Number(a.audio.silenceRatio) * 100)}%` : '—'}</dd></dl>}</div>}
        {tab === 'comments' && (x.item ? (x.comments.length ? <div className="stack sm">{x.comments.map((c, i) => <div key={i} className="msg"><div>{c.text}</div><small className="dim">{c.lang} · sentiment {c.sentiment.toFixed(2)}{c.question ? ' · question' : ''}{c.objection ? ' · objection' : ''}</small></div>)}</div> : <Empty compact title="No comments collected for this post" />) : <Empty compact title="This file is not linked to a post">Comments and performance appear when the media belongs to a post in your Content Library.</Empty>)}
        {tab === 'performance' && (x.item ? <div className="stack lg"><div><h4 className="sh">Measured</h4><dl className="kv">{Object.entries(x.item.metrics).flatMap(([k, v]) => [<dt key={`k${k}`}>{k}</dt>, <dd key={`v${k}`} className="mono">{num(v)}</dd>])}</dl></div><div><h4 className="sh">Interpretation</h4><p className="muted">Engagement index {x.item.normalized.engagementIndex != null ? `${x.item.normalized.engagementIndex.toFixed(2)}× the account median` : 'not available'}. {x.timeline.length} snapshot(s) preserved{x.timeline[0] ? ` since ${fmtDate(x.timeline[0].at)}` : ''}.</p></div></div> : <Empty compact title="This file is not linked to a post">Metrics are shown only for media attached to a collected post. They are never estimated.</Empty>)}
        {tab === 'evidence' && <EvidenceTab b={b} name={x.asset.filename} />}
      </div>
    </div>
  );
}
function EvidenceTab({ b, name }: { b: string; name: string }) {
  const f = useLoad(() => intel.facts(b, { q: name.replace(/\.[a-z0-9]+$/i, ''), status: 'grounded' }), [b, name]);
  if (f.loading && !f.data) return <Loading />;
  const rows = (f.data ?? []).filter((x) => x.statement.toLowerCase().includes(name.toLowerCase().replace(/\.[a-z0-9]+$/i, '')));
  if (!rows.length) return <Empty compact title="No research facts cite this file yet">Run research (content analysis stage) to record verifiable observations about it.</Empty>;
  return <div>{rows.map((r) => <div className="fact" key={r.id}><div className="hstack nowrap" style={{ alignItems: 'flex-start' }}><ClaimTag t={r.claimType} /><span className="fact-s">{r.statement}</span></div></div>)}</div>;
}
