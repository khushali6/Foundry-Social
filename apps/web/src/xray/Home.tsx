import type { CreativeProjectDto, LearningDto } from '@foundry/shared';
import { useStore } from '../store';
import { Btn, Card, Empty, Loading, Status, Tag, ago } from '../ui';
import { NeedBrand, Page, useBrand, useLoad } from '../intel/common';
import { intel } from '../intel/api';
import { studio } from '../studio/api';
import { XrayForm, XrayProgress, useXray } from './XrayPage';
import { LocalAiCard } from './LocalAi';

/** What each teammate does, in one line, for people meeting the team for the first time. */
const ROLE_LINE: Record<string, string> = {
  mira: 'Runs the team and decides what is worth making', noah: 'Reads your website and the evidence', nia: 'Compares you with competitors and picks the angle',
  bobo: 'Comes up with ideas and hooks', ava: 'Checks every claim and catches mistakes', leo: 'Turns approved ideas into posts and videos', pip: 'Helps with the small jobs',
};

/** First run: three fields, meet the team, get a result. Shown when there is no brand yet. */
export function FirstRun() {
  const order = useStore((s) => s.order); const byId = useStore((s) => s.agents); const agents = order.map((id) => byId[id]).filter(Boolean);
  return (
    <div className="view"><div className="view-inner xr-first">
      <header className="stack sm" style={{ marginBottom: 24 }}>
        <span className="eyebrow">Free forever · runs on your computer · no keys</span>
        <h1 className="xr-h1">See what your brand is missing — in about a minute.</h1>
        <p className="xr-lede">Enter your website. Your AI marketing team reads it and shows you what is missing, five things worth posting, ten hooks and a plan for the next seven days. Everything it says is tied to what your site actually says.</p>
      </header>
      <div className="xr-firstgrid">
        <Card><XrayForm big /></Card>
        <div className="stack">
          <Card title="Meet your team">
            <ul className="xr-team">{agents.map((a) => <li key={a.id}><span className="xr-av" aria-hidden>{a.name[0]}</span><div><b>{a.name}</b> <span className="dim">· {a.role}</span><small className="muted">{ROLE_LINE[a.id] ?? a.title}</small></div></li>)}</ul>
          </Card>
          <LocalAiCard />
        </div>
      </div>
    </div></div>
  );
}

const BUSY = new Set(['thinking', 'working', 'reading', 'collaborating', 'presenting']);
const LIVE = new Set(['queued', 'gathering', 'ideating', 'scripting', 'critiquing', 'producing', 'qa']);
const STAGE: Record<string, string> = { queued: 'Waiting to start', gathering: 'Collecting facts', ideating: 'Coming up with ideas', scripting: 'Writing the script', critiquing: 'Reviewing the script', producing: 'Making the media', qa: 'Checking quality' };

/** Home answers five questions: what the brand needs, what we found, what the team is doing, what needs you, and what we learned. */
export function HomeView() {
  const loaded = useStore((s) => s.brandsLoaded); const any = useStore((s) => s.brands.some((b) => b.status === 'active')); const b = useBrand();
  if (!loaded) return <div className="page"><Loading /></div>;
  if (!any) return <FirstRun />;
  if (!b) return <Page title="Home"><NeedBrand what="home" /></Page>;
  return <HomeInner b={b} />;
}

function HomeInner({ b }: { b: string }) {
  const setTab = useStore((s) => s.setTab); const brand = useStore((s) => s.brands.find((x) => x.id === b)); const approvals = useStore((s) => s.approvals);
  const presence = useStore((s) => s.presence); const agents = useStore((s) => s.agents);
  const x = useXray(b); const r = x.done?.report ?? null;
  const projects = useLoad(() => studio.projects(b).catch(() => [] as CreativeProjectDto[]), [b]);
  const learnings = useLoad(() => intel.learnings(b).catch(() => [] as LearningDto[]), [b]);
  const lessons = useLoad(() => studio.feedback(b).then((f) => f.lessons).catch(() => []), [b]);
  const live = (projects.data ?? []).filter((p) => LIVE.has(p.status));
  const waiting = (projects.data ?? []).filter((p) => p.status === 'awaiting_approval' || p.status === 'paused_budget' || p.status === 'paused_confirm');
  const busy = Object.values(presence).filter((p) => BUSY.has(p.status) && p.caption).slice(0, 5);
  const missing = r ? r.signals.filter((s) => !s.found) : [];
  const learned = (learnings.data ?? []).filter((l) => l.status === 'accepted' || l.status === 'proposed').slice(0, 3);
  return (
    <Page eyebrow={brand?.domain ?? undefined} title={brand?.name ?? 'Home'} sub="Five things worth knowing today." right={<Btn onClick={() => setTab('office')}>Visit the office</Btn>}>
      {x.running && x.cur && <div style={{ marginBottom: 16 }}><XrayProgress x={x.cur} /></div>}
      <div className="xr-home">
        <Card title="1 · What your brand needs" right={r && <Tag color={missing.length ? 'var(--amber)' : 'var(--teal)'}>{r.signals.length - missing.length}/{r.signals.length} basics</Tag>}>
          {!r ? <Empty compact title="Not checked yet" action={<Btn small kind="primary" onClick={() => setTab('xray')}>Run a free Brand X-Ray</Btn>}>About a minute. No keys needed.</Empty>
            : missing.length === 0 ? <p className="muted" style={{ margin: 0 }}>The basics are in place on the pages read. Focus on the opportunities.</p>
              : <ul className="xr-list">{r.gaps.slice(0, 3).map((g) => <li key={g.title}><b>{g.title}</b><p className="muted">{g.fix}</p></li>)}</ul>}
          {r && <button className="linkbtn" onClick={() => setTab('xray')}>Open the X-Ray</button>}
        </Card>

        <Card title="2 · Opportunities" right={r && <Tag>{r.opportunities.length}</Tag>}>
          {!r ? <p className="muted" style={{ margin: 0 }}>Opportunities appear after your first X-Ray.</p>
            : <ul className="xr-list">{r.opportunities.slice(0, 3).map((o) => <li key={o.title}><b>{o.title}</b><p className="muted">{o.idea}</p></li>)}</ul>}
          {r && <button className="linkbtn" onClick={() => setTab('opportunities')}>See all and create one</button>}
        </Card>

        <Card title="3 · What the team is working on">
          {live.length === 0 && busy.length === 0 ? <p className="muted" style={{ margin: 0 }}>Nobody is working on anything right now. Pick an opportunity and press “Create this”.</p> : <ul className="xr-list">
            {live.map((p) => <li key={p.id}><button className="linkbtn" onClick={() => useStore.getState().openProject(p.id)}><b>{p.title}</b></button><p><Status color="var(--cyan)" live>{STAGE[p.status] ?? p.status}</Status></p></li>)}
            {busy.filter((p) => !live.length || !p.workflowId).map((p) => <li key={p.agentId}><b>{agents[p.agentId]?.name ?? p.agentId}</b> <span className="muted">— {p.caption}</span></li>)}
          </ul>}
        </Card>

        <Card title="4 · Needs your approval" right={(approvals.length + waiting.length) > 0 && <Tag color="var(--amber)">{approvals.length + waiting.length}</Tag>}>
          {approvals.length + waiting.length === 0 ? <p className="muted" style={{ margin: 0 }}>Nothing is waiting for you. Nothing is paid for or posted without your OK.</p> : <ul className="xr-list">
            {waiting.map((p) => <li key={p.id}><button className="linkbtn" onClick={() => useStore.getState().openProject(p.id)}><b>{p.title}</b></button><p className="muted">{p.status === 'awaiting_approval' ? 'Pick a concept and approve before anything is made' : 'Paused — needs your OK to continue'}</p></li>)}
            {approvals.filter((a) => !waiting.some((p) => p.approvalId === a.id)).slice(0, 4).map((a) => <li key={a.id}><button className="linkbtn" onClick={() => setTab('approvals')}><b>{a.title}</b></button></li>)}
          </ul>}
        </Card>

        <Card title="5 · What we learned">
          {learned.length === 0 && !(lessons.data ?? []).length ? <p className="muted" style={{ margin: 0 }}>Nothing yet, and Foundry won’t make it up. Learnings come from how your published posts actually perform and from the feedback you give on drafts.</p> : <ul className="xr-list">
            {learned.map((l) => <li key={l.id}><b>{l.statement}</b><p className="dim">Based on {l.sampleSize} post{l.sampleSize === 1 ? '' : 's'}{l.status === 'proposed' ? ' · not confirmed yet' : ''}</p></li>)}
            {(lessons.data ?? []).slice(0, 3).map((f) => <li key={f.area}><b>Your feedback on {f.area}</b><p className="muted">{f.latest}</p><p className="dim">{f.count} note{f.count === 1 ? '' : 's'}</p></li>)}
          </ul>}
          <button className="linkbtn" onClick={() => setTab('performance')}>Growth & learnings</button>
        </Card>

        <LocalAiCard />
      </div>
      {r && <small className="dim" style={{ display: 'block', marginTop: 16 }}>Last X-Ray {ago(r.generatedAt)}.</small>}
    </Page>
  );
}
