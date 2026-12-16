import { lazy, Suspense, useState } from 'react';
import { intel } from '../intel/api';
import { useStore } from '../store';
import { Banner, Btn, Loading, PageHeader, Progress, Tag, cx, useAsync } from '../ui';
import { I } from '../icons';

const SetupWizard = lazy(() => import('../panels/SetupWizard').then((m) => ({ default: m.SetupWizard })));

/** Guided onboarding: six steps, each says why it matters and reflects the real state of the system. */
export function GetStarted() {
  const brands = useStore((s) => s.brands); const active = useStore((s) => s.activeBrandId); const setupRequired = useStore((s) => s.setupRequired); const setTab = useStore((s) => s.setTab); const rev = useStore((s) => s.intelRev);
  const caps = useAsync(() => intel.caps().catch(() => null), [rev]); const st = useAsync(() => (active ? intel.status(active).catch(() => null) : Promise.resolve(null)), [active, rev]);
  const [cur, setCur] = useState(0); const [wizard, setWizard] = useState(false);
  const c = caps.data; const s = st.data; const brand = brands.find((b) => b.id === active);
  const steps = [
    { id: 'workspace', title: 'Workspace', short: 'Local, private, ready', done: true, optional: false,
      why: 'Foundry runs on this machine. Your data, credentials and uploaded media stay local; nothing is sent anywhere until you connect a service.',
      state: <Banner kind="ok">Your workspace is ready. Your data is kept in your own space and backed up from Settings.</Banner>, actions: <Btn onClick={() => setTab('settings')}>Open settings</Btn> },
    { id: 'brand', title: 'Brand', short: brand ? brand.name : 'Create a brand', done: brands.filter((b) => b.status === 'active').length > 0, optional: false,
      why: 'Every brand has its own research, evidence, audience and campaigns. Agents working on one brand never see another brand’s knowledge.',
      state: brand ? <Banner kind="ok"><b>{brand.name}</b> is the active brand{brand.domain ? ` · ${brand.domain}` : ''}.</Banner> : <Banner kind="warn">No brand yet. Create one to begin building its intelligence profile.</Banner>,
      actions: <Btn kind="primary" onClick={() => setTab('brands')}>{brands.length ? 'Manage brands' : 'Create a brand'}</Btn> },
    { id: 'provider', title: 'AI provider', short: setupRequired ? 'Not connected' : 'Connected', done: !setupRequired, optional: true,
      why: 'A model powers extraction, concept generation, drafting and quality checks. Claude, OpenAI, Gemini or a free local model through Ollama all work. Without one, Foundry still runs using a deterministic extractor and clearly labelled templates.',
      state: setupRequired ? <Banner kind="warn">No model connected. Research will use the built-in extractor, and concepts and drafts will be templates.</Banner> : <Banner kind="ok">A model is connected and ready.</Banner>,
      actions: <><Btn kind="primary" onClick={() => setWizard(true)}>{setupRequired ? 'Connect a model' : 'Add another'}</Btn><Btn onClick={() => setTab('env')}>Open Integrations</Btn></> },
    { id: 'research', title: 'Research integration', short: c?.firecrawl ? 'Firecrawl connected' : 'Direct fetch', done: !!c?.firecrawl, optional: true,
      why: 'Firecrawl renders JavaScript-heavy websites for better coverage. Without it Foundry fetches pages directly and respects robots.txt. Monthly credit use has a hard cap you control.',
      state: c?.firecrawl ? <Banner kind="ok">Firecrawl is connected.</Banner> : <Banner>Optional. Websites will be fetched directly; JavaScript-rendered content may be missed.</Banner>,
      actions: <Btn onClick={() => setTab('env')}>{c?.firecrawl ? 'Manage in Integrations' : 'Add Firecrawl key'}</Btn> },
    { id: 'social', title: 'Social connection', short: (s?.accounts ?? 0) > 0 ? `${s?.accounts} linked` : 'Not connected', done: (s?.accounts ?? 0) > 0 && !!c?.zernio, optional: true,
      why: 'Posts, performance and comments come only from accounts you authorize through Zernio. Public profiles are never scraped. No Zernio? Import a CSV export of your own posts instead.',
      state: c?.zernio ? ((s?.accounts ?? 0) > 0 ? <Banner kind="ok">{s?.accounts} account(s) linked to this brand.</Banner> : <Banner kind="warn">Zernio is connected, but no account is linked to this brand yet.</Banner>) : <Banner>Optional. Connect Zernio to analyse authorized accounts and publish after your approval.</Banner>,
      actions: <><Btn kind="primary" onClick={() => setTab(c?.zernio ? 'social' : 'env')}>{c?.zernio ? 'Link accounts' : 'Connect Zernio'}</Btn><Btn onClick={() => setTab('library')}>Import a CSV</Btn></> },
    { id: 'first', title: 'First research', short: s?.latestRun ? 'Completed' : 'Not run yet', done: !!s?.latestRun, optional: false,
      why: 'Research collects sources, extracts evidence-backed facts and builds the knowledge graph. Every claim links to the exact quote it came from, and the coverage report says what could not be analysed.',
      state: !brand ? <Banner kind="warn">Create a brand first.</Banner> : s?.latestRun ? <Banner kind={s.facts.grounded ? 'ok' : 'warn'}>Last run: {s.facts.grounded} grounded facts from {s.sources} sources.{!s.facts.grounded && ' No facts were extracted — see the Research Center for why.'}</Banner> : <Banner>No research run yet for {brand.name}.</Banner>,
      actions: <Btn kind="primary" disabled={!brand} onClick={() => setTab('research')}>Open Research Center</Btn> },
  ];
  const done = steps.filter((x) => x.done).length; const step = steps[cur];
  return (
    <div className="view"><div className="view-inner">
      <PageHeader eyebrow="Get started" title="Set up Foundry" sub="Six steps from an empty workspace to evidence-backed research. Everything except the brand is optional, and nothing paid is ever switched on for you." right={<div style={{ width: 220 }}><div className="hstack" style={{ justifyContent: 'space-between', fontSize: 13, marginBottom: 6 }}><span className="muted">Progress</span><b>{done} of {steps.length}</b></div><Progress value={done / steps.length} /></div>} />
      {caps.loading && !c ? <Loading /> : <div className="steps">
        <ol className="step-list" aria-label="Setup steps">{steps.map((x, i) => <li key={x.id}><button className={cx(i === cur && 'on', x.done && 'done')} onClick={() => setCur(i)} aria-current={i === cur ? 'step' : undefined}><span className="step-n">{x.done ? <I n="check" size={14} /> : i + 1}</span><span><b>{x.title}</b><small>{x.short}</small></span></button></li>)}</ol>
        <section className="card" aria-live="polite">
          <div className="hstack" style={{ justifyContent: 'space-between', marginBottom: 8 }}><span className="dim" style={{ fontSize: 12.5, letterSpacing: '.1em', textTransform: 'uppercase', fontWeight: 600 }}>Step {cur + 1} of {steps.length}</span>{step.optional ? <Tag>Optional</Tag> : <Tag color="#0a1623">Required</Tag>}</div>
          <h3 style={{ fontFamily: 'var(--font-display)', fontWeight: 400, fontSize: 32, lineHeight: 1.1, marginBottom: 12 }}>{step.title}</h3>
          <p className="muted" style={{ fontSize: 15, lineHeight: 1.65, maxWidth: 640, marginBottom: 20 }}>{step.why}</p>
          {step.state}
          <div className="hstack" style={{ marginTop: 8 }}>{step.actions}</div>
          <hr className="divider" />
          <div className="hstack" style={{ justifyContent: 'space-between' }}><Btn kind="ghost" icon="chevl" disabled={cur === 0} onClick={() => setCur(cur - 1)}>Back</Btn><Btn disabled={cur === steps.length - 1} onClick={() => setCur(cur + 1)}>Next step</Btn></div>
        </section>
      </div>}
      {wizard && <Suspense fallback={null}><SetupWizard onClose={() => { setWizard(false); void useStore.getState().refreshSnapshot(); }} /></Suspense>}
    </div></div>
  );
}
