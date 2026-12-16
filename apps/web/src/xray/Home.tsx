import type { CreativeProjectDto, LearningDto } from '@foundry/shared';
import { useMultiUser } from '../panels/YourData';
import { useStore } from '../store';
import { Btn, Card, Loading, Status, ago } from '../ui';
import { NeedBrand, Page, useBrand, useLoad } from '../intel/common';
import { intel } from '../intel/api';
import { studio } from '../studio/api';
import { XrayForm, XrayProgress, useXray } from './XrayPage';
import { LocalAiCard } from './LocalAi';
import { Avatar, Ring, greeting } from './brand';

/** What each teammate does, in one line, for people meeting the team for the first time. */
const ROLE_LINE: Record<string, string> = {
  mira: 'Leads the team, finds the angle and writes the ideas and scripts', noah: 'Reads your website, the evidence and your competitors',
  ava: 'Checks every claim and catches mistakes', leo: 'Turns approved ideas into posts and videos, and publishes them',
};

/** First run: three fields, meet the team, get a result. Shown when there is no brand yet. */
export function FirstRun() {
  const multi = useMultiUser();
  const order = useStore((s) => s.order); const byId = useStore((s) => s.agents); const agents = order.map((id) => byId[id]).filter(Boolean);
  return (
    <div className="view"><div className="view-inner xr-first">
      <header className="stack sm" style={{ marginBottom: 24 }}>
        <span className="eyebrow">{multi ? 'Free to start · your own private space · works without an AI key' : 'Free · runs on your computer · works without an AI key'}</span>
        <h1 className="xr-h1">See what your brand is missing, in about a minute</h1>
        <p className="xr-lede">Enter your website. Your AI marketing team reads it and shows you what is missing, five things worth posting, ten hooks and a plan for the next seven days. Everything it says is tied to what your site actually says.</p>
      </header>
      <div className="xr-firstgrid">
        <Card><XrayForm big /></Card>
        <div className="stack">
          <Card title="Meet your team">
            <ul className="xr-team">{agents.map((a) => <li key={a.id}><Avatar id={a.id} name={a.name} size={36} /><div><b>{a.name}</b> <span className="dim">· {a.role}</span><small className="muted">{ROLE_LINE[a.id] ?? a.title}</small></div></li>)}</ul>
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

/**
 * The one thing to do next, in plain words, with one button. Three steps: check the brand → pick an idea → approve what the team made.
 * Nothing else on Home asks for a decision, so a first-time owner always knows where to click.
 */
function NextStep({ hasXray, projects, waiting, live }: { hasXray: boolean; projects: CreativeProjectDto[]; waiting: CreativeProjectDto[]; live: CreativeProjectDto[] }) {
  const setTab = useStore((s) => s.setTab); const open = useStore((s) => s.openProject);
  const step = !hasXray ? 0 : waiting.length ? 2 : live.length ? 2 : projects.length ? 3 : 1;
  const next = !hasXray ? { title: 'Check your brand', body: 'Enter your website. In about a minute your team shows what is missing and what to post. Free, no keys.', cta: 'Start the Brand X-Ray', go: () => setTab('xray') }
    : waiting.length ? { title: `Your OK is needed: ${waiting[0].title}`, body: 'Your team has ideas and a script ready. Pick the one you like and approve it — nothing is made or paid for before you do.', cta: 'Review and approve', go: () => open(waiting[0].id) }
    : live.length ? { title: `Your team is working on: ${live[0].title}`, body: 'You will get a notification when it needs you. You can close this page meanwhile.', cta: 'Watch progress', go: () => open(live[0].id) }
    : projects.length ? { title: 'Make your next post', body: 'Pick another idea from your X-Ray and your team will write it.', cta: 'See ideas', go: () => setTab('opportunities') }
    : { title: 'Pick an idea to make', body: 'Your X-Ray found ideas worth posting. Choose one and press “Create this” — your team writes it for you.', cta: 'See ideas', go: () => setTab('opportunities') };
  const steps = ['Check your brand', 'Pick an idea', 'Approve and post'];
  return (
    <section className="xr-next" aria-label="Your next step">
      <ol className="xr-stepper">{steps.map((t, k) => <li key={t} className={k < step ? 'done' : k === step ? 'now' : ''}><span>{k < step ? '✓' : k + 1}</span>{t}</li>)}</ol>
      <div className="xr-next-b"><div><span className="eyebrow">Your next step</span><h2>{next.title}</h2><p>{next.body}</p></div><Btn kind="primary" onClick={next.go}>{next.cta}</Btn></div>
      <Crew ids={!hasXray ? ['noah'] : waiting.length ? ['mira', 'ava'] : live.length ? ['mira', 'noah', 'ava', 'leo'] : ['mira', 'ava', 'leo']}
        line={!hasXray ? 'Noah reads your site.' : waiting.length ? 'Mira wrote it, Ava checked it. The pick is yours.' : live.length ? 'The team is on it.' : 'Mira writes it, Ava checks it, Leo makes it.'} />
    </section>
  );
}

/** Who does this step: the real teammates' portraits, in the colours they wear everywhere else. */
const TEAM_RING: Record<string, string> = { mira: 'var(--apricot)', noah: 'var(--sky)', ava: 'var(--mint)', leo: 'var(--sun)' };
function Crew({ ids, line }: { ids: string[]; line: string }) {
  const agents = useStore((s) => s.agents);
  return <figure className="xr-next-crew" aria-label={line}><span className="crew-faces">{ids.map((id) => <Avatar key={id} id={id} name={agents[id]?.name ?? id} size={ids.length > 2 ? 64 : 84} ring={TEAM_RING[id]} />)}</span><figcaption>{line}</figcaption></figure>;
}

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
  const presence = useStore((s) => s.presence); const agents = useStore((s) => s.agents); const order = useStore((s) => s.order); const start = useStore((s) => s.startBrief);
  const x = useXray(b); const r = x.done?.report ?? null;
  const projects = useLoad(() => studio.projects(b).catch(() => [] as CreativeProjectDto[]), [b]);
  const learnings = useLoad(() => intel.learnings(b).catch(() => [] as LearningDto[]), [b]);
  const lessons = useLoad(() => studio.feedback(b).then((f) => f.lessons).catch(() => []), [b]);
  const all = projects.data ?? [];
  const live = all.filter((p) => LIVE.has(p.status));
  const waiting = all.filter((p) => p.status === 'awaiting_approval' || p.status === 'paused_budget' || p.status === 'paused_confirm');
  const busy = Object.values(presence).filter((p) => BUSY.has(p.status) && p.caption).slice(0, 5);
  const found = r ? r.signals.filter((s) => s.found).length : 0;
  const missing = r ? r.signals.filter((s) => !s.found) : [];
  const learned = (learnings.data ?? []).filter((l) => l.status === 'accepted' || l.status === 'proposed').slice(0, 3);
  const needs = approvals.length + waiting.length;
  const day = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  return (
    <div className="view"><div className="view-inner hm">
      <header className="hm-hello">
        <span className="hm-eyebrow mono">{day}{brand?.domain ? ` · ${brand.domain}` : ''}</span>
        <h1>{greeting()}.<br /><em>Here’s where {brand?.name ?? 'your brand'} stands.</em></h1>
      </header>

      <div className="hm-top">
        {x.running && x.cur ? <XrayProgress x={x.cur} /> : <NextStep hasXray={!!r} projects={all} waiting={waiting} live={live} />}
        <section className="hm-health" aria-label="Brand health">
          <span className="hm-k mono">Brand basics</span>
          {r ? <>
            <Ring value={found} total={r.signals.length} label="in place" />
            <ul className="hm-miss">{missing.slice(0, 3).map((m) => <li key={m.key}><i />{m.label}</li>)}{missing.length === 0 && <li className="ok"><i />Nothing obvious missing</li>}</ul>
            <button className="linkbtn" onClick={() => setTab('xray')}>Open the X-Ray →</button>
          </> : <div className="hm-empty"><p>Not checked yet. The Brand X-Ray reads your site and counts the 11 basics — free, about a minute.</p><Btn kind="primary" small onClick={() => setTab('xray')}>Run a free Brand X-Ray</Btn></div>}
        </section>
      </div>

      <section className="hm-sec">
        <div className="hm-sec-h"><h2>Ideas worth making</h2>{r && <button className="linkbtn" onClick={() => setTab('opportunities')}>All {r.opportunities.length} ideas →</button>}</div>
        {!r ? <p className="hm-note">Ideas appear after your first X-Ray. Each one says where it came from: your site, a gap, or a suggestion.</p>
          : <div className="hm-ideas">{r.opportunities.slice(0, 3).map((o, i) => (
            <article key={o.title} className={`hm-idea b-${o.basis}`}>
              <span className="hm-idea-n">{String(i + 1).padStart(2, '0')}</span>
              <span className="hm-basis">{o.basis === 'site' ? 'From your site' : o.basis === 'gap' ? 'Fills a gap' : 'Suggestion'}</span>
              <h3>{o.title}</h3>
              <p>{o.idea}</p>
              <footer><span className="mono">{o.format}</span><Btn small onClick={() => start(`${o.title}\n\n${o.idea}\n\nFormat: ${o.format}\nWhy: ${o.why}\nBrand: ${r.brand.name} — ${r.brand.sells}`.slice(0, 3900))}>Create this</Btn></footer>
            </article>))}</div>}
      </section>

      <div className="hm-two">
        <section className="hm-panel">
          <div className="hm-sec-h"><h2>In progress</h2>{all.length > 0 && <button className="linkbtn" onClick={() => setTab('create')}>All projects →</button>}</div>
          {live.length === 0 && busy.length === 0 ? <p className="hm-note">Nobody is working on anything right now. Pick an idea and press “Create this”.</p> : <ul className="hm-rows">
            {live.map((p) => <li key={p.id}><button className="hm-row" onClick={() => useStore.getState().openProject(p.id)}><b>{p.title}</b><Status color="var(--cyan)" live>{STAGE[p.status] ?? p.status}</Status></button></li>)}
            {busy.filter((p) => !live.length || !p.workflowId).map((p) => <li key={p.agentId} className="hm-row"><Avatar id={p.agentId} name={agents[p.agentId]?.name} size={28} /><span><b>{agents[p.agentId]?.name ?? p.agentId}</b> <span className="muted">— {p.caption}</span></span></li>)}
          </ul>}
        </section>
        <section className="hm-panel">
          <div className="hm-sec-h"><h2>Needs you {needs > 0 && <span className="hm-count">{needs}</span>}</h2></div>
          {needs === 0 ? <p className="hm-note">Nothing is waiting for you. Nothing is paid for or posted without your OK.</p> : <ul className="hm-rows">
            {waiting.map((p) => <li key={p.id}><button className="hm-row" onClick={() => useStore.getState().openProject(p.id)}><b>{p.title}</b><span className="muted">{p.status === 'awaiting_approval' ? 'Pick a concept and approve' : 'Paused — needs your OK'}</span></button></li>)}
            {approvals.filter((a) => !waiting.some((p) => p.approvalId === a.id)).slice(0, 4).map((a) => <li key={a.id}><button className="hm-row" onClick={() => setTab('approvals')}><b>{a.title}</b><span className="muted">Approval</span></button></li>)}
          </ul>}
        </section>
      </div>

      <div className="hm-three">
        <section className="hm-panel">
          <div className="hm-sec-h"><h2>What we learned</h2></div>
          {learned.length === 0 && !(lessons.data ?? []).length ? <p className="hm-note">Nothing yet, and Foundry won’t make it up. Learnings come from how your published posts actually perform and from your feedback on drafts.</p> : <ul className="hm-rows">
            {learned.map((l) => <li key={l.id} className="hm-row col"><b>{l.statement}</b><span className="dim">Based on {l.sampleSize} post{l.sampleSize === 1 ? '' : 's'}{l.status === 'proposed' ? ' · not confirmed yet' : ''}</span></li>)}
            {(lessons.data ?? []).slice(0, 3).map((f) => <li key={f.area} className="hm-row col"><b>Your feedback on {f.area}</b><span className="muted">{f.latest}</span></li>)}
          </ul>}
        </section>
        <section className="hm-panel">
          <div className="hm-sec-h"><h2>Your team</h2><button className="linkbtn" onClick={() => setTab('office')}>Visit the office →</button></div>
          <ul className="hm-team">{order.map((id) => { const a = agents[id]; if (!a) return null; const p = presence[id]; const on = p && BUSY.has(p.status);
            return <li key={id} title={p?.caption ?? 'Idle'}><Avatar id={id} name={a.name} size={40} ring={on ? 'var(--teal)' : undefined} /><b>{a.name}</b><small>{on ? 'working' : 'idle'}</small></li>; })}</ul>
        </section>
        <LocalAiCard />
      </div>
      {r && <small className="dim" style={{ display: 'block', marginTop: 20 }}>Last X-Ray {ago(r.generatedAt)}.</small>}
    </div></div>
  );
}
