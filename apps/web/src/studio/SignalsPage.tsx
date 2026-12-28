import { useState } from 'react';
import type { WatchDto } from '@ovelle/shared';
import { Banner, Btn, Card, Empty, Loading, Status, Tag, ago } from '../ui';
import { NeedBrand, Page, useAct, useBrand, useLoad } from '../intel/common';
import { studio, type MinedGroup } from './api';
import { LiveTrendsCard } from '../intel/growth';

export function SignalsView() { const b = useBrand(); return b ? <Inner b={b} /> : <Page title="Signals" sub="Research watches, audience pains and search."><NeedBrand what="signals" /></Page>; }

const KINDS: { kind: WatchDto['kind']; label: string; what: string }[] = [
  { kind: 'trends', label: 'Trend watch', what: 'Re-runs the trends stage: only trends with a dated, linked source are kept.' },
  { kind: 'competitors', label: 'Competitor watch', what: 'Re-reads confirmed competitors’ websites and records what changed, with quotes.' },
];

function Inner({ b }: { b: string }) {
  const { busy, run } = useAct();
  const watches = useLoad(() => studio.watches(b), [b]); const mined = useLoad(() => studio.mined(b), [b]);
  const [q, setQ] = useState(''); const [res, setRes] = useState<Awaited<ReturnType<typeof studio.search>> | null>(null);
  const search = () => run('q', async () => { const r = await studio.search(b, q.trim()); setRes(r); return r; });
  return (
    <Page title="Signals" sub="Scheduled research watches, audience pains and search across this brand's knowledge.">
      <Card title="Scheduled watches">
        {watches.loading && !watches.data ? <Loading /> : <table className="beats"><thead><tr><th>Watch</th><th>Every</th><th>Last run</th><th /></tr></thead><tbody>
          {KINDS.map((k) => { const w = (watches.data ?? []).find((x) => x.kind === k.kind); return <tr key={k.kind}>
            <td><b style={{ fontWeight: 600 }}>{k.label}</b><br /><small className="muted">{k.what}</small></td>
            <td>{w ? <select value={w.everyHours} onChange={(e) => void run(`w:${k.kind}`, () => studio.setWatch(b, k.kind, { everyHours: Number(e.target.value), enabled: w.enabled }), 'Saved').then(watches.reload)}>{[24, 72, 168, 336].map((h) => <option key={h} value={h}>{h < 168 ? `${h / 24} day${h === 24 ? '' : 's'}` : `${h / 168} week${h === 168 ? '' : 's'}`}</option>)}</select> : '—'}</td>
            <td>{w?.lastRunAt ? <span>{ago(w.lastRunAt)} {w.lastRunStatus && <Status color={w.lastRunStatus === 'completed' ? 'var(--teal)' : 'var(--cyan)'}>{w.lastRunStatus}</Status>}<br /><small className="muted">{w.lastSummary}</small></span> : <small className="muted">{w?.lastSummary ?? 'Never'}</small>}</td>
            <td>{w ? <Btn small kind={w.enabled ? 'ghost' : 'primary'} onClick={() => void run(`w:${k.kind}`, () => studio.setWatch(b, k.kind, { everyHours: w.everyHours, enabled: !w.enabled }), w.enabled ? 'Paused' : 'Resumed').then(watches.reload)}>{w.enabled ? 'Pause' : 'Resume'}</Btn>
              : <Btn small kind="primary" onClick={() => void run(`w:${k.kind}`, () => studio.setWatch(b, k.kind, { everyHours: 168 }), 'Watch on — first run within 15 minutes').then(watches.reload)}>Turn on (weekly)</Btn>}</td></tr>; })}
        </tbody></table>}
        <small className="muted">A watch never starts while another research run for this brand is in progress; it tries again an hour later. Trends need a web-search key in Providers.</small>
      </Card>

      <LiveTrendsCard b={b} />

      <Card title="What your audience says" right={mined.data ? <small className="muted">{mined.data.total} comments · {mined.data.method}</small> : undefined}>
        {mined.loading && !mined.data ? <Loading /> : !mined.data?.total ? <Empty compact title="No comments yet">Sync a connected account or import a CSV export in Social Accounts.</Empty> :
          <div className="grid3">{([['Pains', mined.data.pains], ['Questions', mined.data.questions], ['Objections', mined.data.objections]] as [string, MinedGroup[]][]).map(([label, groups]) => <div key={label}>
            <b style={{ fontWeight: 600 }}>{label}</b>
            {!groups.length ? <p className="muted" style={{ fontSize: 13 }}>None found.</p> : <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{groups.map((g) => <li key={g.topic} style={{ marginBottom: 6 }}><span>{g.topic}</span> <Tag>{g.count}</Tag>{g.examples[0] && <div><small className="muted">“{g.examples[0]}”</small></div>}</li>)}</ul>}
          </div>)}</div>}
        <small className="muted">These feed the studio's evidence pack as audience pains, questions and objections — counted from real comments, with examples.</small>
      </Card>

      <Card title="Search by meaning">
        <div className="stack" style={{ gap: 10 }}>
          <div className="hstack" style={{ gap: 8 }}><input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && q.trim()) void search(); }} placeholder="e.g. people who have no time in the morning" aria-label="Search" />
            <Btn kind="primary" onClick={() => void search()} disabled={!q.trim() || busy === 'q'}>{busy === 'q' ? 'Searching…' : 'Search'}</Btn></div>
          {res && <><small className="muted">Using {res.model}. Choose an embedding model in Settings for better matches on synonyms.</small>
            {!res.hits.length ? <Banner kind="warn">Nothing similar found.</Banner> : <table className="beats"><thead><tr><th>Kind</th><th>Item</th><th>Similarity</th></tr></thead><tbody>{res.hits.map((h) => <tr key={`${h.kind}:${h.id}`}><td><Tag>{h.kind}</Tag></td><td>{h.label}</td><td>{Math.round(h.score * 100)}%</td></tr>)}</tbody></table>}</>}
        </div>
      </Card>
    </Page>
  );
}
