import { useState } from 'react';
import type { MemoryDto, MemoryKind } from '@foundry/shared';
import { api } from '../api';
import { useStore } from '../store';
import { Btn, Card, Empty, Field, Tag, ago, useAsync } from '../ui';

const KINDS: MemoryKind[] = ['fact', 'preference', 'decision', 'lesson', 'task_summary', 'note'];
const KC: Record<string, string> = { fact: '#60a5fa', preference: '#f472b6', decision: '#fbbf24', lesson: '#fb923c', task_summary: '#94a3b8', note: '#a78bfa' };

export function MemoryView() {
  const agents = useStore((s) => s.agents); const toast = useStore((s) => s.toast);
  const [scope, setScope] = useState(''); const [kind, setKind] = useState(''); const [q, setQ] = useState('');
  const { data, reload } = useAsync(() => api.memory({ scope: scope && scope !== 'shared' ? 'agent' : scope || undefined, agentId: scope && scope !== 'shared' ? scope : undefined, q: q || undefined }), [scope, q]);
  const rows = (data ?? []).filter((m) => !kind || m.kind === kind);
  const run = async (fn: () => Promise<unknown>, ok?: string) => { try { await fn(); if (ok) toast({ kind: 'success', title: ok }); reload(); } catch (e) { toast({ kind: 'error', title: 'Failed', body: (e as Error).message }); } };
  return (
    <div className="view"><div className="view-inner">
      <div className="hstack" style={{ justifyContent: 'space-between' }}><div><h2>Memory</h2><div className="sub">What each agent and the team remember. Agents retrieve only the few items relevant to a task. You can correct or delete anything.</div></div><Btn onClick={() => run(async () => { const r = await api.pruneMemory(); toast({ kind: 'info', title: `Pruned ${r.removed} expired item(s)` }); })}>Prune expired</Btn></div>
      <AddMemory onAdd={(b) => run(() => api.addMemory(b), 'Memory saved')} />
      <div className="hstack"><input style={{ width: 260 }} placeholder="Search memory…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select style={{ width: 170 }} value={scope} onChange={(e) => setScope(e.target.value)}><option value="">All memory</option><option value="shared">Shared team memory</option>{Object.values(agents).map((a) => <option key={a.id} value={a.id}>{a.name}'s memory</option>)}</select>
        <select style={{ width: 150 }} value={kind} onChange={(e) => setKind(e.target.value)}><option value="">All kinds</option>{KINDS.map((k) => <option key={k} value={k}>{k.replace('_', ' ')}</option>)}</select><small>{rows.length} items</small></div>
      {rows.length === 0 ? <Card><Empty art="memory" compact>No memories match. They are created when agents finish tasks, learn from failures, or when you add one.</Empty></Card> : <div className="grid2">{rows.map((m) => <Item key={m.id} m={m} owner={m.agentId ? agents[m.agentId]?.name ?? m.agentId : 'Team'} onSave={(content) => run(() => api.patchMemory(m.id, { content }), 'Corrected')} onDelete={() => run(() => api.deleteMemory(m.id), 'Deleted')} onImportance={(v) => run(() => api.patchMemory(m.id, { importance: v }))} onTrust={() => run(() => api.patchMemory(m.id, { trust: 'trusted' }), 'Marked trusted')} />)}</div>}
    </div></div>
  );
}
function Item({ m, owner, onSave, onDelete, onImportance, onTrust }: { m: MemoryDto; owner: string; onSave: (c: string) => void; onDelete: () => void; onImportance: (v: number) => void; onTrust: () => void }) {
  const [edit, setEdit] = useState(false); const [text, setText] = useState(m.content);
  return (
    <Card>
      <div className="hstack" style={{ justifyContent: 'space-between' }}><span className="hstack"><Tag color={KC[m.kind]}>{m.kind.replace('_', ' ')}</Tag><Tag>{owner}</Tag>{m.trust === 'unverified' && <Tag color="#fbbf24">unverified — learned from untrusted content</Tag>}</span><small>{ago(m.updatedAt)}</small></div>
      {edit ? <textarea style={{ marginTop: 8 }} value={text} onChange={(e) => setText(e.target.value)} rows={3} /> : <div style={{ margin: '8px 0', lineHeight: 1.5 }}>{m.content}</div>}
      <small>Source: {m.source ?? 'unknown'}{m.expiresAt ? ` · expires ${ago(m.expiresAt)}` : ''}{m.lastAccessedAt ? ` · last used ${ago(m.lastAccessedAt)}` : ' · never used yet'}</small>
      <div className="hstack" style={{ marginTop: 8, justifyContent: 'space-between' }}>
        <label className="hstack" title="Importance influences retrieval and retention"><small>Importance</small><input type="range" min={0} max={1} step={0.1} style={{ width: 90, padding: 0 }} value={m.importance} onChange={(e) => onImportance(Number(e.target.value))} /></label>
        <span className="hstack">{m.trust === 'unverified' && <Btn small onClick={() => onTrust()} title="You vouch for this memory; it will be treated as trusted">Mark trusted</Btn>}{edit ? <><Btn small kind="primary" onClick={() => { onSave(text); setEdit(false); }}>Save</Btn><Btn small onClick={() => { setText(m.content); setEdit(false); }}>Cancel</Btn></> : <Btn small onClick={() => setEdit(true)}>Correct</Btn>}<Btn small kind="danger" onClick={() => confirm('Delete this memory?') && onDelete()}>Delete</Btn></span>
      </div>
    </Card>
  );
}
function AddMemory({ onAdd }: { onAdd: (b: unknown) => void }) {
  const agents = useStore((s) => s.agents); const [scope, setScope] = useState('shared'); const [kind, setKind] = useState<MemoryKind>('preference'); const [content, setContent] = useState(''); const [days, setDays] = useState('');
  return (
    <Card title="Add memory">
      <div className="row3"><Field label="Belongs to"><select value={scope} onChange={(e) => setScope(e.target.value)}><option value="shared">Shared team memory</option>{Object.values(agents).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field><Field label="Kind"><select value={kind} onChange={(e) => setKind(e.target.value as MemoryKind)}>{KINDS.map((k) => <option key={k} value={k}>{k.replace('_', ' ')}</option>)}</select></Field><Field label="Keep for (days, optional)"><input type="number" min={1} value={days} onChange={(e) => setDays(e.target.value)} placeholder="forever" /></Field></div>
      <div className="hstack" style={{ marginTop: 10, flexWrap: 'nowrap' }}><input value={content} onChange={(e) => setContent(e.target.value)} placeholder="e.g. We always write in a friendly but concise brand voice." /><Btn kind="primary" disabled={!content.trim()} onClick={() => { onAdd({ scope: scope === 'shared' ? 'shared' : 'agent', agentId: scope === 'shared' ? null : scope, kind, content: content.trim(), retentionDays: days ? Number(days) : null, importance: kind === 'preference' || kind === 'decision' ? 0.8 : 0.6 }); setContent(''); }}>Add</Btn></div>
    </Card>
  );
}
