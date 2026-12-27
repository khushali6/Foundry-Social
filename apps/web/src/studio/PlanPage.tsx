import { useState } from 'react';
import type { ContentPlanDto } from '@ovelle/shared';
import { useStore } from '../store';
import { Banner, Btn, Card, Empty, Field, Loading, Status, Tag, ago } from '../ui';
import { NeedBrand, Page, useAct, useBrand, useLoad } from '../intel/common';
import { studio } from './api';

const PLATFORMS = ['instagram', 'linkedin', 'tiktok', 'youtube'];
const COLOR: Record<string, string> = { drafting: 'var(--cyan)', awaiting_approval: 'var(--amber)', approved: 'var(--teal)', completed: 'var(--teal)', rejected: 'var(--dim)', failed: 'var(--red)' };

const PLATFORM_LABEL: Record<string, string> = { instagram: 'Instagram', linkedin: 'LinkedIn', tiktok: 'TikTok', youtube: 'YouTube', facebook: 'Facebook', x: 'X', threads: 'Threads', pinterest: 'Pinterest' };
export function PlanView() { const b = useBrand(); return b ? <Inner b={b} /> : <Page title="Campaigns" sub="A week of posts, approved as one plan."><NeedBrand what="a weekly plan" /></Page>; }

function Inner({ b }: { b: string }) {
  const { busy, run } = useAct();
  const plans = useLoad(() => studio.plans(b), [b]);
  const [posts, setPosts] = useState('5'); const [platforms, setPlatforms] = useState<string[]>(['instagram']); const [focus, setFocus] = useState(''); const [budget, setBudget] = useState('');
  const draft = () => run('draft', () => studio.draftPlan(b, { posts: Number(posts), platforms, focus: focus.trim() || undefined, budgetUsd: budget.trim() ? Number(budget) : null }), 'Mira is planning the week').then(() => plans.reload());
  const list = plans.data ?? [];
  return (
    <Page title="Campaigns" sub="Mira drafts a week of posts from your evidence and feedback. You approve the plan once; each post still stops for script approval before anything paid is made.">
      <div className="pl-split">
      <Card title="Plan next week">
        <div className="stack" style={{ gap: 12 }}>
          <div className="stack" style={{ gap: 12 }}>
            <Field label="Posts (3 to 7)"><input type="number" min={3} max={7} value={posts} onChange={(e) => setPosts(e.target.value)} /></Field>
            <Field label="Weekly budget, USD (optional)" hint="Split evenly across the posts as their spending caps."><input type="number" min={0} value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="No cap" /></Field>
            <Field label="Focus (optional)"><input value={focus} onChange={(e) => setFocus(e.target.value)} maxLength={400} placeholder="e.g. launch of the travel size" /></Field>
          </div>
          <div className="chips" role="group" aria-label="Platforms">{PLATFORMS.map((p) => <label key={p} className={`chipcheck${platforms.includes(p) ? ' on' : ''}`}><input type="checkbox" checked={platforms.includes(p)} onChange={() => setPlatforms((xs) => xs.includes(p) ? xs.filter((x) => x !== p) : [...xs, p])} />{PLATFORM_LABEL[p] ?? p}</label>)}</div>
          <div><Btn kind="primary" onClick={() => void draft()} disabled={busy === 'draft' || !platforms.length}>{busy === 'draft' ? 'Starting…' : 'Draft the plan'}</Btn></div>
        </div>
      </Card>
      <section className="pl-list" aria-labelledby="pl-h"><h2 id="pl-h" className="pl-h">Plans</h2>
        {plans.loading && !plans.data ? <Loading /> : !list.length ? <><p className="hm-note">No plans yet. A plan lists one post per day; you approve it as a whole, then each post's script on its own.</p>
          <ol className="idea-steps pl-steps">
            <li><span className="n">1</span><b>Mira drafts the week</b><p>One post per day, built from your X-Ray evidence and what worked before.</p></li>
            <li><span className="n">2</span><b>You approve the plan</b><p>Once, as a whole. Change the days or the focus first if you like.</p></li>
            <li><span className="n">3</span><b>Each script stops for you</b><p>Nothing is filmed or paid for until you approve that post’s script and cost.</p></li>
          </ol></> : list.map((p) => <PlanCard key={p.id} b={b} p={p} reload={plans.reload} />)}
      </section>
      </div>
    </Page>
  );
}

function PlanCard({ b, p, reload }: { b: string; p: ContentPlanDto; reload: () => void }) {
  const { busy, run } = useAct(); const setTab = useStore((s) => s.setTab); const open = useStore((s) => s.openProject);
  const waiting = p.items.filter((i) => i.projectStatus === 'awaiting_approval').length;
  return (
    <Card title={`Week of ${p.weekStart}`} right={<Status color={COLOR[p.status] ?? 'var(--dim)'} live={p.status === 'drafting'}>{p.status.replace('_', ' ')}</Status>}>
      <div className="stack" style={{ gap: 10 }}>
        {p.rationale && <p style={{ margin: 0 }}>{p.rationale}</p>}
        {p.error && <Banner kind="bad">{p.error}</Banner>}
        {p.status === 'awaiting_approval' && <Banner kind="warn" action={<Btn small kind="primary" onClick={() => setTab('approvals')}>Review in Approvals</Btn>}>Drop or reword posts below, then approve the plan once. Each change re-issues the approval so you approve exactly what runs.</Banner>}
        <table className="beats"><thead><tr><th>Day</th><th>Post</th><th>Why</th><th /></tr></thead><tbody>
          {p.items.map((i) => <tr key={i.id} style={{ opacity: i.status === 'removed' ? 0.45 : 1 }}>
            <td style={{ whiteSpace: 'nowrap' }}>{new Date(`${i.day}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}<br /><small className="muted">{i.platform}</small></td>
            <td>{i.brief}<div className="hstack" style={{ gap: 6, flexWrap: 'wrap', marginTop: 4 }}><Tag>{i.preset.replace(/_/g, ' ')}</Tag>{i.deliverables.map((d) => <Tag key={d}>{d}</Tag>)}{i.durationSec ? <Tag>{i.durationSec}s</Tag> : null}{i.archetype && <Tag>{i.archetype.replace(/_/g, ' ')}</Tag>}</div></td>
            <td><small className="muted">{i.why || '—'}{i.evidence.length ? ` · ${i.evidence.length} evidence` : ' · no evidence'}</small></td>
            <td style={{ whiteSpace: 'nowrap' }}>
              {p.status === 'awaiting_approval' && <Btn small kind="ghost" onClick={() => void run(`i:${i.id}`, () => studio.setPlanItem(b, p.id, i.id, { removed: i.status !== 'removed' }), i.status === 'removed' ? 'Restored' : 'Dropped').then(reload)} disabled={busy === `i:${i.id}`}>{i.status === 'removed' ? 'Restore' : 'Drop'}</Btn>}
              {i.projectId && <Btn small onClick={() => { open(i.projectId); setTab('create'); }}>{i.projectStatus?.replace('_', ' ') ?? 'Open'}</Btn>}
            </td></tr>)}
        </tbody></table>
        {waiting > 0 && <div className="hstack" style={{ gap: 8 }}><Btn kind="primary" onClick={() => void run('all', () => studio.approveScripts(b, p.id), 'Scripts approved').then(reload)} disabled={busy === 'all'}>Approve all {waiting} waiting script{waiting === 1 ? '' : 's'}</Btn>
          <small className="muted">Scripts with blocked claims are skipped and stay for individual review.</small></div>}
        <small className="dim">Created {ago(p.createdAt)}</small>
      </div>
    </Card>
  );
}
