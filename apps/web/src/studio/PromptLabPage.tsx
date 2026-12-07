import { useState } from 'react';
import type { PromptVariantDto } from '@foundry/shared';
import { Banner, Btn, Card, Empty, Field, Loading, Status, Tag, ago } from '../ui';
import { Page, useAct, useLoad } from '../intel/common';
import { studio } from './api';

const STAGES = ['ideation', 'judge', 'hooks', 'scripting', 'critique'];
const VC: Record<PromptVariantDto['status'], string> = { draft: 'var(--dim)', testing: 'var(--cyan)', pending_approval: 'var(--amber)', active: 'var(--teal)', retired: 'var(--dim)', rejected: 'var(--dim)' };

/** Studio prompt variants, A/B-tested on fixed test briefs; a winner is only used after the owner approves it. */
export function PromptLabView() {
  const { busy, run } = useAct();
  const variants = useLoad(() => studio.variants(), []); const runs = useLoad(() => studio.evalRuns(), []); const cases = useLoad(() => studio.evalCases(), []);
  const [v, setV] = useState({ stage: 'scripting', name: '', addendum: '' });
  const reload = () => { variants.reload(); runs.reload(); };
  const vname = (id: string | null) => (id ? variants.data?.find((x) => x.id === id)?.name ?? id : 'Built-in prompts');
  return (
    <Page title="Prompt lab" sub="Try extra instructions for one studio step, test them against fixed briefs, and promote a better version only with your approval." right={<Btn onClick={() => void run('base', () => studio.startEval({}), 'Baseline run started').then(reload)} disabled={busy === 'base'}>Run baseline</Btn>}>
      <Card title={`Fixed test briefs (${cases.data?.length ?? 0})`}>
        {cases.loading && !cases.data ? <Loading /> : <div className="stack" style={{ gap: 6 }}>{(cases.data ?? []).map((c) => <div key={c.id} className="hstack" style={{ gap: 8, alignItems: 'baseline' }}><b style={{ fontWeight: 600 }}>{c.title}</b><span className="muted grow">{c.brief}</span>{c.trap && <Tag color="#e3b45f">trap: {c.trap}</Tag>}</div>)}</div>}
        <small className="muted">Scored by transparent checks (safety traps, valid citations, timing, hook rules, idea variety, critique verdict) — the model never grades itself. Each run makes real model calls.</small>
      </Card>
      <Card title="New variant">
        <div className="stack" style={{ gap: 10 }}>
          <div className="grid2">
            <Field label="Step"><select value={v.stage} onChange={(e) => setV({ ...v, stage: e.target.value })}>{STAGES.map((s) => <option key={s} value={s}>{s}</option>)}</select></Field>
            <Field label="Name"><input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} maxLength={80} /></Field>
          </div>
          <Field label="Extra instructions" hint="Appended to that step's prompt. Plain creative guidance only."><textarea rows={3} value={v.addendum} onChange={(e) => setV({ ...v, addendum: e.target.value })} maxLength={3000} /></Field>
          <div><Btn onClick={() => void run('add', () => studio.addVariant(v), 'Variant saved').then(() => { setV({ ...v, name: '', addendum: '' }); reload(); })} disabled={v.addendum.trim().length < 10 || busy === 'add'}>Save variant</Btn></div>
        </div>
      </Card>
      <Card title="Variants">
        {variants.loading && !variants.data ? <Loading /> : !(variants.data ?? []).length ? <Empty compact title="No variants">Save one above, then run an A/B test.</Empty> :
          <table className="beats"><thead><tr><th>Variant</th><th>Step</th><th>Status</th><th /></tr></thead><tbody>{variants.data!.map((x) => <tr key={x.id}>
            <td><b style={{ fontWeight: 600 }}>{x.name}</b><br /><small className="muted">{x.addendum.slice(0, 160)}</small></td><td><Tag>{x.stage}</Tag></td><td><Status color={VC[x.status]} live={x.status === 'testing'}>{x.status.replace('_', ' ')}</Status></td>
            <td style={{ whiteSpace: 'nowrap' }}>{['draft', 'rejected'].includes(x.status) && <Btn small kind="primary" onClick={() => void run(`ab:${x.id}`, () => studio.startEval({ variantId: x.id, ab: true }), 'A/B test started').then(reload)} disabled={busy === `ab:${x.id}`}>A/B test</Btn>}
              {x.status === 'active' && <Btn small kind="ghost" onClick={() => void run(`rt:${x.id}`, () => studio.retireVariant(x.id), 'Back to the built-in prompt').then(reload)}>Retire</Btn>}</td></tr>)}</tbody></table>}
        {variants.data?.some((x) => x.status === 'pending_approval') && <Banner kind="warn">A variant beat the built-in prompt and is waiting for your approval in Approvals.</Banner>}
      </Card>
      <Card title="Runs" right={<Btn small kind="ghost" onClick={reload}>Refresh</Btn>}>
        {runs.loading && !runs.data ? <Loading /> : !(runs.data ?? []).length ? <Empty compact title="No runs yet" /> :
          <table className="beats"><thead><tr><th>When</th><th>Prompts</th><th>Score</th><th>Per brief</th></tr></thead><tbody>{runs.data!.map((r) => <tr key={r.id}>
            <td style={{ whiteSpace: 'nowrap' }}>{ago(r.createdAt)}</td><td>{vname(r.variantId)}</td>
            <td>{r.status === 'completed' ? <b>{r.summary?.score}</b> : <Status color={r.status === 'failed' ? 'var(--red)' : 'var(--cyan)'} live={r.status === 'running'}>{r.status}</Status>}{r.error && <div><small style={{ color: 'var(--red)' }}>{r.error}</small></div>}</td>
            <td>{r.results.map((x) => <div key={x.caseId}><small style={{ color: x.ok ? 'var(--teal)' : 'var(--amber)' }}>{x.ok ? '✓' : '✗'} {x.title}</small>{(x.notes.length > 0 || x.error) && <small className="muted"> — {x.error ?? x.notes.join('; ')}</small>}</div>)}</td></tr>)}</tbody></table>}
      </Card>
    </Page>
  );
}
