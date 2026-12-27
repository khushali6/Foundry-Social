import type { CreativeProjectDto, LearningDto } from '@ovelle/shared';
import { useMultiUser } from '../panels/YourData';
import { useStore } from '../store';
import { Btn, Card, Loading, PageHeader, Status, ago } from '../ui';
import { NeedBrand, Page, useBrand, useLoad } from '../intel/common';
import { intel } from '../intel/api';
import { studio } from '../studio/api';
import { XrayForm, XrayProgress, useXray } from './XrayPage';
import { LocalAiCard } from './LocalAi';
import { api } from '../api';
import { Avatar, Ring } from './brand';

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

/** The one thing to do next, with one button. Three steps: check the brand → pick an idea → approve what the team made. */
function NextStep({ hasXray, projects, waiting, live }: { hasXray: boolean; projects: CreativeProjectDto[]; waiting: CreativeProjectDto[]; live: CreativeProjectDto[] }) {
  const setTab = useStore((s) => s.setTab); const open = useStore((s) => s.openProject); const agents = useStore((s) => s.agents);
  const step = !hasXray ? 0 : waiting.length || live.length ? 2 : projects.length ? 3 : 1;
  const next = !hasXray ? { title: 'Run a Brand X-Ray', body: 'Noah reads your website and lists what is missing and what to post. About a minute, no key needed.', cta: 'Start X-Ray', who: ['noah'], go: () => setTab('xray') }
    : waiting.length ? { title: `Approve: ${waiting[0].title}`, body: 'Concepts and a script are ready. Nothing is produced or paid for until you approve.', cta: 'Review', who: ['mira', 'ava'], go: () => open(waiting[0].id) }
    : live.length ? { title: `In progress: ${live[0].title}`, body: `${STAGE[live[0].status] ?? 'Working'}. You will be notified when it needs a decision.`, cta: 'Open', who: ['mira', 'noah', 'ava', 'leo'], go: () => open(live[0].id) }
    : projects.length ? { title: 'Make the next post', body: 'Choose another idea from the X-Ray. Mira writes it, Ava checks it, Leo produces it.', cta: 'Choose an idea', who: ['mira', 'ava', 'leo'], go: () => setTab('opportunities') }
    : { title: 'Choose an idea to make', body: 'The X-Ray found ideas worth posting. Pick one and the team writes it.', cta: 'Choose an idea', who: ['mira', 'ava', 'leo'], go: () => setTab('opportunities') };
  const steps = ['Check the brand', 'Pick an idea', 'Approve and post'];
  return (
    <section className="hm-next" aria-label="Next step">
      <ol className="hm-steps" aria-label={`Step ${Math.min(step + 1, 3)} of 3`}>{steps.map((t, k) => <li key={t} className={k < step ? 'done' : k === step ? 'now' : ''} aria-current={k === step ? 'step' : undefined}>{t}</li>)}</ol>
      <div className="hm-next-b">
        <div className="hm-next-t"><h2>{next.title}</h2><p>{next.body}</p></div>
        <span className="hm-who" aria-hidden>{next.who.map((id) => <Avatar key={id} id={id} name={agents[id]?.name ?? id} size={26} />)}</span>
        <Btn kind="primary" onClick={next.go}>{next.cta}</Btn>
      </div>
    </section>
  );
}

/** The model the team writes with, in one line. Setup lives in Settings. */
function ModelLine() {
  const env = useLoad(() => api.env(), []); const setTab = useStore((s) => s.setTab); const m = env.data?.defaultModel;
  return (
    <section className="hm-side-s">
      <div className="hm-side-h"><h2>AI model</h2><button className="linkbtn" onClick={() => setTab('setup')}>Change</button></div>
      {env.loading && !env.data ? <p className="hm-note">Checking…</p> : m ? <p className="hm-model"><b className="mono">{m.model}</b>{m.provider ? <span className="muted"> · {m.provider}</span> : null}</p>
        : <p className="hm-note">None set. Ovelle uses its built-in rules until you add a model in Settings.</p>}
    </section>
  );
}

/** Home: what needs a decision, what is running, what to make next, and how the brand stands. Only real records; nothing is invented. */
export function HomeView() {
  const loaded = useStore((s) => s.brandsLoaded); const any = useStore((s) => s.brands.some((b) => b.status === 'active')); const b = useBrand();
  if (!loaded) return <div className="page"><Loading /></div>;
  if (!any) return <FirstRun />;
  if (!b) return <Page title="Home"><NeedBrand what="home" /></Page>;
  return <HomeInner b={b} />;
}

/** What each teammate does, in one line, for the team strip on an idle Home page. */
const TEAM_JOB: Record<string, string> = { noah: 'Reads your site and market, with a source for every fact.', mira: 'Pitches twelve ideas and writes the scripts.', ava: 'Checks each script against your facts and rules.', leo: 'Films the shots, records the voice-over and cuts.' };

function HomeInner({ b }: { b: string }) {
  const setTab = useStore((s) => s.setTab); const brand = useStore((s) => s.brands.find((x) => x.id === b)); const approvals = useStore((s) => s.approvals);
  const presence = useStore((s) => s.presence); const agents = useStore((s) => s.agents); const start = useStore((s) => s.startBrief); const open = useStore((s) => s.openProject);
  const order = useStore((s) => s.order);
  const x = useXray(b); const r = x.done?.report ?? null;
  const projects = useLoad(() => studio.projects(b).catch(() => [] as CreativeProjectDto[]), [b]);
  const learnings = useLoad(() => intel.learnings(b).catch(() => [] as LearningDto[]), [b]);
  const lessons = useLoad(() => studio.feedback(b).then((f) => f.lessons).catch(() => []), [b]);
  const all = projects.data ?? [];
  const live = all.filter((p) => LIVE.has(p.status));
  const waiting = all.filter((p) => p.status === 'awaiting_approval' || p.status === 'paused_budget' || p.status === 'paused_confirm');
  const busy = Object.values(presence).filter((p) => BUSY.has(p.status) && p.caption && (!live.length || !p.workflowId)).slice(0, 4);
  const other = approvals.filter((a) => !waiting.some((p) => p.approvalId === a.id)).slice(0, 4);
  const found = r ? r.signals.filter((s) => s.found).length : 0;
  const missing = r ? r.signals.filter((s) => !s.found) : [];
  const learned = (learnings.data ?? []).filter((l) => l.status === 'accepted' || l.status === 'proposed').slice(0, 3);
  const fb = (lessons.data ?? []).slice(0, 3);
  const needs = other.length + waiting.length;
  const idle = needs === 0 && live.length === 0 && busy.length === 0;
  return (
    <div className="view"><div className="view-inner hm">
      <PageHeader eyebrow="Home" title={brand?.name ?? 'Home'} sub={[brand?.domain, r ? `Last X-Ray ${ago(r.generatedAt)}` : 'No X-Ray yet'].filter(Boolean).join(' · ')} />

      <div className="hm-grid">
        <div className="hm-main">
          {x.running && x.cur ? <XrayProgress x={x.cur} /> : <NextStep hasXray={!!r} projects={all} waiting={waiting} live={live} />}

          <section className="hm-sec" aria-labelledby="hm-work">
            <div className="hm-sec-h"><h2 id="hm-work">Current work {needs > 0 && <span className="hm-count" aria-label={`${needs} need a decision`}>{needs}</span>}</h2>{all.length > 0 && <button className="linkbtn" onClick={() => setTab('create')}>All projects</button>}</div>
            {projects.loading && !projects.data ? <p className="hm-note">Loading…</p> : idle ? <p className="hm-note">Nothing running and nothing waiting for a decision.</p> : <ul className="hm-rows">
              {waiting.map((p) => <li key={p.id}><button className="hm-row" onClick={() => open(p.id)}><b>{p.title}</b><span className="hm-tag warn">{p.status === 'awaiting_approval' ? 'Needs approval' : 'Paused, needs your OK'}</span></button></li>)}
              {other.map((a) => <li key={a.id}><button className="hm-row" onClick={() => setTab('approvals')}><b>{a.title}</b><span className="hm-tag warn">Needs approval</span></button></li>)}
              {live.map((p) => <li key={p.id}><button className="hm-row" onClick={() => open(p.id)}><b>{p.title}</b><Status color="var(--cyan)" live>{STAGE[p.status] ?? p.status}</Status></button></li>)}
              {busy.map((p) => <li key={p.agentId}><button className="hm-row" onClick={() => setTab('office')}><span className="hm-agent"><Avatar id={p.agentId} name={agents[p.agentId]?.name} size={24} /><b>{agents[p.agentId]?.name ?? p.agentId}</b><span className="muted">{p.caption}</span></span><span className="muted">{ago(p.since)}</span></button></li>)}
            </ul>}
          </section>

          <section className="hm-sec" aria-labelledby="hm-ideas">
            <div className="hm-sec-h"><h2 id="hm-ideas">Ideas worth making</h2>{r && <button className="linkbtn" onClick={() => setTab('opportunities')}>All {r.opportunities.length}</button>}</div>
            {!r ? <p className="hm-note">Ideas appear after the first X-Ray. Each one cites its source: your site, a gap, or a suggestion.</p>
              : <div className="hm-ideas">{r.opportunities.slice(0, 3).map((o, i) => (
                <article key={o.title} className={`hm-idea b-${o.basis}`}>
                  <span className="hm-idea-n">{String(i + 1).padStart(2, '0')}</span>
                  <span className="hm-basis">{o.basis === 'site' ? 'From your site' : o.basis === 'gap' ? 'Fills a gap' : 'Suggestion'}</span>
                  <h3>{o.title}</h3>
                  <p>{o.idea}</p>
                  <footer><span className="mono">{o.format}</span><Btn small onClick={() => start(`${o.title}\n\n${o.idea}\n\nFormat: ${o.format}\nWhy: ${o.why}\nBrand: ${r.brand.name} — ${r.brand.sells}`.slice(0, 3900))} aria-label={`Create: ${o.title}`}>Create</Btn></footer>
                </article>))}</div>}
          </section>

          {idle && order.length > 0 && <section className="hm-sec" aria-labelledby="hm-team">
            <div className="hm-sec-h"><h2 id="hm-team">Your team</h2><button className="linkbtn" onClick={() => setTab('office')}>Open the office</button></div>
            <ul className="hm-team">{order.map((id) => agents[id]).filter(Boolean).map((a) => (
              <li key={a.id}><Avatar id={a.id} name={a.name} size={40} /><b>{a.name}</b><span className="muted">{TEAM_JOB[a.name.toLowerCase()] ?? a.role}</span></li>))}</ul>
          </section>}
        </div>

        <aside className="hm-side" aria-label="Brand summary">
          <section className="hm-side-s">
            <div className="hm-side-h"><h2>Brand basics</h2>{r && <button className="linkbtn" onClick={() => setTab('xray')}>Open X-Ray</button>}</div>
            {r ? <div className="hm-basics">
              <Ring value={found} total={r.signals.length} size={84} label="in place" />
              <ul className="hm-miss">{missing.slice(0, 4).map((m) => <li key={m.key}><i />{m.label}</li>)}{missing.length > 4 && <li className="more">{missing.length - 4} more</li>}{missing.length === 0 && <li className="ok"><i />Nothing obvious missing</li>}</ul>
            </div> : <div className="stack sm"><p className="hm-note">Not checked yet. The X-Ray counts 11 basics on your site.</p><Btn small onClick={() => setTab('xray')}>Run X-Ray</Btn></div>}
          </section>
          <section className="hm-side-s">
            <div className="hm-side-h"><h2>What we learned</h2>{(learned.length > 0 || fb.length > 0) && <button className="linkbtn" onClick={() => setTab('performance')}>Growth</button>}</div>
            {learned.length === 0 && fb.length === 0 ? <p className="hm-note">Nothing yet. Learnings come from published results and your feedback on drafts.</p> : <ul className="hm-rows">
              {learned.map((l) => <li key={l.id} className="hm-row col"><b>{l.statement}</b><span className="dim">{l.sampleSize} post{l.sampleSize === 1 ? '' : 's'}{l.status === 'proposed' ? ' · not confirmed' : ''}</span></li>)}
              {fb.map((f) => <li key={f.area} className="hm-row col"><b>Feedback on {f.area}</b><span className="muted">{f.latest}</span></li>)}
            </ul>}
          </section>
          <ModelLine />
        </aside>
      </div>
    </div></div>
  );
}
