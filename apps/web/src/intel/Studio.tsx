import { useMemo, useState } from 'react';
import type { CampaignDto, ConceptDto } from '@foundry/shared';
import { useStore } from '../store';
import { Banner, Btn, Card, Empty, Field, Loading, Modal, Tag, ago, ask } from '../ui';
import { intel } from './api';
import { ClaimTag, Conf, NeedBrand, Page, PLATFORMS, useAct, useBrand, useLoad } from './common';

const WLABEL: Record<string, string> = { brandFit: 'Brand fit', audienceResonance: 'Audience resonance', evidenceStrength: 'Evidence strength', culturalRelevance: 'Cultural relevance', distinctiveness: 'Distinctiveness', feasibility: 'Feasibility', brandSafety: 'Brand safety' };
const FORMATS = ['short_video', 'video', 'image', 'carousel', 'meme', 'ugc', 'story', 'text'];
const CAMPAIGN_WORDS: Record<string, string> = { draft: 'Draft', concepts_ready: 'Ideas ready', approved: 'Approved', in_production: 'Being made', completed: 'Done' };
const STATUS_COLOR: Record<string, string> = { draft: '#6b7280', concepts_ready: '#0a1623', approved: '#0f7a24', in_production: '#a35a00', completed: '#0f7a24' };
const words = (s: string) => new Set(s.toLowerCase().match(/[a-z]{4,}/g) ?? []);

export function StudioView() { const b = useBrand(); return b ? <Inner b={b} /> : <Page title="Campaign scoring" sub="Plan campaigns from verified research."><NeedBrand what="campaigns" /></Page>; }

function Inner({ b }: { b: string }) {
  const rev = useStore((s) => s.intelRev); const setTab = useStore((s) => s.setTab); const brand = useStore((s) => s.brands.find((x) => x.id === b));
  const list = useLoad(() => intel.campaigns(b), [b, rev]); const [sel, setSel] = useState<string | null>(null); const [create, setCreate] = useState<{ name: string; objective: string; platforms: string[]; audience: string; timing: string } | null>(null); const { busy, run } = useAct();
  const camps = list.data ?? []; const cur = camps.find((c) => c.id === sel) ?? camps[0];
  return (
    <Page title="Campaign scoring" eyebrow="Older tool" sub="Concepts are built on evidence and compared on an explainable score. The score prioritises ideas; it never predicts reach or virality."
      right={<Btn kind="primary" icon="plus" onClick={() => setCreate({ name: '', objective: '', platforms: ['instagram'], audience: '', timing: '' })}>New campaign</Btn>}>
      {list.loading && !list.data ? <Loading /> : !camps.length ? <Card><Empty title="No campaigns yet" action={<Btn kind="primary" onClick={() => setCreate({ name: '', objective: '', platforms: ['instagram'], audience: '', timing: '' })}>Start a campaign</Btn>} secondary={<Btn onClick={() => setTab('research')}>Open research</Btn>}>Use your brand research to create your first campaign. Give it an objective and Mira proposes concepts that Ava reviews.</Empty></Card> : (
        <div className="studio">
          <nav className="stlist" aria-label="Campaigns">{camps.map((c) => <button key={c.id} className={c.id === cur?.id ? 'on' : ''} onClick={() => setSel(c.id)}><b>{c.name}</b><small>{c.status.replace(/_/g, ' ')} · {c.concepts.length} concept{c.concepts.length === 1 ? '' : 's'}</small></button>)}</nav>
          {cur && <Campaign key={cur.id} b={b} c={cur} brandName={brand?.name ?? ''} reload={list.reload} />}
        </div>)}
      {create && <Modal wide onClose={() => setCreate(null)} label="New campaign"><h2>New campaign</h2>
        <div className="fgrid"><div className="span-6"><Field label="Name"><input value={create.name} onChange={(e) => setCreate({ ...create, name: e.target.value })} placeholder="e.g. Do Nothing Day" /></Field></div><div className="span-6"><Field label="Timing" hint="Optional."><input value={create.timing} onChange={(e) => setCreate({ ...create, timing: e.target.value })} placeholder="e.g. first week of March" /></Field></div>
          <div className="span-12"><Field label="Objective" hint="What should it achieve, and for whom?"><textarea rows={3} value={create.objective} onChange={(e) => setCreate({ ...create, objective: e.target.value })} /></Field></div>
          <div className="span-12"><Field label="Audience for this campaign" hint="Optional. Defaults to the brand's audience."><input value={create.audience} onChange={(e) => setCreate({ ...create, audience: e.target.value })} /></Field></div>
          <div className="span-12"><div className="field"><span>Channels</span><div className="pills">{PLATFORMS.map((p) => <label key={p} className={`pillcheck${create.platforms.includes(p) ? ' on' : ''}`}><input type="checkbox" checked={create.platforms.includes(p)} onChange={(e) => setCreate({ ...create, platforms: e.target.checked ? [...create.platforms, p] : create.platforms.filter((x) => x !== p) })} />{p}</label>)}</div></div></div></div>
        <div className="modal-f"><Btn onClick={() => setCreate(null)}>Cancel</Btn><Btn kind="primary" disabled={!create.name.trim() || create.objective.trim().length < 3 || !!busy} onClick={() => void run('c', () => intel.createCampaign(b, { name: create.name.trim(), objective: create.objective.trim(), brief: { platforms: create.platforms, audience: create.audience || undefined, timing: create.timing || undefined } }), 'Campaign created').then((c) => { setCreate(null); if (c) setSel(c.id); list.reload(); })}>Create</Btn></div></Modal>}
    </Page>
  );
}

function Campaign({ b, c, brandName, reload }: { b: string; c: CampaignDto; brandName: string; reload: () => void }) {
  const { busy, run } = useAct(); const setTab = useStore((s) => s.setTab); const brand = useStore((s) => s.brands.find((x) => x.id === b));
  const [w, setW] = useState<Record<string, number> | null>(null); const [manual, setManual] = useState(false);
  const status = useLoad(() => intel.status(b), [b, c.id]); const aud = useLoad(() => intel.audience(b), [b]); const facts = useLoad(() => intel.facts(b, { status: 'grounded' }), [b]); const themes = useLoad(() => intel.commentSummary(b), [b]); const drafts = useLoad(() => intel.drafts(b, c.id), [b, c.id]); const accounts = useLoad(() => intel.accounts(b), [b]);
  const concepts = c.concepts; const approved = concepts.filter((k) => k.status === 'approved'); const big = approved[0] ?? concepts.filter((k) => k.status === 'proposed')[0];
  const platforms = (c.brief.platforms as string[] | undefined) ?? []; const run0 = status.data?.latestRun;
  const wsum = w ? Object.values(w).reduce((a, x) => a + x, 0) : 100;
  const opp = (facts.data ?? []).filter((f) => f.claimType === 'hypothesis').slice(0, 3); const insights = (aud.data ?? []).filter((i) => i.claimType !== 'stated').slice(0, 3);
  const risks = [...new Set(concepts.flatMap((k) => k.risks))]; const cited = [...new Map(concepts.flatMap((k) => k.evidence).map((e) => [e.id, e])).values()];
  const counter = (k: ConceptDto) => { const cw = words(`${k.title} ${k.idea} ${k.hook ?? ''}`); return (themes.data?.themes ?? []).filter((t) => (t.sentiment < -0.15 || t.objections >= 2) && t.terms.some((x) => cw.has(x))).map((t) => `${t.objections || t.count} comments push back on “${t.theme}”`); };
  const score = (k: ConceptDto, key: string) => k.score.components.find((x) => x.key === key);
  const rows: { label: string; render: (k: ConceptDto) => React.ReactNode }[] = [
    { label: 'Explanation', render: (k) => <><p style={{ margin: 0 }}>{k.idea}</p>{k.hook && <p className="muted" style={{ margin: '6px 0 0' }}>Hook: “{k.hook}”</p>}<div className="hstack" style={{ marginTop: 8 }}><Tag>{k.format.replace('_', ' ')}</Tag>{k.platforms.map((p) => <Tag key={p}>{p}</Tag>)}</div></> },
    { label: 'Audience relevance', render: (k) => <><Conf v={score(k, 'audienceResonance')?.value ?? 0} w={60} /><div className="muted cell-s">{score(k, 'audienceResonance')?.explanation}</div></> },
    { label: 'Brand fit', render: (k) => <><Conf v={score(k, 'brandFit')?.value ?? 0} w={60} /><div className="muted cell-s">{score(k, 'brandFit')?.explanation}</div></> },
    { label: 'Supporting evidence', render: (k) => k.evidence.length ? <ul className="plain cell-s">{k.evidence.slice(0, 3).map((e) => <li key={e.id}>{e.label}</li>)}{k.evidence.length > 3 && <li className="dim">+{k.evidence.length - 3} more</li>}</ul> : <span className="dim">No evidence cited</span> },
    { label: 'Counter-evidence', render: (k) => { const x = counter(k); return x.length ? <ul className="plain cell-s">{x.map((e, i) => <li key={i}>{e}</li>)}</ul> : <span className="dim">None found in collected comments</span>; } },
    ...Object.keys(WLABEL).map((key) => ({ label: WLABEL[key], render: (k: ConceptDto) => { const s = score(k, key); return s ? <span title={s.explanation}><b style={{ fontVariantNumeric: 'tabular-nums' }}>{s.points.toFixed(1)}</b><span className="dim"> / {s.weight}</span></span> : '—'; } })),
    { label: 'Total score', render: (k) => <b style={{ fontSize: 20 }}>{Math.round(k.score.total)}<span className="dim" style={{ fontSize: 13, fontWeight: 400 }}> / 100</span></b> },
    { label: 'Confidence', render: (k) => <span><Tag color={k.score.confidence === 'high' ? '#0f7a24' : k.score.confidence === 'medium' ? '#a35a00' : '#c23526'}>{k.score.confidence}</Tag><div className="dim cell-s">evidence coverage {Math.round(k.score.coverage * 100)}%</div></span> },
    { label: 'Decision', render: (k) => <div className="hstack"><Tag color={k.status === 'approved' ? '#0f7a24' : k.status === 'rejected' ? '#6b7280' : '#a35a00'}>{k.status}</Tag>
      {k.status === 'proposed' && <><Btn small kind="primary" disabled={!!busy} onClick={() => void run('a', () => intel.decideConcept(b, k.id, 'approved'), 'Concept approved').then(reload)}>Approve</Btn><Btn small kind="ghost" disabled={!!busy} onClick={() => void run('r', () => intel.decideConcept(b, k.id, 'rejected'), 'Concept rejected').then(reload)}>Reject</Btn></>}
      {k.status === 'approved' && <Btn small kind="primary" disabled={busy === 'p'} onClick={() => void run('p', () => intel.produce(b, k.id), 'Drafts ready for review').then(() => setTab('production'))}>{busy === 'p' ? 'Mira is drafting…' : 'Produce drafts'}</Btn>}</div> },
  ];
  const Sec = ({ n, title, children }: { n: number; title: string; children: React.ReactNode }) => <section className="docsec"><div className="docn">{String(n).padStart(2, '0')}</div><div><h3>{title}</h3>{children}</div></section>;
  return (
    <div className="stcol">
      <header className="stbrief">
        <div className="hstack" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}><h2>{c.name}</h2><span className="hstack"><Btn small icon="reset" onClick={() => setW({ ...c.weights })}>Score weights</Btn><Btn small kind="ghost" onClick={async () => { if (await ask(`Delete campaign “${c.name}” and its concepts and drafts?`)) void run('d', () => intel.deleteCampaign(b, c.id), 'Campaign deleted').then(reload); }}>Delete</Btn></span></div>
        <dl className="meta"><div><dt>Brand</dt><dd>{brandName}</dd></div><div><dt>Status</dt><dd><Tag color={STATUS_COLOR[c.status]}>{CAMPAIGN_WORDS[c.status] ?? c.status.replace(/_/g, ' ')}</Tag></dd></div><div><dt>Research source</dt><dd>{run0 ? <>{ago(run0.endedAt ?? run0.createdAt)} · <Tag color={run0.coverage?.verdict === 'sufficient' ? '#0f7a24' : run0.coverage?.verdict === 'partial' ? '#a35a00' : '#c23526'}>{run0.coverage?.verdict ?? run0.status}</Tag></> : <span className="dim">No research</span>}</dd></div><div><dt>Approval</dt><dd>{approved.length ? `${approved.length} concept${approved.length === 1 ? '' : 's'} approved` : <span style={{ color: 'var(--amber)' }}>Awaiting your approval</span>}</dd></div></dl>
        {run0?.coverage?.verdict === 'insufficient' && <Banner kind="warn">The latest research found no usable evidence, so scores below rest on very little. Treat them as placeholders.</Banner>}
      </header>
      <Sec n={1} title="Objective"><p className="lead">{c.objective}</p></Sec>
      <Sec n={2} title="Audience"><p className="lead">{(c.brief.audience as string) || brand?.audience || <span className="dim">No audience described.</span>}</p></Sec>
      <Sec n={3} title="Consumer insight">{insights.length ? insights.map((i) => <div className="fact" key={i.id}><div className="hstack nowrap" style={{ alignItems: 'flex-start', gap: 12 }}><span className="fact-s" style={{ flex: 1 }}>{i.statement}{i.sampleSize ? <span className="dim"> · n={i.sampleSize}</span> : null}</span><ClaimTag t={i.claimType} /></div></div>) : <p className="muted">No observed audience insight yet. Collect comments or import them to ground this section.</p>}</Sec>
      <Sec n={4} title="Market opportunity">{opp.length ? opp.map((f) => <div className="fact" key={f.id}><div className="hstack nowrap" style={{ alignItems: 'flex-start', gap: 12 }}><span className="fact-s" style={{ flex: 1 }}>{f.statement}</span><ClaimTag t="hypothesis" /></div></div>) : <p className="muted">No opportunities identified yet. They are hypotheses built from cited facts; run research to generate them.</p>}</Sec>
      <Sec n={5} title="Big idea">{big ? <><h4 className="idea">{big.title}</h4><p className="lead">{big.idea}</p>{big.rationale && <p className="muted">{big.rationale}</p>}<p className="dim" style={{ fontSize: 13 }}>{approved.length ? 'Approved by you.' : 'Proposed — not yet approved.'}</p></> : <p className="muted">No concept yet. Generate concepts below.</p>}</Sec>
      <Sec n={6} title="Creative territories">
        <div className="hstack" style={{ marginBottom: 12 }}><Btn kind="primary" icon="bulb" disabled={busy === 'gen'} onClick={() => void run('gen', () => intel.generate(b, c.id), 'Concepts proposed and scored').then(reload)}>{busy === 'gen' ? 'Mira is thinking…' : 'Generate concepts'}</Btn><Btn onClick={() => setManual(true)} icon="plus">Add your own</Btn></div>
        {!concepts.length ? <Empty compact title="No concepts yet">Mira proposes at least three distinct, evidence-backed concepts; each is scored and waits for your decision.</Empty> : <div className="tbl-wrap"><table className="t cmp concepts"><thead><tr><th />{concepts.map((k) => <th key={k.id}>{k.title}</th>)}</tr></thead><tbody>{rows.map((r) => <tr key={r.label}><th scope="row">{r.label}</th>{concepts.map((k) => <td key={k.id}>{r.render(k)}</td>)}</tr>)}</tbody></table></div>}
        {concepts[0] && <p className="dim" style={{ fontSize: 12.5, marginTop: 10 }}>{concepts[0].score.caveat} Concepts: {concepts.map((k) => k.method.startsWith('model:') ? `by ${k.author}` : k.method).filter((x, i, a) => a.indexOf(x) === i).join(', ')}.</p>}
      </Sec>
      <Sec n={7} title="Execution">{drafts.data?.length ? <p className="lead">{drafts.data.length} draft{drafts.data.length === 1 ? '' : 's'}: {drafts.data.filter((d) => d.qa?.passed).length} passed review, {drafts.data.filter((d) => d.status === 'scheduled').length} scheduled. <button className="linkbtn" onClick={() => setTab('production')}>Open Production</button></p> : <p className="muted">Nothing drafted yet. Approve a concept, then produce drafts.</p>}</Sec>
      <Sec n={8} title="Channels">{platforms.length ? <div className="hstack">{platforms.map((p) => { const a = (accounts.data ?? []).filter((x) => x.platform === p && x.authorized); return <Tag key={p} color={a.length ? '#0f7a24' : '#a35a00'}>{p} · {a.length ? `@${a[0].handle}` : 'no authorized account'}</Tag>; })}</div> : <p className="muted">No channels selected.</p>}</Sec>
      <Sec n={9} title="Risks">{risks.length ? <ul className="plain">{risks.map((r, i) => <li key={i}>{r}</li>)}</ul> : <p className="muted">No risks flagged by the rule-based safety check. Ava still reviews every draft.</p>}</Sec>
      <Sec n={10} title="Evidence">{cited.length ? <ul className="plain">{cited.map((e) => <li key={e.id}>{e.label}</li>)}</ul> : <p className="muted">No concept cites evidence yet.</p>}</Sec>
      {w && <Modal onClose={() => setW(null)} label="Score weights"><h2>Opportunity score weights</h2><p className="muted">Weights must total 100. Concepts are re-scored immediately.</p>{Object.keys(WLABEL).map((k) => <div key={k} className="wrow"><span>{WLABEL[k]}</span><input type="range" min={0} max={60} value={w[k]} onChange={(e) => setW({ ...w, [k]: Number(e.target.value) })} aria-label={WLABEL[k]} style={{ width: '100%' }} /><b>{w[k]}</b></div>)}<p style={{ color: wsum === 100 ? 'var(--teal)' : 'var(--red)' }}>Total {wsum} / 100</p>
        <div className="modal-f"><Btn onClick={() => setW(null)}>Cancel</Btn><Btn kind="primary" disabled={wsum !== 100} onClick={() => void run('w', () => intel.setWeights(b, c.id, w), 'Weights saved; concepts re-scored').then(() => { setW(null); reload(); })}>Save</Btn></div></Modal>}
      {manual && <ManualConcept b={b} c={c} onClose={() => { setManual(false); reload(); }} />}
    </div>
  );
}
function ManualConcept({ b, c, onClose }: { b: string; c: CampaignDto; onClose: () => void }) {
  const [d, setD] = useState({ title: '', idea: '', hook: '', format: 'short_video', platforms: ((c.brief.platforms as string[]) ?? ['instagram']) }); const { run } = useAct(); const facts = useLoad(() => intel.facts(b, { status: 'grounded' }), [b]); const [ids, setIds] = useState<string[]>([]);
  const list = useMemo(() => (facts.data ?? []).filter((f) => f.claimType !== 'hypothesis').slice(0, 80), [facts.data]);
  return <Modal wide onClose={onClose} label="Add concept"><h2>Add your own concept</h2><p className="muted">It is scored with the same transparent rubric as generated concepts. Cite evidence to raise its evidence strength.</p>
    <div className="fgrid"><div className="span-8"><Field label="Title"><input value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} /></Field></div><div className="span-4"><Field label="Format"><select value={d.format} onChange={(e) => setD({ ...d, format: e.target.value })}>{FORMATS.map((f) => <option key={f} value={f}>{f.replace('_', ' ')}</option>)}</select></Field></div>
      <div className="span-12"><Field label="Idea"><textarea rows={3} value={d.idea} onChange={(e) => setD({ ...d, idea: e.target.value })} /></Field></div><div className="span-12"><Field label="Hook"><input value={d.hook} onChange={(e) => setD({ ...d, hook: e.target.value })} /></Field></div>
      <div className="span-12"><Field label={`Evidence (${ids.length} selected)`}><div className="pick">{list.map((f) => <label key={f.id}><input type="checkbox" checked={ids.includes(f.id)} onChange={(e) => setIds(e.target.checked ? [...ids, f.id] : ids.filter((x) => x !== f.id))} /><span><ClaimTag t={f.claimType} /> {f.statement}</span></label>)}{!list.length && <span className="muted">No grounded facts yet.</span>}</div></Field></div></div>
    <div className="modal-f"><Btn onClick={onClose}>Cancel</Btn><Btn kind="primary" disabled={d.title.length < 2 || d.idea.length < 5} onClick={() => void run('m', () => intel.addConcept(b, c.id, { ...d, hook: d.hook || null, factIds: ids }), 'Concept added and scored').then(onClose)}>Add and score</Btn></div></Modal>;
}
