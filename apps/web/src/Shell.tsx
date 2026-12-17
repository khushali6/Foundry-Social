import { useEffect, useMemo, useRef, useState } from 'react';
import type { WorkflowDto } from '@foundry/shared';
import { api } from './api';
import { currentAccount, signOut } from './auth';
import { intel as intelApi } from './intel/api';
import { useStore, type Tab } from './store';
import { ALL_NAV, DEFAULT_SHUT, NAV, SIMPLE, SIMPLE_PINNED } from './nav';
import { BriefForm } from './studio/BriefForm';
import { I, Logo } from './icons';
import { Btn, Field, Menu, Modal, cx, useAsync, ask } from './ui';
import { STATUS_META } from './office/status';
import { Avatar, TEAM_COLOR } from './xray/brand';

export function activeWorkflow(workflows: Record<string, WorkflowDto>): WorkflowDto | undefined {
  const list = Object.values(workflows).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return list.find((w) => ['planning', 'running', 'paused', 'needs_attention'].includes(w.status));
}

/* ───────── the team, on every page: live status from real agent presence ───────── */
function TeamStrip({ collapsed, onNavigate }: { collapsed: boolean; onNavigate: () => void }) {
  const order = useStore((s) => s.order); const agents = useStore((s) => s.agents); const presence = useStore((s) => s.presence); const tab = useStore((s) => s.tab);
  // On My AI Team the workspace panel already lists the team with more detail.
  if (!order.length || tab === 'office') return null;
  return (
    <div className="sb-team" role="group" aria-label="Your AI team">
      {!collapsed && <div className="sb-label">Team</div>}
      <ul>{order.map((id) => { const a = agents[id]; if (!a) return null; const p = presence[id]; const st = p?.paused ? 'paused' : p?.status ?? 'idle'; const meta = STATUS_META[st]; const busy = !['idle', 'paused'].includes(st);
        return <li key={id}><button className={cx('sb-mate', busy && 'busy')} style={{ ['--tc' as string]: TEAM_COLOR[id] ?? 'var(--sky)', ['--sc' as string]: meta.color }} data-tip={`${a.name} · ${meta.label}`}
          title={`${a.name}, ${a.title || a.role}: ${p?.caption && busy ? p.caption : meta.label}`}
          onClick={() => { useStore.getState().setTab('office'); useStore.getState().selectAgent(id, true); onNavigate(); }}>
          <span className="sb-mate-av"><Avatar id={id} name={a.name} size={26} /><i aria-hidden /></span>
          {!collapsed && <span className="sb-mate-t"><b>{a.name}</b><small>{p?.caption && busy ? p.caption : meta.label}</small></span>}
        </button></li>; })}</ul>
    </div>
  );
}

/* ───────── sidebar ───────── */
export function Sidebar({ collapsed, onToggle, onNavigate }: { collapsed: boolean; onToggle: () => void; onNavigate: () => void }) {
  const tab = useStore((s) => s.tab); const setTab = useStore((s) => s.setTab); const pending = useStore((s) => s.approvals.length);
  const simple = useStore((s) => s.simple); const setSimple = useStore((s) => s.setSimple);
  const initial = Object.fromEntries(DEFAULT_SHUT.map((g) => [g, true]));
  const [shut, setShut] = useState<Record<string, boolean>>(() => { try { return { ...initial, ...JSON.parse(localStorage.getItem('foundry.navGroups3') ?? '{}') }; } catch { return initial; } });
  const flip = (g: string) => setShut((o) => { const n = { ...o, [g]: !o[g] }; try { localStorage.setItem('foundry.navGroups3', JSON.stringify(n)); } catch { /* ignore */ } return n; });
  const item = (n: (typeof NAV)[number]['items'][number]) => (
    <button key={n.id} className={cx('sb-item', tab === n.id && 'on')} data-tip={n.label} aria-current={tab === n.id ? 'page' : undefined} onClick={() => { setTab(n.id as Tab); onNavigate(); }}>
      <I n={n.icon} /><span className="t">{n.label}</span>{n.id === 'approvals' && pending > 0 && <span className="count" aria-label={`${pending} pending`}>{pending}</span>}
    </button>);
  const main = NAV.filter((g) => g.group !== 'Advanced'); const sys = NAV.find((g) => g.group === 'Advanced')!;
  return (
    <aside className="sidebar" aria-label="Primary">
      <div className="sb-head">
        <button className="sb-logo" onClick={() => { setTab('home'); onNavigate(); }} aria-label="Foundry home"><Logo /><span>Foundry</span></button>
        <button className="iconbtn sb-toggle" onClick={onToggle} aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'}><I n="chevl" /></button>
      </div>
      <nav className="sb-nav" aria-label="Sections">
        {simple ? <div className="sb-group" role="group" aria-label="Main">{SIMPLE.map(item)}</div> : main.map((g) => { const closed = !!shut[g.group] && !collapsed; return (
          <div className={cx('sb-group', closed && 'shut')} key={g.group} role="group" aria-label={g.group}>
            {g.group !== 'Main' && <button className="sb-label btn-l" onClick={() => flip(g.group)} aria-expanded={!closed} tabIndex={collapsed ? -1 : 0}><span>{g.group}</span><I n="chev" size={12} /></button>}
            {g.items.map(item)}
          </div>); })}
        {collapsed && <button className="sb-item" data-tip="Expand navigation" onClick={onToggle} aria-label="Expand navigation" style={{ marginTop: 16 }}><I n="chev" /></button>}
      </nav>
      <TeamStrip collapsed={collapsed} onNavigate={onNavigate} />
      <div className="sb-pinned" role="group" aria-label="Advanced">{!collapsed && <div className="sb-label">Advanced</div>}{(simple ? SIMPLE_PINNED : sys.items).map(item)}
        <button className="sb-item sb-mode" data-tip={simple ? 'Show all tools' : 'Simple view'} onClick={() => { if (simple) { useStore.getState().setTab('tools'); return; } setSimple(true); }}
          title={simple ? 'See every tool (research, calendar, analytics, advanced AI tools)' : 'Back to the essentials'}><I n={simple ? 'grid' : 'focus'} /><span className="t">{simple ? 'Show all tools' : 'Simple view'}</span></button>
        <Account collapsed={collapsed} /></div>
    </aside>
  );
}

/* ───────── top bar ───────── */
function BrandSelect() {
  const brands = useStore((s) => s.brands); const active = useStore((s) => s.activeBrandId); const setTab = useStore((s) => s.setTab);
  const usable = brands.filter((b) => b.status === 'active');
  if (!usable.length) return <Btn small onClick={() => setTab('brands')} icon="plus">Add brand</Btn>;
  return <div className="brandsel"><select value={active ?? ''} onChange={(e) => void useStore.getState().setActiveBrand(e.target.value || null)} aria-label="Active brand">
    <option value="">No brand selected</option>{usable.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div>;
}

export function TopBar({ onMenu, onSearch }: { onMenu: () => void; onSearch: () => void }) {
  const tab = useStore((s) => s.tab); const setTab = useStore((s) => s.setTab); const pending = useStore((s) => s.approvals.length); const killed = useStore((s) => s.killed);
  const brandId = useStore((s) => s.activeBrandId); const rev = useStore((s) => s.intelRev); const mode = useStore((s) => s.mode); const setupRequired = useStore((s) => s.setupRequired);
  const wf = useStore((s) => activeWorkflow(s.workflows)); const muted = useStore((s) => s.muted); const toast = useStore((s) => s.toast);
  const { data: runs } = useAsync(() => (brandId ? intelApi.runs(brandId).catch(() => []) : Promise.resolve([])), [brandId, rev]);
  const { data: env } = useAsync(() => api.env().catch(() => null), [rev, setupRequired]);
  const run = (runs ?? [])[0] && ['queued', 'running', 'needs_input', 'paused'].includes((runs ?? [])[0].status) ? (runs ?? [])[0] : null;
  const label = ALL_NAV.find((n) => n.id === tab)?.label ?? 'Foundry';
  const toggleKill = async () => { try { if (killed) await api.release(); else if (await ask('Emergency stop\n\nStop ALL workflows now, revoke every task grant, and block new work, model calls and tool use until you release it?')) await api.kill('Engaged from the top bar'); } catch (e) { toast({ kind: 'error', title: 'Emergency stop failed', body: (e as Error).message }); } };
  const model = env?.defaultModel;
  return (
    <header className="topbar">
      <button className="iconbtn only-mobile" onClick={onMenu} aria-label="Open navigation"><I n="menu" /></button>
      <nav className="crumb" aria-label="Breadcrumb">{!SIMPLE.some((n) => n.id === tab) && !SIMPLE_PINNED.some((n) => n.id === tab) && tab !== 'tools' && <><button className="crumb-root hide-sm" onClick={() => setTab('tools')}>All tools</button><span className="hide-sm" aria-hidden>/</span></>}<b aria-current="page">{label}</b></nav>
      <BrandSelect />
      <button className="searchbtn" onClick={onSearch} aria-label="Search or jump to…"><I n="search" /><span>Search or jump to…</span><kbd>⌘K</kbd></button>
      {run ? <button className="chip" onClick={() => setTab('research')} title="Open Research"><span className="status live" style={{ ['--c' as string]: 'var(--cyan)' }}><i />Research · {run.status === 'needs_input' ? 'needs input' : `${run.stages.filter((s) => !['pending', 'running'].includes(s.status)).length}/${run.stages.length}`}</span></button>
        : wf ? <button className="chip" onClick={() => setTab('workflows')} title={wf.title}><span className="status live" style={{ ['--c' as string]: 'var(--cyan)' }}><i />Mission · {Math.round(wf.progress * 100)}%</span></button> : null}
      <button className="iconbtn" onClick={() => setTab('approvals')} aria-label={pending ? `${pending} pending approvals` : 'Approvals'} title="Approvals"><I n="bell" />{pending > 0 && <span className="dot">{pending}</span>}</button>
      <button className="chip hide-md" onClick={() => setTab('setup')} title="AI status — open Settings">
        <span className="status" style={{ ['--c' as string]: setupRequired ? 'var(--amber)' : 'var(--teal)' }}><i /></span>
        {setupRequired ? <span>No model</span> : <span className="mono">{model?.model ?? 'model'}</span>}{mode === 'test' && <span className="dim">· test</span>}
      </button>
      <Menu trigger={({ toggle }) => <button className="avatar" onClick={toggle} aria-label="Workspace menu" aria-haspopup="menu">O</button>}>
        {(close) => <>
          <div className="mh">Workspace owner</div>
          <button onClick={() => { setTab('settings'); close(); }}><I n="gear" size={16} />Settings</button>
          <button onClick={() => { setTab('env'); close(); }}><I n="plug" size={16} />Providers</button>
          <button onClick={() => { setTab('onboarding'); close(); }}><I n="flag" size={16} />Setup guide</button>
          <button onClick={() => useStore.getState().setMuted(!muted)}><I n={muted ? 'mute' : 'sound'} size={16} />{muted ? 'Turn sound on' : 'Turn sound off'}</button>
          <button onClick={() => { window.open('/site/', '_blank', 'noopener'); close(); }}><I n="link" size={16} />Welcome page</button>
          <hr />
          <button className="danger" onClick={() => { void toggleKill(); close(); }}><I n="power" size={16} />{killed ? 'Release emergency stop' : 'Emergency stop'}</button>
        </>}
      </Menu>
    </header>
  );
}

/* ───────── bottom bar on phones: the core destinations, with More opening the full navigation ───────── */
const TABBAR: { id: Tab; label: string; icon: string }[] = [
  { id: 'home', label: 'Home', icon: 'home' }, { id: 'opportunities', label: 'Ideas', icon: 'bulb' }, { id: 'create', label: 'Create', icon: 'pen' }, { id: 'office', label: 'Team', icon: 'agents' },
];
export function TabBar({ onMore }: { onMore: () => void }) {
  const tab = useStore((s) => s.tab); const setTab = useStore((s) => s.setTab); const pending = useStore((s) => s.approvals.length);
  const inMore = !TABBAR.some((t) => t.id === tab);
  return (
    <nav className="tabbar" aria-label="Main">
      {TABBAR.map((t) => <button key={t.id} aria-current={tab === t.id ? 'page' : undefined} onClick={() => setTab(t.id)}><I n={t.icon} /><span>{t.label}</span></button>)}
      <button aria-current={inMore ? 'page' : undefined} onClick={onMore} aria-label={pending ? `More, ${pending} waiting for approval` : 'More'}><I n="menu" /><span>More</span>{pending > 0 && <span className="tb-n" aria-hidden>{pending}</span>}</button>
    </nav>
  );
}

/* ───────── command palette (⌘K) ───────── */
interface Item { id: string; group: string; label: string; hint?: string; run: () => void }
export function CommandPalette({ onClose, onNewMission }: { onClose: () => void; onNewMission: () => void }) {
  const [q, setQ] = useState(''); const [sel, setSel] = useState(0); const [remote, setRemote] = useState<Item[]>([]);
  const setTab = useStore((s) => s.setTab); const brands = useStore((s) => s.brands); const agents = useStore((s) => s.agents); const order = useStore((s) => s.order); const brandId = useStore((s) => s.activeBrandId);
  const go = (t: Tab, seed?: { page: Tab; q: string }) => { if (seed) useStore.setState({ seed }); setTab(t); onClose(); };
  const base: Item[] = useMemo(() => [
    ...ALL_NAV.map((n): Item => ({ id: `nav:${n.id}`, group: 'Go to', label: n.label, hint: n.group, run: () => go(n.id as Tab) })),
    { id: 'act:project', group: 'Actions', label: 'Start a new creative project', run: () => { onClose(); onNewMission(); } },
    { id: 'act:research', group: 'Actions', label: 'Run brand research', hint: brandId ? undefined : 'choose a brand first', run: () => go('research') },
    ...brands.filter((b) => b.status === 'active').map((b): Item => ({ id: `brand:${b.id}`, group: 'Switch brand', label: b.name, hint: b.domain ?? undefined, run: () => { void useStore.getState().setActiveBrand(b.id); onClose(); } })),
    ...order.map((id): Item => ({ id: `agent:${id}`, group: 'Agents', label: agents[id]?.name ?? id, hint: agents[id]?.role, run: () => { useStore.getState().selectAgent(id, true); onClose(); } })),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [brands, agents, order, brandId]);
  const needle = q.trim().toLowerCase();
  const local = needle ? base.filter((i) => `${i.label} ${i.hint ?? ''} ${ALL_NAV.find((n) => `nav:${n.id}` === i.id)?.keywords ?? ''}`.toLowerCase().includes(needle)) : base.filter((i) => i.group !== 'Agents' && i.group !== 'Switch brand').slice(0, 12);
  useEffect(() => {
    setRemote([]); if (!brandId || needle.length < 2) return; let live = true;
    const t = setTimeout(async () => {
      try {
        const [facts, nodes] = await Promise.all([intelApi.facts(brandId, { q: needle, status: 'grounded' }).catch(() => []), intelApi.graphSearch(brandId, needle).catch(() => [])]);
        if (!live) return;
        setRemote([...facts.slice(0, 5).map((f): Item => ({ id: `fact:${f.id}`, group: 'Evidence', label: f.statement.slice(0, 90), hint: f.claimType, run: () => go('intel', { page: 'intel', q: needle }) })),
          ...nodes.slice(0, 5).map((n): Item => ({ id: `node:${n.id}`, group: 'Knowledge graph', label: n.label, hint: n.type, run: () => go('graph', { page: 'graph', q: n.label }) }))]);
      } catch { /* search is best-effort */ }
    }, 220);
    return () => { live = false; clearTimeout(t); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needle, brandId]);
  const items = [...local, ...remote]; useEffect(() => setSel(0), [needle, remote.length]);
  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => { listRef.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' }); }, [sel]);
  const onKey = (e: React.KeyboardEvent) => { if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(items.length - 1, s + 1)); } else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); } else if (e.key === 'Enter') { e.preventDefault(); items[sel]?.run(); } };
  let lastGroup = '';
  return (
    <div className="modal-bg palette-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Search" onKeyDown={onKey}>
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={brandId ? 'Search pages, brands, agents, evidence and graph…' : 'Search pages, brands and agents…'} aria-label="Search" />
        <ul ref={listRef} role="listbox">
          {items.length === 0 && <li className="muted" style={{ padding: 16 }}>No results for “{q}”.</li>}
          {items.map((it, i) => { const head = it.group !== lastGroup; lastGroup = it.group; return <li key={it.id} role="option" aria-selected={i === sel}>{head && <div className="ph">{it.group}</div>}<button className={i === sel ? 'on' : ''} onMouseEnter={() => setSel(i)} onClick={it.run}><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.label}</span>{it.hint && <small>{it.hint}</small>}</button></li>; })}
        </ul>
      </div>
    </div>
  );
}

/* ───────── toasts ───────── */
export function Toasts() {
  const toasts = useStore((s) => s.toasts); const dismiss = useStore((s) => s.dismissToast); const setTab = useStore((s) => s.setTab);
  return <div className="toasts" role="status" aria-live="polite">{toasts.map((t) => <div key={t.id} className={cx('toast', t.kind)} onClick={() => { dismiss(t.id); if (t.title === 'Approval needed' || t.title === 'Needs your attention') setTab('approvals'); }}>
    <div style={{ flex: 1 }}><b>{t.title}</b>{t.body && <span>{t.body}</span>}</div><button className="iconbtn" style={{ width: 24, height: 24 }} aria-label="Dismiss" onClick={(e) => { e.stopPropagation(); dismiss(t.id); }}><I n="x" size={14} /></button></div>)}</div>;
}

/* ───────── new project dialog ───────── */
export function Composer({ onClose }: { onClose: () => void }) {
  const activeBrand = useStore((s) => s.brands.find((b) => b.id === s.activeBrandId)); const setTab = useStore((s) => s.setTab); const openProject = useStore((s) => s.openProject);
  return (
    <Modal onClose={onClose} label="New creative project">
      <div><h2>New creative project</h2><p className="muted" style={{ marginTop: 4 }}>{activeBrand ? <>For <b style={{ color: 'var(--hi)' }}>{activeBrand.name}</b>. Noah gathers evidence, Mira pitches original concepts and writes the script, Ava critiques (max 3 rounds), and you approve before anything paid is generated.</> : <>Choose or create a brand first — projects use its research and voice.</>}</p></div>
      {activeBrand ? <BriefForm compact brandId={activeBrand.id} onCancel={onClose} onCreated={(p) => { openProject(p.id); onClose(); }} />
        : <div className="modal-f"><Btn onClick={onClose}>Cancel</Btn><Btn kind="primary" onClick={() => { onClose(); setTab('brands'); }}>Open Brands</Btn></div>}
    </Modal>
  );
}

/** Shown only on a multi-user server: who is signed in, and a way out. */
function Account({ collapsed }: { collapsed: boolean }) {
  const me = currentAccount();
  if (!me) return null;
  return <button className="sb-item" data-tip={`Sign out ${me.email}`} title={me.email} onClick={() => void signOut()}><I n="flag" /><span className="t">Sign out{collapsed ? '' : ` · ${me.name || me.email}`}</span></button>;
}
