import { lazy, Suspense, useState } from 'react';
import { intel } from '../intel/api';
import { useStore } from '../store';
import { Banner, Btn, Loading, PageHeader, Progress, cx, useAsync } from '../ui';
import { useMultiUser } from '../panels/YourData';
import { I } from '../icons';

const SetupWizard = lazy(() => import('../panels/SetupWizard').then((m) => ({ default: m.SetupWizard })));

/** Guided onboarding: six steps, each says why it matters and reflects the real state of the system. */
export function GetStarted() {
  const brands = useStore((s) => s.brands); const active = useStore((s) => s.activeBrandId); const setupRequired = useStore((s) => s.setupRequired); const setTab = useStore((s) => s.setTab); const rev = useStore((s) => s.intelRev);
  const caps = useAsync(() => intel.caps().catch(() => null), [rev]); const st = useAsync(() => (active ? intel.status(active).catch(() => null) : Promise.resolve(null)), [active, rev]);
  const multi = useMultiUser();
  const [cur, setCur] = useState(0); const [wizard, setWizard] = useState(false);
  const c = caps.data; const s = st.data; const brand = brands.find((b) => b.id === active);
  const steps = [
    { id: 'workspace', title: 'Workspace', short: multi ? 'Your private space, ready' : 'On this computer, ready', done: true, optional: false,
      why: multi
        ? 'You are signed in to a shared Foundry server. Your brands, files and keys sit in a space only your account can open. The services you connect (AI models, Firecrawl, Zernio) receive what they need to do their job.'
        : 'Foundry runs on this computer. Your data, keys and uploaded media are stored here. Nothing goes to an outside service until you connect one, and then only what that service needs.',
      state: <Banner kind="ok">Your workspace is ready. Your data is kept in your own space and backed up from Settings.</Banner>, actions: <Btn onClick={() => setTab('settings')}>Open advanced configuration</Btn> },
    { id: 'brand', title: 'Brand', short: brand ? brand.name : 'Create a brand', done: brands.filter((b) => b.status === 'active').length > 0, optional: false,
      why: 'Every brand has its own research, evidence, audience and campaigns. Agents working on one brand never see another brand’s knowledge.',
      state: brand ? <Banner kind="ok"><b>{brand.name}</b> is the active brand{brand.domain ? ` · ${brand.domain}` : ''}.</Banner> : <Banner kind="warn">No brand yet. Create one to begin building its intelligence profile.</Banner>,
      actions: <Btn kind="primary" onClick={() => setTab('brands')}>{brands.length ? 'Manage brands' : 'Create a brand'}</Btn> },
    { id: 'provider', title: 'AI provider', short: setupRequired ? 'Not connected' : 'Connected', done: !setupRequired, optional: true,
      why: 'A model powers extraction, concept generation, drafting and quality checks. Claude, OpenAI, Gemini or a free local model through Ollama all work. Without one, Foundry still runs using a deterministic extractor and clearly labelled templates.',
      state: setupRequired ? <Banner kind="warn">No model connected. Research will use the built-in extractor, and concepts and drafts will be templates.</Banner> : <Banner kind="ok">A model is connected and ready.</Banner>,
      actions: <><Btn kind="primary" onClick={() => setWizard(true)}>{setupRequired ? 'Connect a model' : 'Add another'}</Btn><Btn onClick={() => setTab('env')}>Open providers</Btn></> },
    { id: 'research', title: 'Research integration', short: c?.firecrawl ? 'Firecrawl connected' : 'Direct fetch', done: !!c?.firecrawl, optional: true,
      why: 'Firecrawl renders JavaScript-heavy websites for better coverage. Without it Foundry fetches pages directly and respects robots.txt. Monthly credit use has a hard cap you control.',
      state: c?.firecrawl ? <Banner kind="ok">Firecrawl is connected.</Banner> : <Banner>Optional. Websites will be fetched directly; JavaScript-rendered content may be missed.</Banner>,
      actions: <Btn onClick={() => setTab('env')}>{c?.firecrawl ? 'Manage in providers' : 'Add Firecrawl key'}</Btn> },
    { id: 'social', title: 'Social connection', short: (s?.accounts ?? 0) > 0 ? `${s?.accounts} linked` : 'Not connected', done: (s?.accounts ?? 0) > 0 && !!c?.zernio, optional: true,
      why: 'Posts, performance and comments come only from accounts you authorize through Zernio. Public profiles are never scraped. No Zernio? Import a CSV export of your own posts instead.',
      state: c?.zernio ? ((s?.accounts ?? 0) > 0 ? <Banner kind="ok">{s?.accounts} account(s) linked to this brand.</Banner> : <Banner kind="warn">Zernio is connected, but no account is linked to this brand yet.</Banner>) : <Banner>Optional. Connect Zernio to analyse authorized accounts and publish after your approval.</Banner>,
      actions: <><Btn kind="primary" onClick={() => setTab(c?.zernio ? 'social' : 'env')}>{c?.zernio ? 'Link accounts' : 'Connect Zernio'}</Btn><Btn onClick={() => setTab('library')}>Import a CSV</Btn></> },
    { id: 'first', title: 'First research', short: s?.latestRun ? 'Completed' : 'Not run yet', done: !!s?.latestRun, optional: false,
      why: 'Research collects sources, extracts evidence-backed facts and builds the knowledge graph. Every claim links to the exact quote it came from, and the coverage report says what could not be analysed.',
      state: !brand ? <Banner kind="warn">Create a brand first.</Banner> : s?.latestRun ? <Banner kind={s.facts.grounded ? 'ok' : 'warn'}>Last run: {s.facts.grounded} grounded facts from {s.sources} sources.{!s.facts.grounded && ' No facts were extracted. Research shows why.'}</Banner> : <Banner>No research run yet for {brand.name}.</Banner>,
      actions: <Btn kind="primary" disabled={!brand} onClick={() => setTab('research')}>Open research</Btn> },
  ];
  const done = steps.filter((x) => x.done).length;
  return (
    <div className="view"><div className="view-inner">
      <PageHeader eyebrow="Get started" title="Setup checklist" sub="Six steps from an empty workspace to evidence-backed research. Everything except the brand is optional, and nothing paid is ever switched on for you." right={<div style={{ width: 220 }}><div className="hstack" style={{ justifyContent: 'space-between', fontSize: 13, marginBottom: 6 }}><span className="muted">Progress</span><b>{done} of {steps.length}</b></div><Progress value={done / steps.length} label={`Setup progress: ${done} of ${steps.length} steps done`} /></div>} />
      {caps.loading && !c ? <Loading /> : <ol className="gs-list" aria-label="Setup steps">{steps.map((x, i) => { const on = i === cur; return (
        <li key={x.id} className={cx('gs-step', on && 'on', x.done && 'done')}>
          <button className="gs-head" onClick={() => setCur(on ? -1 : i)} aria-expanded={on} aria-controls={`gs-${x.id}`}>
            <span className="gs-n" aria-hidden="true">{x.done ? <I n="check" size={14} /> : i + 1}</span>
            <span className="gs-t"><b>{x.title}</b><small>{x.short}</small></span>
            <span className="gs-k">{x.done ? 'Done' : x.optional ? 'Optional' : 'Needed'}</span>
            <I n="chev" size={15} className="gs-chev" />
          </button>
          {on && <div className="gs-body" id={`gs-${x.id}`}>
            <p>{x.why}</p>
            {x.state}
            <div className="hstack gs-acts">{x.actions}{i < steps.length - 1 && <Btn kind="ghost" onClick={() => setCur(i + 1)}>Next step</Btn>}</div>
          </div>}
        </li>); })}</ol>}
      {wizard && <Suspense fallback={null}><SetupWizard onClose={() => { setWizard(false); void useStore.getState().refreshSnapshot(); }} /></Suspense>}
    </div></div>
  );
}
