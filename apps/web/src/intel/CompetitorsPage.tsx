import { useState } from 'react';
import { useStore } from '../store';
import { GroupedBars, BarList, C } from '../charts';
import { Banner, Btn, Card, DataTable, Empty, Field, Loading, Modal, Section, Tabs, Tag, ask } from '../ui';
import { intel } from './api';
import { ClaimTag, NeedBrand, Page, useAct, useBrand, useLoad } from './common';

export function CompetitorsView() { const b = useBrand(); return b ? <Inner b={b} /> : <Page title="Competitors" sub="Compare the brand with the competitors you confirm."><NeedBrand what="competitors" /></Page>; }

function Inner({ b }: { b: string }) {
  const rev = useStore((s) => s.intelRev); const setTab = useStore((s) => s.setTab); const { busy, run } = useAct();
  const list = useLoad(() => intel.competitors(b), [b, rev]); const [picked, setPicked] = useState<string[]>([]); const [view, setView] = useState<'overview' | 'positioning' | 'messaging' | 'gaps' | 'content'>('overview'); const [add, setAdd] = useState<{ name: string; domain: string } | null>(null);
  const comps = list.data ?? []; const confirmed = comps.filter((c) => c.status === 'confirmed'); const suggested = comps.filter((c) => c.status === 'suggested');
  const ids = picked.length ? picked.filter((id) => confirmed.some((c) => c.id === id)) : confirmed.slice(0, 3).map((c) => c.id);
  const cmp = useLoad(() => (confirmed.length ? intel.compare(b, ids) : Promise.resolve(null)), [b, ids.join(','), rev, confirmed.length]);
  const toggle = (id: string) => setPicked((p) => { const cur = p.length ? p : ids; return cur.includes(id) ? cur.filter((x) => x !== id) : cur.length >= 3 ? cur : [...cur, id]; });
  const decide = (id: string, st: 'confirmed' | 'rejected') => void run(`d-${id}`, () => intel.decideCompetitor(b, id, st), st === 'confirmed' ? 'Confirmed. Re-run research to analyse its website.' : 'Suggestion rejected');
  const ents = cmp.data?.entities ?? [];
  return (
    <Page title="Competitors" sub="Foundry compares only what it has verified. Suggestions from research wait for your confirmation before they are analysed." right={<Btn kind="primary" icon="plus" onClick={() => setAdd({ name: '', domain: '' })}>Add competitor</Btn>}>
      {list.loading && !list.data ? <Loading /> : !comps.length ? <Card><Empty title="No competitors yet" action={<Btn kind="primary" onClick={() => setAdd({ name: '', domain: '' })}>Add a competitor</Btn>} secondary={<Btn onClick={() => setTab('research')}>Run research</Btn>}>Add competitors by hand, or run research and confirm the ones it suggests. Add a website so Foundry can read their own pages.</Empty></Card> : <>
        {suggested.length > 0 && <Banner kind="warn"><div><b>{suggested.length} suggested competitor{suggested.length === 1 ? '' : 's'} need your decision.</b></div><div className="stack sm" style={{ marginTop: 8 }}>{suggested.map((c) => <div key={c.id} className="hstack" style={{ justifyContent: 'space-between' }}><span><b>{c.name}</b> <span className="muted">{c.rationale}</span></span><span className="hstack"><Btn small kind="primary" disabled={!!busy} onClick={() => decide(c.id, 'confirmed')}>Confirm</Btn><Btn small kind="ghost" disabled={!!busy} onClick={() => decide(c.id, 'rejected')}>Reject</Btn></span></div>)}</div></Banner>}
        <Section title="Compare" sub={`Choose up to three competitors to set beside the brand. ${ids.length} selected.`}>
          <div className="pills" role="group" aria-label="Competitors to compare">{confirmed.map((c) => <label key={c.id} className={`pillcheck${ids.includes(c.id) ? ' on' : ''}`}><input type="checkbox" checked={ids.includes(c.id)} onChange={() => toggle(c.id)} />{c.name}{!c.domain && <span className="dim" style={{ marginLeft: 6 }} title="No website on file">·no site</span>}</label>)}{!confirmed.length && <span className="muted">Confirm a competitor to compare it.</span>}</div>
        </Section>
        {confirmed.length > 0 && <div style={{ marginTop: 24 }}>
          <Tabs label="Comparison" value={view} onChange={setView} tabs={[{ id: 'overview', label: 'Overview' }, { id: 'positioning', label: 'Positioning' }, { id: 'messaging', label: 'Messaging' }, { id: 'gaps', label: 'Content gaps' }, { id: 'content', label: 'Content strategy' }]} />
          {cmp.loading && !cmp.data ? <Loading /> : !cmp.data ? null : <>
            {view === 'overview' && <div className="tbl-wrap"><table className="t cmp"><thead><tr><th />{ents.map((e) => <th key={e.id}>{e.name}{e.kind === 'brand' && <Tag color="#0a1623">your brand</Tag>}</th>)}</tr></thead><tbody>
              <tr><th scope="row">Website</th>{ents.map((e) => <td key={e.id}>{e.domain ? <span className="mono">{e.domain}</span> : <span className="dim">not on file</span>}</td>)}</tr>
              <tr><th scope="row">Verified facts</th>{ents.map((e) => <td key={e.id}>{e.factCount || <span className="dim">none collected</span>}</td>)}</tr>
              <tr><th scope="row">Products found</th>{ents.map((e) => <td key={e.id}>{e.products.length ? e.products.slice(0, 6).join(', ') : <span className="dim">none found</span>}</td>)}</tr>
              <tr><th scope="row">Recurring terms</th>{ents.map((e) => <td key={e.id}>{e.terms.length ? e.terms.slice(0, 5).map((t) => t.term).join(', ') : <span className="dim">—</span>}</td>)}</tr></tbody></table></div>}
            {view === 'positioning' && <div className="cmpcols" style={{ gridTemplateColumns: `repeat(${ents.length}, minmax(0, 1fr))` }}>{ents.map((e) => <Card key={e.id} title={e.name}>{e.positioning.length ? <div>{e.positioning.map((p) => <div className="fact" key={p.id}><div className="hstack nowrap" style={{ alignItems: 'flex-start' }}><span className="fact-s" style={{ flex: 1 }}>{p.statement}</span><ClaimTag t={p.claimType as never} /></div></div>)}</div> : <p className="muted">No positioning statements were extracted. {e.kind === 'competitor' && !e.domain ? 'Add its website, then re-run research.' : 'Run research to collect them.'}</p>}</Card>)}</div>}
            {view === 'messaging' && <Card title="Recurring terms in each brand's own pages" right={<span className="dim" style={{ fontSize: 12.5 }}>mentions across verified facts</span>}>{(() => { const terms = [...new Set(ents.flatMap((e) => e.terms.slice(0, 6).map((t) => t.term)))].slice(0, 10); return terms.length ? <GroupedBars categories={terms} series={ents.map((e, i) => ({ name: e.name, color: [C.cyan, C.amber, C.teal, C.steel][i % 4], values: terms.map((t) => e.terms.find((x) => x.term === t)?.count ?? 0) }))} /> : <p className="muted">Not enough verified text yet to compare messaging.</p>; })()}</Card>}
            {view === 'gaps' && <div className="stack"><p className="muted" style={{ maxWidth: 720 }}>Audience themes from comments, and how often each brand's own verified messaging touches them. A theme nobody addresses is a content gap.</p>
              <DataTable label="Content gaps" rows={cmp.data.gaps} rowKey={(g) => g.theme} pageSize={10} empty={<span className="muted">No audience themes yet. Collect comments first.</span>} cols={[{ key: 't', header: 'Audience theme', render: (g) => <b style={{ fontWeight: 600 }}>{g.theme}</b> }, { key: 'c', header: 'Comments', num: true, sort: (a, c) => a.comments - c.comments, render: (g) => g.comments }, ...ents.map((e) => ({ key: e.id, header: e.name, num: true, render: (g: (typeof cmp.data.gaps)[number]) => g.mentions[e.id] })), { key: 'u', header: 'Gap', render: (g) => g.uncovered ? <Tag color="#a35a00">Uncovered</Tag> : <span className="dim">covered</span> }]} /></div>}
            {view === 'content' && <div className="grid2"><Card title="Competitor content and publishing patterns"><Empty compact title="Not collected">Foundry reads posts only from accounts you authorize, so competitor posting patterns and content strategy are not available. Nothing is estimated in their place.</Empty></Card><Card title="Your own publishing pattern" right={<Btn small onClick={() => setTab('performance')}>Open Growth &amp; Learnings</Btn>}><OwnPattern b={b} /></Card></div>}
            <p className="dim" style={{ fontSize: 12.5, marginTop: 16 }}>{cmp.data.note}</p></>}
        </div>}
        <Section title="All competitors"><DataTable label="Competitors" rows={comps} rowKey={(c) => c.id} pageSize={10} cols={[{ key: 'n', header: 'Name', sort: (a, c) => a.name.localeCompare(c.name), render: (c) => <b style={{ fontWeight: 600 }}>{c.name}</b> }, { key: 'd', header: 'Website', render: (c) => c.domain ? <span className="mono">{c.domain}</span> : <span className="dim">—</span> }, { key: 's', header: 'Status', render: (c) => <Tag color={c.status === 'confirmed' ? '#0f7a24' : c.status === 'suggested' ? '#a35a00' : '#6b7280'}>{c.status}</Tag> }, { key: 'f', header: 'Facts', num: true, render: (c) => c.facts }, { key: 'src', header: 'Source', render: (c) => c.source },
          { key: 'a', header: '', render: (c) => <button className="linkbtn" onClick={async () => { if (await ask(`Remove ${c.name}?`)) void run(`r-${c.id}`, () => intel.deleteCompetitor(b, c.id), 'Removed'); }}>Remove</button> }]} /></Section></>}
      {add && <Modal onClose={() => setAdd(null)} label="Add competitor"><h2>Add competitor</h2><div className="grid2"><Field label="Name"><input value={add.name} onChange={(e) => setAdd({ ...add, name: e.target.value })} /></Field><Field label="Website" hint="e.g. rival.com. Used to read their own pages."><input value={add.domain} onChange={(e) => setAdd({ ...add, domain: e.target.value })} /></Field></div>
        <div className="modal-f"><Btn onClick={() => setAdd(null)}>Cancel</Btn><Btn kind="primary" disabled={!add.name.trim()} onClick={() => void run('add', () => intel.addCompetitor(b, add.name.trim(), add.domain.trim()), 'Competitor added').then(() => setAdd(null))}>Add</Btn></div></Modal>}
    </Page>
  );
}
function OwnPattern({ b }: { b: string }) {
  const p = useLoad(() => intel.performance(b), [b]); const rows = (p.data?.byWeekday ?? []);
  if (p.loading && !p.data) return <Loading />; if (!rows.length) return <p className="muted">Needs at least three posts per weekday.</p>;
  return <BarList rows={rows.map((x) => ({ label: x.key, value: x.medianIndex, sub: `n=${x.n}` }))} fmt={(n) => `${n.toFixed(2)}×`} />;
}
