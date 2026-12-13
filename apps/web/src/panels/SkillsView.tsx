import { useState } from 'react';
import type { SkillDto } from '@foundry/shared';
import { api } from '../api';
import { useStore } from '../store';
import { Portrait } from '../art';
import { Btn, Card, Empty, Loading, PageHeader, Tag, useAsync } from '../ui';
import { Icon } from '../office/icons';

/** Mission templates: starting points that pre-fill the New mission box. Nothing runs until you press Start. */
const TEMPLATES = [
  { id: 'research', icon: 'search', name: 'Startup Research Team', tag: 'Research & analyse', agents: ['mira', 'noah', 'ava', 'leo'], prompt: 'Research 20 AI startups in the agent-tooling space. For each, find the founders, what the product does and its pricing, with source URLs for every claim. Have the reviewer check sources, then deliver a comparison report. Ask me before sending any email.' },
  { id: 'marketing', icon: 'rocket', name: 'Marketing Agency', tag: 'Create & launch', agents: ['mira', 'bobo', 'nia', 'ava', 'leo'], prompt: 'Plan and draft a launch campaign for our new product: positioning, three creative concepts, a week of social posts and a launch email draft. Have the reviewer check tone and claims, then deliver the campaign pack.' },
  { id: 'dev', icon: 'chart', name: 'Developer Team', tag: 'Build & deliver', agents: ['mira', 'noah', 'ava', 'leo'], prompt: 'Write a technical brief for adding single sign-on to our web app: compare three approaches, list risks, propose a rollout plan and draft the implementation checklist. Cite sources for any security claims.' },
];

export function SkillsView() {
  const [tab, setTab] = useState<'skills' | 'templates' | 'team'>('skills');
  const { data: skills, error, loading } = useAsync<SkillDto[]>(() => api.skills(), []);
  const agents = useStore((s) => s.agents); const order = useStore((s) => s.order); const setTab2 = useStore((s) => s.setTab);
  return (
    <div className="view"><div className="view-inner">
      <PageHeader title="Skills & Teams" sub="Extend the team with reusable skills (versioned instructions an agent loads when relevant), start from a mission template, and see who is on the team." right={<Btn onClick={() => setTab2('harness')}>Edit skills in Harness Lab</Btn>} />
      <div className="segmented" role="tablist" style={{ alignSelf: 'flex-start' }}>{([['skills', 'Skill Library'], ['templates', 'Team Templates'], ['team', 'Your Team']] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'skills' && (loading && !skills ? <Loading label="Loading skills…" /> : error ? <div className="banner bad">{error}</div> : !skills?.length ? <Empty art="skill" title="No skills yet">Create one in the Harness Lab; it becomes available to the agents you attach it to.</Empty> : (
        <div className="grid3">{skills.map((s) => (
          <Card key={s.id} title={s.name} right={<Tag color={s.builtin ? '#505cf9' : '#b5520a'}>{s.builtin ? 'built-in' : 'custom'}</Tag>}>
            <p className="muted" style={{ margin: '0 0 12px', minHeight: 38 }}>{s.description}</p>
            <div className="hstack" style={{ justifyContent: 'space-between' }}>
              <div className="hstack" style={{ gap: 4 }}>{s.agents.length ? s.agents.map((id) => agents[id] && <Portrait key={id} look={agents[id].appearance} size={26} />) : <small>not attached to any agent</small>}</div>
              <small className="mono">v{s.activeVersion.version}</small>
            </div>
          </Card>))}
          <button className="list-item" onClick={() => setTab2('harness')} style={{ borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center', minHeight: 150, color: 'var(--muted)' }}><span style={{ fontSize: 30, color: 'var(--cyan)' }}>＋</span><b style={{ fontFamily: 'var(--font-head)', color: 'var(--hi)' }}>Create your own</b><small>in Harness Lab → Skills</small></button>
        </div>))}
      {tab === 'templates' && (
        <div className="grid3">{TEMPLATES.map((t) => { const G = Icon[t.icon]; return (
          <Card key={t.id}>
            <div className="hstack" style={{ gap: 12, marginBottom: 10 }}><span style={{ width: 44, height: 44, borderRadius: 14, display: 'grid', placeItems: 'center', fontSize: 24, color: 'var(--cyan)', background: 'rgba(80,92,249,.1)', border: '1px solid var(--line-cyan)' }}><G /></span><div><b style={{ fontFamily: 'var(--font-head)', fontSize: 16 }}>{t.name}</b><div><small>{t.tag}</small></div></div></div>
            <p className="muted" style={{ margin: '0 0 12px', fontSize: 12.5 }}>{t.prompt.slice(0, 150)}…</p>
            <div className="hstack" style={{ justifyContent: 'space-between' }}><div className="hstack" style={{ gap: 4 }}>{t.agents.map((id) => agents[id] && <Portrait key={id} look={agents[id].appearance} size={26} />)}</div><Btn small kind="primary" onClick={() => useStore.getState().requestCompose(t.prompt)}>Use template</Btn></div>
          </Card>); })}
          <div className="state" style={{ border: '1px dashed var(--line)', borderRadius: 16 }}><b>Templates only pre-fill the mission</b><p>Mira still plans the work and assigns it to whoever is best suited; nothing starts until you press Start.</p></div>
        </div>)}
      {tab === 'team' && (
        <div className="grid3">{order.map((id) => agents[id]).filter(Boolean).map((a) => (
          <Card key={a.id}>
            <div className="hstack" style={{ gap: 14 }}><Portrait look={a.appearance} size={56} /><div style={{ minWidth: 0 }}><b style={{ fontFamily: 'var(--font-head)', fontSize: 17 }}>{a.name}</b><div className="muted" style={{ fontSize: 12.5 }}>{a.role}</div></div></div>
            <div className="hstack" style={{ marginTop: 12, gap: 6 }}>{(skills ?? []).filter((s) => s.agents.includes(a.id)).map((s) => <Tag key={s.id} color="#b5520a">{s.name}</Tag>)}{!(skills ?? []).some((s) => s.agents.includes(a.id)) && <small>no skills attached</small>}</div>
            <div style={{ marginTop: 12 }}><Btn small onClick={() => { useStore.getState().selectAgent(a.id, false); setTab2('profiles'); }}>Open profile</Btn></div>
          </Card>))}
        </div>)}
    </div></div>
  );
}
