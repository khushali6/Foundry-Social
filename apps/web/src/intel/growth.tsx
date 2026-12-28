import { useState } from 'react';
import { useStore } from '../store';
import { Btn, Card, Empty, Loading, Section, Tag, ago } from '../ui';
import { intel, req } from './api';
import { useAct, useLoad } from './common';

/* Growth loop: watch time, reference pacing, live trends, the owner's true stories, hook tests and film-it-yourself. */

type Role = 'hook' | 'setup' | 'payoff' | 'cta';
export interface Diagnosis { itemId: string; caption: string; url: string | null; platform: string; publishedAt: string | null; projectTitle: string | null; durationSec: number | null; avgWatchSec: number | null; holdRate: number | null; completionRate: number | null; hold2s: number | null; shareRate: number | null; views: number | null; holdIndex: number | null; dropAt: number | null; beat: { index: number; role: Role; line: string } | null; hookStyle: string | null; verdict: string; fix: string; severity: 'good' | 'ok' | 'weak'; basis: string }
export interface RetentionSummary { posts: number; withData: number; medianHold: number | null; medianHold2s: number | null; medianCompletion: number | null; medianShareRate: number | null; leaveAt: { role: Role; n: number }[]; hookStyles: { style: string; n: number; medianHold: number }[]; diagnoses: Diagnosis[]; note: string }
export interface PatternSummary { videos: number; references: number; ownTop: number; medianShotSec: number | null; medianFirstCutSec: number | null; medianDurationSec: number | null; targetCutSec: number | null; rules: string[]; pending: number; note: string; studies: { assetId: string; filename: string; origin: string; duration: number; cuts: number; avgShotSec: number }[] }
export interface TrendSignal { key: string; label: string; kind: string; source: string; url: string | null; status: 'new' | 'rising' | 'peaking' | 'fading'; firstSeen: string; lastSeen: string; ageDays: number; sightings: number; change: number | null; relevance: number; why: string }
export interface TrendSources { geo: string | null; feeds: string[]; everyHours: number; enabled: boolean; lastRunAt: string | null; lastSummary: string | null }
export interface Story { id: string; question: string; answer: string; used: number; updatedAt: string }
export interface HookVariant { key: string; hook: string; source: 'original' | 'alternative' | 'owner'; style: string; file: string | null; url: string | null; contentItemId: string | null; error: string | null }
export interface HookTest { id: string; projectId: string; round: number; status: 'rendering' | 'ready' | 'posting' | 'collecting' | 'decided' | 'inconclusive' | 'failed'; variants: HookVariant[]; verdict: { winner: string | null; summary: string; results: { key: string; views: number | null; hold2s: number | null; holdRate: number | null; engagementRate: number | null; enough: boolean }[] } | null; nextBrief: string | null; nextProjectId: string | null; error: string | null; createdAt: string }
export interface Shot { index: number; framingLabel: string; say: string; onScreen: string; seconds: number; direction: string; tips: string[]; take: { mediaAssetId: string; filename: string } | null }
export interface ShotList { projectId: string; vertical: boolean; totalSec: number; shots: Shot[]; ready: boolean; general: string[] }

export const growth = {
  retention: (b: string) => req<RetentionSummary>(`/${b}/retention`),
  patterns: (b: string) => req<PatternSummary>(`/${b}/patterns`),
  trends: (b: string) => req<{ sources: TrendSources; trends: TrendSignal[] }>(`/${b}/trend-feeds`),
  setTrendSources: (b: string, s: Partial<TrendSources>) => req<TrendSources>(`/${b}/trend-feeds`, 'PUT', s),
  refreshTrends: (b: string) => req(`/${b}/trend-feeds/refresh`, 'POST', {}),
  pasteTrends: (b: string, text: string, kind: string, source: string) => req<{ added: number }>(`/${b}/trend-feeds/paste`, 'POST', { text, kind, source }),
  stories: (b: string) => req<{ stories: Story[]; open: { key: string; question: string; hint: string }[] }>(`/${b}/stories`),
  saveStory: (b: string, s: { question: string; answer: string; id?: string }) => req<Story[]>(`/${b}/stories`, 'POST', s),
  removeStory: (b: string, id: string) => req<Story[]>(`/${b}/stories/${id}`, 'DELETE'),
  hookTests: (b: string, projectId?: string) => req<HookTest[]>(`/${b}/hook-tests${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ''}`),
  createHookTest: (b: string, projectId: string, hooks: string[]) => req<HookTest>(`/${b}/hook-tests`, 'POST', { projectId, hooks }),
  linkHook: (b: string, id: string, key: string, url: string) => req<HookTest>(`/${b}/hook-tests/${id}/link`, 'POST', { key, url }),
  evaluateHooks: (b: string, id: string) => req<HookTest>(`/${b}/hook-tests/${id}/evaluate`, 'POST', {}),
  nextRound: (b: string, id: string) => req<HookTest>(`/${b}/hook-tests/${id}/next`, 'POST', {}),
  publishHooks: (b: string, id: string, body: { accountId: string; startAt: string; spacingHours: number; mediaUrls: Record<string, string> }) => req<HookTest>(`/${b}/hook-tests/${id}/publish`, 'POST', body),
  hookVideo: (b: string, id: string, key: string, download = false) => `/api/intel/${b}/hook-tests/${id}/video/${key}${download ? '?download=1' : ''}`,
  shots: (b: string, projectId: string) => req<ShotList>(`/${b}/shoot/${projectId}`),
  setTake: (b: string, projectId: string, shot: number, mediaAssetId: string) => req<ShotList>(`/${b}/shoot/${projectId}/${shot}`, 'PUT', { mediaAssetId }),
  editFootage: (b: string, projectId: string) => req<{ jobId: string }>(`/${b}/shoot/${projectId}/edit`, 'POST', {}),
};

const pct = (x: number | null | undefined, d = 0) => (x == null ? '—' : `${(x * 100).toFixed(d)}%`);
const SEV: Record<Diagnosis['severity'], string> = { good: 'var(--teal)', ok: 'var(--muted)', weak: 'var(--amber, #b7791f)' };

/** Growth page: where viewers leave, and why. */
export function WatchTimeSection({ b }: { b: string }) {
  const rev = useStore((s) => s.intelRev); const r = useLoad(() => growth.retention(b), [b, rev]); const s = r.data;
  return <Section title="Watch time" sub="On short video, reach follows how long people keep watching and how often they share, not likes. Where viewers leave is measured; the reason is Ava's reading of the script beat on screen at that moment.">
    {r.loading && !s ? <Loading /> : !s?.withData ? <Card><Empty compact title="No watch-time numbers yet">{s?.note ?? ''} The CSV import reads columns such as “Average watch time”, “Watched full video”, “2s hold”, “Skip rate” and a “retention_curve” column (0:100|1:82|2:64…).</Empty></Card> : <>
      <div className="keyfigs">
        <div className="keyfig"><span>Still watching at 2–3 s</span><b>{pct(s.medianHold2s)}</b><small>median of {s.withData} posts</small></div>
        <div className="keyfig"><span>Of each video watched</span><b>{pct(s.medianHold)}</b><small>average watch ÷ length</small></div>
        <div className="keyfig"><span>Watched to the end</span><b>{pct(s.medianCompletion)}</b><small>completion</small></div>
        <div className="keyfig"><span>Shares per 1,000 views</span><b>{s.medianShareRate == null ? '—' : (s.medianShareRate * 1000).toFixed(1)}</b><small>sends spread a video furthest</small></div>
      </div>
      {s.leaveAt.length > 0 && <p className="muted" style={{ marginTop: 12 }}>Viewers most often leave during the <b>{s.leaveAt[0].role}</b> ({s.leaveAt.map((x) => `${x.role} ${x.n}`).join(', ')}).{s.hookStyles.length > 1 && <> Openings that kept most viewers: {s.hookStyles.slice(0, 3).map((h) => `${h.style.replace('_', ' ')} ${pct(h.medianHold)}`).join(', ')}.</>}</p>}
      <Card><table className="beats"><thead><tr><th>Post</th><th>Kept at 2 s</th><th>Watched</th><th>What happened</th></tr></thead><tbody>
        {s.diagnoses.slice(0, 12).map((d) => <tr key={d.itemId}>
          <td style={{ maxWidth: 260 }}>{d.url ? <a href={d.url} target="_blank" rel="noreferrer noopener">{d.caption.slice(0, 70) || 'Post'}</a> : d.caption.slice(0, 70)}<br /><small className="muted">{d.platform}{d.projectTitle ? ` · ${d.projectTitle}` : ''}</small></td>
          <td className="mono">{pct(d.hold2s)}</td><td className="mono">{pct(d.holdRate)}{d.holdIndex != null && <><br /><small className="muted" style={{ whiteSpace: 'nowrap' }}>{d.holdIndex.toFixed(2)}× usual</small></>}</td>
          <td><span style={{ color: SEV[d.severity], fontWeight: 600 }}>{d.verdict}</span><br /><small>{d.fix}</small><br /><small className="muted">{d.basis}</small></td></tr>)}
      </tbody></table></Card></>}
  </Section>;
}

/** Growth page: pacing measured on reference videos. */
export function PacingSection({ b }: { b: string }) {
  const rev = useStore((s) => s.intelRev); const p = useLoad(() => growth.patterns(b), [b, rev]); const setTab = useStore((s) => s.setTab); const s = p.data;
  return <Section title="What works in your niche" sub="Videos you tag “reference” or “competitor” in the Library (and your own posts that did better than usual) are measured locally: cut length, first cut, first sound, length. The editor cuts at this pace.">
    <Card>{p.loading && !s ? <Loading /> : !s?.rules.length ? <Empty compact title="Not enough reference videos" action={<Btn onClick={() => setTab('library')}>Open Library</Btn>}>{s?.note}</Empty> : <div className="stack">
      <ul style={{ margin: 0, paddingLeft: 18 }}>{s.rules.map((r) => <li key={r}>{r}</li>)}</ul>
      <small className="muted">{s.note}{s.targetCutSec ? ` Cuts in punchy edits: every ${s.targetCutSec.toFixed(1)} s.` : ''}</small></div>}</Card>
  </Section>;
}

const STATUS_COLOR: Record<TrendSignal['status'], string> = { new: 'var(--teal)', rising: 'var(--teal)', peaking: 'var(--cyan, #3b82f6)', fading: 'var(--muted)' };
/** Signals page: live trend feeds with how fast each trend is moving. */
export function LiveTrendsCard({ b }: { b: string }) {
  const rev = useStore((s) => s.intelRev); const { busy, run } = useAct(); const t = useLoad(() => growth.trends(b), [b, rev]);
  const [geo, setGeo] = useState<string | null>(null); const [feed, setFeed] = useState(''); const [paste, setPaste] = useState(''); const [kind, setKind] = useState('sound'); const [src, setSrc] = useState('TikTok Creative Center');
  const s = t.data?.sources; const list = (t.data?.trends ?? []).filter((x) => x.status !== 'fading' || x.relevance >= 0.25).slice(0, 30);
  return <Card title="Live trends" right={s?.lastRunAt ? <small className="muted">Checked {ago(s.lastRunAt)} · every {s.everyHours} h</small> : undefined}>
    {t.loading && !t.data ? <Loading /> : <div className="stack" style={{ gap: 12 }}>
      <small className="muted">Trends spread inside the apps and last a week or two, so the team checks public feeds every few hours and tracks each one: new, rising, peaking or fading. TikTok and Instagram have no public trends feed and are not scraped: paste their trending sounds or hashtags below.</small>
      <div className="hstack" style={{ gap: 8, flexWrap: 'wrap' }}>
        <input style={{ width: 110 }} value={geo ?? s?.geo ?? ''} onChange={(e) => setGeo(e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2))} placeholder="Country" aria-label="Country code for Google Trends (empty = none)" />
        <input style={{ flex: 1, minWidth: 220 }} value={feed} onChange={(e) => setFeed(e.target.value)} placeholder="Add an RSS feed, e.g. https://www.reddit.com/r/Breadit/.rss" aria-label="Feed link" />
        <Btn disabled={busy === 'src'} onClick={() => void run('src', () => growth.setTrendSources(b, { geo: (geo ?? s?.geo ?? '') || null, feeds: [...(s?.feeds ?? []), ...(feed.trim() ? [feed.trim()] : [])], enabled: true }), 'Saved').then(() => { setFeed(''); setGeo(null); t.reload(); })}>Save</Btn>
        <Btn kind="primary" disabled={busy === 'ref' || (!s?.geo && !s?.feeds.length)} onClick={() => void run('ref', () => growth.refreshTrends(b), 'Checking the feeds').then(t.reload)}>Check now</Btn>
      </div>
      {!!s?.feeds.length && <div className="hstack" style={{ gap: 6, flexWrap: 'wrap' }}>{s.feeds.map((f) => <span key={f} className="hstack" style={{ gap: 2 }}><Tag title={f}>{new URL(f).hostname}</Tag><button className="linkbtn" aria-label={`Remove feed ${f}`} onClick={() => void run('src', () => growth.setTrendSources(b, { feeds: s.feeds.filter((x) => x !== f) }), 'Removed').then(t.reload)}>Remove</button></span>)}{s.lastSummary && <small className="muted">{s.lastSummary}</small>}</div>}
      <details className="adv"><summary>Paste a trends list from TikTok Creative Center or Instagram</summary><div className="stack" style={{ gap: 8, marginTop: 8 }}>
        <textarea rows={4} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={'1. Espresso — Sabrina Carpenter\n2. #breadtok\n3. Day in my life as a baker'} aria-label="Pasted trends" />
        <div className="hstack" style={{ gap: 8 }}><select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Kind"><option value="sound">Sounds</option><option value="hashtag">Hashtags</option><option value="format">Formats</option><option value="topic">Topics</option></select>
          <input value={src} onChange={(e) => setSrc(e.target.value)} aria-label="Where from" style={{ flex: 1 }} />
          <Btn disabled={paste.trim().length < 2 || busy === 'paste'} onClick={() => void run('paste', () => growth.pasteTrends(b, paste, kind, src), 'Added').then(() => { setPaste(''); t.reload(); })}>Add</Btn></div></div></details>
      {!list.length ? <Empty compact title="No live trends yet">Choose a country and press Check now, add a feed, or paste a list.</Empty> :
        <table className="beats"><thead><tr><th>Trend</th><th>Status</th><th>Fit</th><th>Seen</th></tr></thead><tbody>{list.map((x) => <tr key={`${x.source}|${x.key}`}>
          <td>{x.url ? <a href={x.url} target="_blank" rel="noreferrer noopener">{x.label}</a> : x.label}<br /><small className="muted">{x.kind} · {x.source.replace(/^pasted:/, 'pasted from ').replace(/^google-trends:/, 'Google Trends ').replace(/^feed:/, '')}</small></td>
          <td><span style={{ color: STATUS_COLOR[x.status], fontWeight: 600 }}>{x.status}</span>{x.change != null && <><br /><small className="muted">{x.change >= 0 ? '+' : ''}{Math.round(x.change * 100)}%</small></>}</td>
          <td className="mono">{Math.round(x.relevance * 100)}%</td><td><small>{x.why}</small></td></tr>)}</tbody></table>}
      <small className="muted">New, rising and peaking trends that fit the brand go into every idea round with their dates; trending sounds are listed in the edit notes, to add in the app when you post.</small>
    </div>}
  </Card>;
}

/** Brand taste: Mira asks for the owner's true stories. */
export function StoriesCard({ b }: { b: string }) {
  const rev = useStore((s) => s.intelRev); const { busy, run } = useAct(); const s = useLoad(() => growth.stories(b), [b, rev]);
  const [q, setQ] = useState<string | null>(null); const [a, setA] = useState('');
  const open = s.data?.open ?? []; const ask = q ?? open[0]?.question ?? '';
  return <Card title="Your true stories" right={<small className="muted">The most specific material the team has</small>}>
    {s.loading && !s.data ? <Loading /> : <div className="stack" style={{ gap: 10 }}>
      <small className="muted">Models drift toward safe, average ideas. A video spreads when it has a specific, surprising, true detail only you know. Mira uses these first in every idea round, quoting your words.</small>
      {open.length > 0 && <div className="stack" style={{ gap: 6 }}>
        <label htmlFor="story-q"><b style={{ fontWeight: 600 }}>Mira asks</b></label>
        <select id="story-q" value={ask} onChange={(e) => setQ(e.target.value)}>{open.map((o) => <option key={o.key} value={o.question}>{o.question}</option>)}</select>
        <textarea rows={3} value={a} onChange={(e) => setA(e.target.value)} placeholder={open.find((o) => o.question === ask)?.hint ?? ''} aria-label="Your answer" maxLength={2000} />
        <div className="hstack" style={{ gap: 8 }}><Btn kind="primary" disabled={a.trim().length < 8 || busy === 'st'} onClick={() => void run('st', () => growth.saveStory(b, { question: ask, answer: a.trim() }), 'Saved').then(() => { setA(''); setQ(null); s.reload(); })}>Save story</Btn>
          {a.trim().length >= 8 && !/\d|[A-Z][a-z]{2,}.*[A-Z][a-z]{2,}|["“]/.test(a) && <small className="muted">Add a number, a name, a time or a quote: specifics are what make it work.</small>}</div></div>}
      {(s.data?.stories ?? []).map((x) => <div key={x.id} className="quote" style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}><div><small className="muted">{x.question}</small><br />{x.answer}{x.used > 0 && <small className="muted"> · used in {x.used} idea round{x.used === 1 ? '' : 's'}</small>}</div>
        <button className="linkbtn" onClick={() => void run(`rm:${x.id}`, () => growth.removeStory(b, x.id)).then(s.reload)}>Remove</button></div>)}
    </div>}
  </Card>;
}

const STATUS_TEXT: Record<HookTest['status'], string> = { rendering: 'Cutting the versions', ready: 'Ready to post', posting: 'Waiting for your approval / posting', collecting: 'Collecting numbers', decided: 'Winner found', inconclusive: 'Too close to call', failed: 'Failed' };
/** Project page: test 3–5 openings of a finished video. */
export function HookTestPanel({ b, projectId }: { b: string; projectId: string }) {
  const rev = useStore((s) => s.intelRev); const { busy, run } = useAct(); const tests = useLoad(() => growth.hookTests(b, projectId), [b, projectId, rev]);
  const [own, setOwn] = useState(''); const [links, setLinks] = useState<Record<string, string>>({});
  const t = tests.data?.[0];
  return <Card title="Test openings" right={t ? <Tag>{STATUS_TEXT[t.status]}</Tag> : undefined}>
    <div className="stack" style={{ gap: 10 }}>
      <small className="muted">The first two seconds decide whether a video is watched. Ovelle re-cuts this video with 3–5 different opening lines on screen (free, from the same clips; the voice-over stays the same, so pick lines that fit what is said). Post them a day apart; once each has 200+ views, the opening that kept most viewers becomes the next brief.</small>
      {(!t || ['decided', 'inconclusive', 'failed'].includes(t.status)) && <div className="stack" style={{ gap: 6 }}>
        <textarea rows={2} value={own} onChange={(e) => setOwn(e.target.value)} placeholder="Your own openings to try, one a line (optional)" aria-label="Your own openings" />
        <Btn kind="primary" disabled={busy === 'ht'} onClick={() => void run('ht', () => growth.createHookTest(b, projectId, own.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 4)), 'Cutting the versions').then(() => { setOwn(''); tests.reload(); })}>{t ? 'Test again' : 'Test openings'}</Btn></div>}
      {t && <>
        {t.error && <small style={{ color: 'var(--red)' }}>{t.error}</small>}
        <table className="beats"><thead><tr><th /><th>Opening</th><th>Video</th><th>Posted at</th><th>Result</th></tr></thead><tbody>{t.variants.map((v) => { const r = t.verdict?.results.find((x) => x.key === v.key); return <tr key={v.key}>
          <td><b>{v.key}</b>{t.verdict?.winner === v.key && <Tag color="#0f7a24">winner</Tag>}</td>
          <td>{v.hook}<br /><small className="muted">{v.source === 'original' ? 'as made' : v.source === 'owner' ? 'yours' : 'alternative'} · {v.style.replace('_', ' ')}</small></td>
          <td>{v.file ? <a href={growth.hookVideo(b, t.id, v.key, true)}>Download</a> : v.error ? <small style={{ color: 'var(--red)' }}>{v.error.slice(0, 80)}</small> : '…'}</td>
          <td>{v.url ? <a href={v.url} target="_blank" rel="noreferrer noopener">post</a> : v.file && ['ready', 'collecting', 'posting'].includes(t.status) ? <div className="hstack" style={{ gap: 4 }}><input style={{ width: 170 }} value={links[v.key] ?? ''} onChange={(e) => setLinks({ ...links, [v.key]: e.target.value })} placeholder="https://… link of the post" aria-label={`Link of version ${v.key}`} />
            <Btn small disabled={!links[v.key]?.startsWith('https://')} onClick={() => void run(`l:${v.key}`, () => growth.linkHook(b, t.id, v.key, links[v.key]), 'Linked').then(tests.reload)}>Link</Btn></div> : '—'}</td>
          <td className="mono">{r ? <>{r.views ?? '—'} views<br />{pct(r.hold2s ?? r.holdRate)} kept</> : '—'}</td></tr>; })}</tbody></table>
        {t.verdict && <p style={{ margin: 0 }}>{t.verdict.summary}</p>}
        <div className="hstack" style={{ gap: 8 }}>
          {['posting', 'collecting', 'inconclusive'].includes(t.status) && <Btn onClick={() => void run('ev', () => growth.evaluateHooks(b, t.id)).then(tests.reload)}>Read the numbers again</Btn>}
          {t.status === 'decided' && !t.nextProjectId && <Btn kind="primary" onClick={() => void run('nx', () => growth.nextRound(b, t.id), 'Next video started from the winner').then(tests.reload)}>Make the next video from the winner</Btn>}
          {t.nextProjectId && <small className="muted">Next video started (planning only; production still needs your approval).</small>}
        </div>
        <small className="muted">Post each version yourself and paste its link, then sync the account or import the export with watch time. Nothing is posted for you.</small>
      </>}
    </div>
  </Card>;
}

/** Project page: film it yourself from a shot list. */
export function ShootPanel({ b, projectId }: { b: string; projectId: string }) {
  const rev = useStore((s) => s.intelRev); const { busy, run } = useAct(); const l = useLoad(() => growth.shots(b, projectId), [b, projectId, rev]);
  const upload = (shot: number, f: File) => run(`up:${shot}`, async () => { const r = await intel.upload(b, f, { rightsConfirmed: true, tags: ['own footage'] }); return growth.setTake(b, projectId, shot, r.asset.id); }, 'Clip added').then(l.reload);
  const s = l.data;
  return <Card title="Film it yourself" right={s ? <small className="muted">{s.shots.length} shots · about {Math.round(s.totalSec)} s · {s.vertical ? 'upright' : 'sideways'}</small> : undefined}>
    {l.loading && !s ? <Loading /> : !s ? <Empty compact title="No shot list">{l.error ?? 'Write the script first.'}</Empty> : <div className="stack" style={{ gap: 10 }}>
      <small className="muted">The most-watched small-business videos are a real person on a phone. Film each shot below, upload one clip per shot, and Ovelle edits them (fast cuts, captions, loudness) with your own sound. Free: nothing is generated.</small>
      <ul style={{ margin: 0, paddingLeft: 18 }}>{s.general.map((g) => <li key={g}><small>{g}</small></li>)}</ul>
      <table className="beats"><thead><tr><th>Shot</th><th>Film</th><th>Say</th><th>Clip</th></tr></thead><tbody>{s.shots.map((x) => <tr key={x.index}>
        <td><b>{x.index}</b><br /><small className="muted">{x.seconds} s</small></td>
        <td><b style={{ fontWeight: 600 }}>{x.framingLabel}</b><br /><small>{x.direction}</small><br /><small className="muted">{x.tips.join(' ')}</small></td>
        <td>{x.say || <small className="muted">(no words)</small>}{x.onScreen && <><br /><small className="muted">On screen: {x.onScreen}</small></>}</td>
        <td>{x.take ? <small>{x.take.filename}</small> : null}<br /><label className="linkbtn" style={{ cursor: 'pointer' }}>{busy === `up:${x.index}` ? 'Uploading…' : x.take ? 'Replace' : 'Upload clip'}<input type="file" accept="video/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(x.index, f); e.target.value = ''; }} /></label></td></tr>)}</tbody></table>
      <div><Btn kind="primary" disabled={!s.ready || busy === 'ed'} onClick={() => void run('ed', () => growth.editFootage(b, projectId), 'Editing your footage').then(l.reload)}>Edit my footage</Btn>{!s.ready && <small className="muted"> Upload a clip for every shot first.</small>}</div>
    </div>}
  </Card>;
}
