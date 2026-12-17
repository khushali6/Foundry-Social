import { useMemo, useState } from 'react';
import { useStore, type Tab } from '../store';
import { ALL_NAV } from '../nav';
import { I } from '../icons';

/** Every tool, grouped by what it is for. The sidebar stays simple; this page is the way into everything else. */
const GROUPS: { id: string; title: string; blurb: string; tabs: Tab[] }[] = [
  { id: 'content', title: 'Content', blurb: 'Approve, store, schedule and report on what your team makes.', tabs: ['approvals', 'library', 'production', 'calendar', 'plan', 'reports', 'performance'] },
  { id: 'research', title: 'Research', blurb: 'Evidence about your market, rivals and audience.', tabs: ['research', 'competitors', 'audience', 'signals', 'analysis', 'graph'] },
  { id: 'brand', title: 'Brand', blurb: 'Who you are: profile, taste, voice and connected accounts.', tabs: ['brands', 'intel', 'taste', 'social'] },
  { id: 'setup', title: 'Setup', blurb: 'Models, keys, connections and the setup checklist.', tabs: ['setup', 'providers', 'env', 'settings', 'onboarding'] },
  { id: 'advanced', title: 'Under the hood', blurb: 'What the team did and what it remembers, plus two older tools.', tabs: ['activity', 'traces', 'memory', 'studio', 'workflows'] },
];

export function ToolsView() {
  const setTab = useStore((s) => s.setTab); const simple = useStore((s) => s.simple); const setSimple = useStore((s) => s.setSimple);
  const [q, setQ] = useState('');
  const byId = useMemo(() => new Map(ALL_NAV.map((n) => [n.id, n])), []);
  const hits = useMemo(() => { const t = q.trim().toLowerCase(); return t ? ALL_NAV.filter((n) => n.id !== 'tools' && `${n.label} ${n.keywords ?? ''} ${n.group}`.toLowerCase().includes(t)) : []; }, [q]);
  return (
    <div className="view"><div className="view-inner tl">
      <header className="tl-head">
        <div><h1>All tools</h1><p>Everything Foundry can do, grouped by what it is for. You never need these to make a post — they are here when you want more.</p></div>
        <input className="ig-search" type="search" placeholder="Search tools…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search tools" autoFocus />
      </header>
      {q.trim() ? (
        <div className="tl-hits">{hits.length ? hits.map((n) => (
          <button key={n.id} className="tl-hit" onClick={() => setTab(n.id)}><I n={n.icon} /><b>{n.label}</b><small>{n.group}</small><I n="chev" size={14} className="tl-go" /></button>))
          : <p className="hm-note">No tool matches “{q}”.</p>}</div>
      ) : (
        <div className="tl-index">{GROUPS.map((g) => (
          <section key={g.id} className="tl-group" aria-labelledby={`tl-${g.id}`}>
            <div className="tl-gh"><h2 id={`tl-${g.id}`}>{g.title}</h2><p>{g.blurb}</p></div>
            <ul>{g.tabs.map((t) => { const n = byId.get(t); return n ? <li key={t}><button onClick={() => setTab(t)}><I n={n.icon} size={16} /><span>{n.label}</span><I n="chev" size={13} className="tl-go" /></button></li> : null; })}</ul>
          </section>))}</div>
      )}
      <footer className="tl-foot">
        <span>{simple ? 'The sidebar shows the five essentials.' : 'The sidebar shows every tool.'}</span>
        <button className="linkbtn" onClick={() => setSimple(!simple)}>{simple ? 'Show all tools in the sidebar' : 'Back to the simple sidebar'}</button>
      </footer>
    </div></div>
  );
}
