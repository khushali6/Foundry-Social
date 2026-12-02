import { useState } from 'react';
import type { MemoryDto, MemoryKind } from '@foundry/shared';
import { api } from '../api';
import { useStore } from '../store';
import { Btn, Card, DataTable, Drawer, Empty, Field, Loading, Modal, SearchInput, Tag, ago, fmtDate, useAsync } from '../ui';
import { Page } from '../intel/common';

const KINDS: MemoryKind[] = ['fact', 'preference', 'decision', 'lesson', 'task_summary', 'note'];
const KC: Record<string, string> = { fact: '#6fb0e8', preference: '#c58fb3', decision: '#e3b45f', lesson: '#e08e5c', task_summary: '#8a99ab', note: '#8d9fd6' };
const label = (k: string) => k.replace('_', ' ');

export function MemoryView() {
  const agents = useStore((s) => s.agents); const toast = useStore((s) => s.toast);
  const [scope, setScope] = useState(''); const [kind, setKind] = useState(''); const [trust, setTrust] = useState(''); const [q, setQ] = useState(''); const [open, setOpen] = useState<string | null>(null); const [add, setAdd] = useState(false);
  const { data, reload, loading } = useAsync(() => api.memory({ scope: scope && scope !== 'shared' ? 'agent' : scope || undefined, agentId: scope && scope !== 'shared' ? scope : undefined, q: q || undefined }), [scope, q]);
  const rows = (data ?? []).filter((m) => (!kind || m.kind === kind) && (!trust || m.trust === trust));
  const owner = (m: MemoryDto) => (m.agentId ? agents[m.agentId]?.name ?? m.agentId : 'Team');
  const run = async (fn: () => Promise<unknown>, ok?: string) => { try { await fn(); if (ok) toast({ kind: 'success', title: ok }); reload(); } catch (e) { toast({ kind: 'error', title: 'Failed', body: (e as Error).message }); } };
  const cur = (data ?? []).find((m) => m.id === open);
  const unverified = (data ?? []).filter((m) => m.trust === 'unverified').length;
  return (
    <Page title="Memory" sub="What each agent and the team remember. Agents retrieve only the few items relevant to a task. You can inspect, correct or delete anything."
      right={<><Btn onClick={() => void run(async () => { const r = await api.pruneMemory(); toast({ kind: 'info', title: `Pruned ${r.removed} expired item(s)` }); })}>Prune expired</Btn><Btn kind="primary" onClick={() => setAdd(true)}>Add memory</Btn></>}>
      <div className="toolbar">
        <SearchInput value={q} onChange={setQ} placeholder="Search memory" label="Search memory" />
        <select value={scope} onChange={(e) => setScope(e.target.value)} aria-label="Scope"><option value="">All scopes</option><option value="shared">Shared team memory</option>{Object.values(agents).map((a) => <option key={a.id} value={a.id}>{a.name}'s memory</option>)}</select>
        <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Kind"><option value="">All kinds</option>{KINDS.map((k) => <option key={k} value={k}>{label(k)}</option>)}</select>
        <select value={trust} onChange={(e) => setTrust(e.target.value)} aria-label="Trust"><option value="">Any trust</option><option value="trusted">Trusted</option><option value="unverified">Unverified{unverified ? ` (${unverified})` : ''}</option></select>
        <span className="spacer" /><span className="dim" style={{ fontSize: 13 }}>{rows.length} item{rows.length === 1 ? '' : 's'}</span>
      </div>
      {loading && !data ? <Loading /> : rows.length === 0 ? <Card><Empty title={q || scope || kind || trust ? 'Nothing matches' : 'No memories yet'} action={<Btn kind="primary" onClick={() => setAdd(true)}>Add a memory</Btn>}>{q || scope || kind || trust ? 'Try clearing a filter.' : 'Memories are created when agents finish tasks or learn from failures, or when you add one. Nothing is remembered silently from untrusted web content without being marked unverified.'}</Empty></Card> :
        <DataTable label="Memory" rows={rows} rowKey={(m) => m.id} onRow={(m) => setOpen(m.id)} pageSize={15} initialSort={{ key: 'updated', dir: -1 }} selectedKey={open} cols={[
          { key: 'c', header: 'Memory', render: (m) => <div style={{ maxWidth: 520, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.content}</div> },
          { key: 'k', header: 'Kind', sort: (a, b) => a.kind.localeCompare(b.kind), render: (m) => <Tag color={KC[m.kind]}>{label(m.kind)}</Tag> },
          { key: 'o', header: 'Scope', sort: (a, b) => owner(a).localeCompare(owner(b)), render: owner },
          { key: 'i', header: 'Importance', num: true, sort: (a, b) => a.importance - b.importance, render: (m) => `${Math.round(m.importance * 100)}%` },
          { key: 't', header: 'Trust', render: (m) => m.trust === 'unverified' ? <Tag color="#e3b45f">unverified</Tag> : <span className="dim">trusted</span> },
          { key: 'e', header: 'Expires', render: (m) => (m.expiresAt ? ago(m.expiresAt).replace(' ago', '') : 'never') },
          { key: 'updated', header: 'Updated', sort: (a, b) => a.updatedAt.localeCompare(b.updatedAt), render: (m) => ago(m.updatedAt) }]} />}
      {cur && <Detail key={cur.id} m={cur} owner={owner(cur)} onClose={() => setOpen(null)} run={run} />}
      {add && <AddMemory onClose={() => setAdd(false)} onAdd={(b) => run(() => api.addMemory(b), 'Memory saved').then(() => setAdd(false))} />}
    </Page>
  );
}

function Detail({ m, owner, onClose, run }: { m: MemoryDto; owner: string; onClose: () => void; run: (fn: () => Promise<unknown>, ok?: string) => Promise<void> }) {
  const [text, setText] = useState(m.content); const [imp, setImp] = useState(m.importance); const [del, setDel] = useState(false); const dirty = text !== m.content || imp !== m.importance;
  return (
    <Drawer title={label(m.kind)} sub={`${owner} · updated ${fmtDate(m.updatedAt)}`} onClose={onClose}
      footer={<><Btn kind="danger" onClick={() => setDel(true)}>Delete</Btn><Btn kind="primary" disabled={!dirty || text.trim().length < 2} onClick={() => void run(() => api.patchMemory(m.id, { content: text.trim(), importance: imp }), 'Memory corrected')}>Save changes</Btn></>}>
      <div className="stack lg">
        {m.trust === 'unverified' && <div className="banner warn"><span>Learned from untrusted content, so it is not used as an instruction until you vouch for it.</span><Btn small onClick={() => void run(() => api.patchMemory(m.id, { trust: 'trusted' }), 'Marked trusted')}>Mark trusted</Btn></div>}
        <Field label="Content"><textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} /></Field>
        <Field label={`Importance · ${Math.round(imp * 100)}%`} hint="Higher importance is retrieved more readily and kept longer."><input type="range" min={0} max={1} step={0.05} value={imp} onChange={(e) => setImp(Number(e.target.value))} /></Field>
        <dl className="kv"><dt>Source</dt><dd>{m.source ?? 'unknown'}</dd><dt>Created</dt><dd>{fmtDate(m.createdAt)}</dd><dt>Expires</dt><dd>{m.expiresAt ? fmtDate(m.expiresAt) : 'never'}</dd><dt>Last used</dt><dd>{m.lastAccessedAt ? fmtDate(m.lastAccessedAt) : 'never used yet'}</dd></dl>
      </div>
      {del && <Modal label="Delete memory" onClose={() => setDel(false)}><h3>Delete this memory?</h3><p className="muted">Agents will no longer be able to retrieve it. This cannot be undone.</p><div className="modal-f"><Btn onClick={() => setDel(false)}>Cancel</Btn><Btn kind="danger" onClick={() => void run(() => api.deleteMemory(m.id), 'Memory deleted').then(onClose)}>Delete</Btn></div></Modal>}
    </Drawer>
  );
}

function AddMemory({ onAdd, onClose }: { onAdd: (b: unknown) => void; onClose: () => void }) {
  const agents = useStore((s) => s.agents); const [scope, setScope] = useState('shared'); const [kind, setKind] = useState<MemoryKind>('preference'); const [content, setContent] = useState(''); const [days, setDays] = useState('');
  return (
    <Modal label="Add memory" onClose={onClose}>
      <h3>Add memory</h3>
      <div className="stack" style={{ marginTop: 16 }}>
        <Field label="Content"><textarea rows={3} autoFocus value={content} onChange={(e) => setContent(e.target.value)} placeholder="e.g. We always write in a friendly but concise brand voice." /></Field>
        <div className="row2"><Field label="Belongs to"><select value={scope} onChange={(e) => setScope(e.target.value)}><option value="shared">Shared team memory</option>{Object.values(agents).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
          <Field label="Kind"><select value={kind} onChange={(e) => setKind(e.target.value as MemoryKind)}>{KINDS.map((k) => <option key={k} value={k}>{label(k)}</option>)}</select></Field></div>
        <Field label="Keep for (days)" hint="Leave blank to keep until you delete it."><input type="number" min={1} value={days} onChange={(e) => setDays(e.target.value)} placeholder="forever" /></Field>
      </div>
      <div className="modal-f"><Btn onClick={onClose}>Cancel</Btn><Btn kind="primary" disabled={!content.trim()} onClick={() => onAdd({ scope: scope === 'shared' ? 'shared' : 'agent', agentId: scope === 'shared' ? null : scope, kind, content: content.trim(), retentionDays: days ? Number(days) : null, importance: kind === 'preference' || kind === 'decision' ? 0.8 : 0.5 })}>Save</Btn></div>
    </Modal>
  );
}
