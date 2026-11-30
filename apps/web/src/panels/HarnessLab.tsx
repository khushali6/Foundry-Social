import { useEffect, useMemo, useState } from 'react';
import type { ConfigVersionDto, FinalRule, HarnessConfig, PolicyDecisionDto, SkillContent, SkillDto } from '@foundry/shared';
import { FINAL_RULE_TYPES } from '@foundry/shared';
import { api } from '../api';
import { useStore } from '../store';
import { Btn, Card, Empty, Field, Tag, ago, useAsync } from '../ui';

type Sub = 'profiles' | 'skills' | 'policy' | 'security';
const SUBS: [Sub, string][] = [['profiles', 'Profiles & versions'], ['skills', 'Skills'], ['policy', 'Tools & policy'], ['security', 'Security']];
const DEC: Record<string, string> = { allow: '#34d399', notify: '#60a5fa', approval: '#fbbf24', deny: '#f87171' };

export function HarnessLab() {
  const [sub, setSub] = useState<Sub>('profiles');
  return (
    <div className="view"><div className="view-inner">
      <div><h2>Harness Lab</h2><div className="sub">The runtime around the model: what each agent sees (context), what it may do (tools & policy), how its work is checked (verification), and every change to it (versions). The model is the brain; this is everything else.</div></div>
      <div className="tabs">{SUBS.map(([k, l]) => <button key={k} className={sub === k ? 'on' : ''} onClick={() => setSub(k)}>{l}</button>)}</div>
      {sub === 'profiles' && <Profiles />}{sub === 'skills' && <Skills />}{sub === 'policy' && <Policy />}{sub === 'security' && <Security />}
    </div></div>
  );
}

/* ───────────── profiles ───────────── */
function Profiles() {
  const profiles = useAsync(() => api.profiles(), []); const models = useAsync(() => api.providers(), []); const agents = useStore((s) => s.agents); const order = useStore((s) => s.order); const toast = useStore((s) => s.toast);
  const [sel, setSel] = useState('research'); const profile = profiles.data?.find((p) => p.id === sel) ?? profiles.data?.[0];
  const versions = useAsync(() => (profile ? api.versions('profile', profile.id) : Promise.resolve([] as ConfigVersionDto[])), [profile?.id, profiles.data]);
  const [cfg, setCfg] = useState<HarnessConfig | null>(null); const [note, setNote] = useState(''); const [json, setJson] = useState<string | null>(null); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (profile) { setCfg(structuredClone(profile.activeVersion.content as HarnessConfig)); setJson(null); setErr(null); setNote(''); } }, [profile?.activeVersion.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = useMemo(() => !!profile && !!cfg && JSON.stringify(cfg) !== JSON.stringify(profile.activeVersion.content), [cfg, profile]);
  if (!profiles.data || !profile || !cfg) return <Empty art="lab" compact>Loading…</Empty>;
  const set = (fn: (c: HarnessConfig) => void) => setCfg((c) => { const n = structuredClone(c!); fn(n); return n; });
  const save = async () => { setErr(null); try { const c = json !== null ? JSON.parse(json) : cfg; await api.saveProfile(profile.id, c, note || 'Edited in Harness Lab'); toast({ kind: 'success', title: 'New version saved & activated' }); profiles.reload(); } catch (e) { setErr((e as Error).message); } };
  const num = (v: string) => (v === '' ? null : Number(v));
  const modelOpts = models.data?.models ?? [];
  return (
    <div className="split" style={{ gridTemplateColumns: '260px 1fr' }}>
      <div className="stack" style={{ gap: 8 }}>
        {profiles.data.map((p) => <div key={p.id} className={`list-item${p.id === profile.id ? ' sel' : ''}`} onClick={() => setSel(p.id)}><b style={{ fontSize: 13 }}>{p.name} {p.builtin && <Tag>built-in</Tag>}</b><small>{p.description}</small><small>v{p.activeVersion.version} · {p.agents.length ? p.agents.map((a) => agents[a]?.name ?? a).join(', ') : 'no agents'}</small></div>)}
        <Btn onClick={async () => { const name = prompt('New profile name'); if (name) { try { await api.createProfile({ name, description: '', config: cfg }); profiles.reload(); } catch (e) { toast({ kind: 'error', title: 'Could not create', body: (e as Error).message }); } } }}>＋ New profile (copy of this)</Btn>
      </div>
      <div className="stack">
        <Card title={`${profile.name} — active v${profile.activeVersion.version}`} right={<span className="hstack">{dirty && <Tag color="#fbbf24">unsaved changes</Tag>}<Btn small onClick={() => setJson(json === null ? JSON.stringify(cfg, null, 2) : null)}>{json === null ? '{ } Advanced JSON' : 'Form view'}</Btn></span>}>
          {json !== null ? <textarea className="mono" rows={22} value={json} onChange={(e) => setJson(e.target.value)} /> : (
            <div className="stack">
              <small>AGENT LOOP & BUDGETS</small>
              <div className="row3"><Field label="Step limit (blank = agent's own)"><input type="number" value={cfg.loop.stepLimit ?? ''} onChange={(e) => set((c) => { c.loop.stepLimit = num(e.target.value); })} /></Field><Field label="Max repair attempts"><input type="number" value={cfg.loop.maxRepairs} onChange={(e) => set((c) => { c.loop.maxRepairs = Number(e.target.value); })} /></Field><Field label="Max tool calls / task (blank = unlimited)"><input type="number" value={cfg.loop.maxToolCalls ?? ''} onChange={(e) => set((c) => { c.loop.maxToolCalls = num(e.target.value); })} /></Field></div>
              <small>CONTEXT BUILDER</small>
              <div className="row3"><Field label="Max prompt tokens"><input type="number" value={cfg.context.maxPromptTokens} onChange={(e) => set((c) => { c.context.maxPromptTokens = Number(e.target.value); })} /></Field><Field label="Reserved for output"><input type="number" value={cfg.context.reserveOutputTokens} onChange={(e) => set((c) => { c.context.reserveOutputTokens = Number(e.target.value); })} /></Field><Field label="Memories retrieved"><input type="number" value={cfg.context.memoryLimit} onChange={(e) => set((c) => { c.context.memoryLimit = Number(e.target.value); })} /></Field></div>
              <div className="row3"><label className="hstack"><input type="checkbox" style={{ width: 'auto' }} checked={cfg.context.compaction.enabled} onChange={(e) => set((c) => { c.context.compaction.enabled = e.target.checked; })} /> Compact old steps</label><Field label="Compact above (fraction of budget)"><input type="number" step="0.05" value={cfg.context.compaction.thresholdRatio} onChange={(e) => set((c) => { c.context.compaction.thresholdRatio = Number(e.target.value); })} /></Field><Field label="Keep recent steps intact"><input type="number" value={cfg.context.compaction.keepRecentSteps} onChange={(e) => set((c) => { c.context.compaction.keepRecentSteps = Number(e.target.value); })} /></Field></div>
              <small>TOOL ROUTER</small>
              <div className="row2"><Field label="Allow only these tools (comma-separated; blank = all permitted)"><input value={(cfg.tools.allow ?? []).join(', ')} onChange={(e) => set((c) => { const v = e.target.value.split(',').map((x) => x.trim()).filter(Boolean); c.tools.allow = v.length ? v : null; })} /></Field><Field label="Always deny"><input value={cfg.tools.deny.join(', ')} onChange={(e) => set((c) => { c.tools.deny = e.target.value.split(',').map((x) => x.trim()).filter(Boolean); })} /></Field></div>
              <div className="row2"><Field label="Network allow-list for fetch_url (domains; blank = any public site)"><input value={(cfg.tools.network.allowedDomains ?? []).join(', ')} onChange={(e) => set((c) => { const v = e.target.value.split(',').map((x) => x.trim()).filter(Boolean); c.tools.network.allowedDomains = v.length ? v : null; })} /></Field><label className="hstack" style={{ alignSelf: 'end' }}><input type="checkbox" style={{ width: 'auto' }} checked={cfg.tools.lazy} onChange={(e) => set((c) => { c.tools.lazy = e.target.checked; })} /> Lazy tool discovery (schemas loaded on demand)</label></div>
              <small>VERIFICATION — checks on the actual deliverable</small>
              {cfg.verification.rules.map((r, i) => <div key={i} className="hstack" style={{ flexWrap: 'nowrap' }}>
                <select value={r.type} onChange={(e) => set((c) => { c.verification.rules[i].type = e.target.value as FinalRule['type']; })}>{FINAL_RULE_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
                <input style={{ width: 80 }} type="number" placeholder="value" value={r.value ?? ''} onChange={(e) => set((c) => { c.verification.rules[i].value = num(e.target.value) ?? undefined; })} />
                <select style={{ width: 120 }} value={r.severity} onChange={(e) => set((c) => { c.verification.rules[i].severity = e.target.value as 'reject' | 'warn'; })}><option>reject</option><option>warn</option></select>
                <select style={{ width: 150 }} value={r.when} onChange={(e) => set((c) => { c.verification.rules[i].when = e.target.value as 'always' | 'web_tools_used'; })}><option value="always">always</option><option value="web_tools_used">if web tools used</option></select>
                <Btn small kind="danger" onClick={() => set((c) => { c.verification.rules.splice(i, 1); })}>✕</Btn></div>)}
              <div><Btn small onClick={() => set((c) => { c.verification.rules.push({ type: 'no_placeholder', severity: 'reject', when: 'always' }); })}>＋ Add rule</Btn> <small>“reject” sends the answer back to the agent for repair; “warn” is recorded in the trace.</small></div>
              <small>MODEL ROUTING</small>
              <div className="row3">{(['work', 'review', 'deliver'] as const).map((k) => <Field key={k} label={`${k} tasks`}><select value={cfg.routing.byTaskKind[k] ?? ''} onChange={(e) => set((c) => { if (e.target.value) c.routing.byTaskKind[k] = e.target.value; else delete c.routing.byTaskKind[k]; })}><option value="">Agent's model</option>{modelOpts.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select></Field>)}</div>
              <div className="row3"><Field label="Escalate to stronger model after N repairs"><input type="number" min={1} placeholder="off" value={cfg.routing.escalate?.afterRepairs ?? ''} onChange={(e) => set((c) => { const n = num(e.target.value); c.routing.escalate = n ? { afterRepairs: n, modelConfigId: c.routing.escalate?.modelConfigId ?? modelOpts[0]?.id ?? '' } : null; })} /></Field>{cfg.routing.escalate && <Field label="…using"><select value={cfg.routing.escalate.modelConfigId} onChange={(e) => set((c) => { c.routing.escalate!.modelConfigId = e.target.value; })}>{modelOpts.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select></Field>}</div>
              <small>SAFETY</small>
              <div className="hstack"><label className="hstack"><input type="checkbox" style={{ width: 'auto' }} checked={cfg.safety.wrapUntrusted} onChange={(e) => set((c) => { c.safety.wrapUntrusted = e.target.checked; })} /> Wrap web/file content as untrusted data</label><label className="hstack"><input type="checkbox" style={{ width: 'auto' }} checked={cfg.safety.scanInjection} onChange={(e) => set((c) => { c.safety.scanInjection = e.target.checked; })} /> Scan for injection attempts</label></div>
              <Field label="Profile guidance added to the agent's system prompt"><textarea rows={4} value={cfg.instructionsAddendum} onChange={(e) => set((c) => { c.instructionsAddendum = e.target.value; })} /></Field>
            </div>)}
          {err && <div className="banner bad" style={{ marginTop: 10 }}>{err}</div>}
          <div className="hstack" style={{ marginTop: 12, flexWrap: 'nowrap' }}><input placeholder="What did you change and why? (saved with the version)" value={note} onChange={(e) => setNote(e.target.value)} /><Btn kind="primary" disabled={!dirty && json === null} onClick={save}>Save as new version</Btn><Btn disabled={!dirty} onClick={() => { setCfg(structuredClone(profile.activeVersion.content as HarnessConfig)); setJson(null); }}>Discard</Btn></div>
          <div className="muted" style={{ marginTop: 8, fontSize: 12 }}>Saving creates a new immutable version and activates it for <b>new</b> tasks; running tasks keep the version they started with. Tools, network and safety changes are owner-only — the improvement loop can never change them.</div>
        </Card>
        <Card title="Agents using this harness">
          <table className="t"><tbody>{order.map((id) => { const a = agents[id]; if (!a) return null; return <tr key={id}><td><b style={{ color: a.appearance.accent }}>{a.name}</b> <span className="muted">{a.role}</span></td><td><select style={{ width: 220 }} value={a.config.profileId ?? 'default'} onChange={async (e) => { await api.updateAgent(a.id, { config: { profileId: e.target.value } }); await useStore.getState().refreshAgents(); profiles.reload(); }}>{profiles.data!.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></td></tr>; })}</tbody></table>
        </Card>
        <Card title="Version history">
          <table className="t"><thead><tr><th>Version</th><th>When</th><th>By</th><th>Note</th><th /></tr></thead><tbody>{(versions.data ?? []).map((v, i, all) => <VersionRow key={v.id} v={v} prev={all[i + 1]} active={profile.activeVersion.id} onActivate={async () => { if (confirm(`Make v${v.version} the active version of "${profile.name}"?`)) { await api.activateVersion(v.id); toast({ kind: 'success', title: `v${v.version} is now active` }); profiles.reload(); } }} />)}</tbody></table>
        </Card>
      </div>
    </div>
  );
}
function VersionRow({ v, prev, active, onActivate }: { v: ConfigVersionDto; prev?: ConfigVersionDto; active: string; onActivate: () => void }) {
  const [diff, setDiff] = useState<{ path: string; from: unknown; to: unknown }[] | null>(null);
  return <><tr><td><b>v{v.version}</b> {v.id === active && <Tag color="#34d399">active</Tag>}</td><td>{ago(v.createdAt)}</td><td>{v.createdBy}</td><td className="muted">{v.note}</td><td><span className="hstack">{prev && <Btn small onClick={async () => setDiff(diff ? null : await api.diff(prev.id, v.id))}>Changes</Btn>}{v.id !== active && <Btn small onClick={onActivate}>Activate (rollback)</Btn>}</span></td></tr>
    {diff && <tr><td colSpan={5}>{diff.length === 0 ? <span className="muted">No differences</span> : <pre className="block">{diff.map((d) => `${d.path}\n  − ${JSON.stringify(d.from)}\n  + ${JSON.stringify(d.to)}`).join('\n')}</pre>}</td></tr>}</>;
}

/* ───────────── skills ───────────── */
function Skills() {
  const skills = useAsync(() => api.skills(), []); const agents = useStore((s) => s.agents); const toast = useStore((s) => s.toast); const [sel, setSel] = useState<string | null>(null);
  const skill = skills.data?.find((s) => s.id === sel) ?? skills.data?.[0];
  const [c, setC] = useState<SkillContent | null>(null); const [note, setNote] = useState('');
  useEffect(() => { if (skill) setC(structuredClone(skill.activeVersion.content as SkillContent)); }, [skill?.activeVersion.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const create = async () => { const name = prompt('Skill name'); if (!name) return; try { const s = await api.createSkill({ name, description: '', content: { instructions: 'Describe how the agent should perform this skill, step by step.' } }); setSel(s.id); skills.reload(); } catch (e) { toast({ kind: 'error', title: 'Could not create', body: (e as Error).message }); } };
  if (!skills.data) return <Empty art="lab" compact>Loading…</Empty>;
  return (
    <div className="split" style={{ gridTemplateColumns: '260px 1fr' }}>
      <div className="stack" style={{ gap: 8 }}>{skills.data.map((s: SkillDto) => <div key={s.id} className={`list-item${s.id === skill?.id ? ' sel' : ''}`} onClick={() => setSel(s.id)}><b style={{ fontSize: 13 }}>{s.name}</b><small>{s.description}</small><small>v{s.activeVersion.version} · {s.agents.length ? s.agents.map((a) => agents[a]?.name).join(', ') : 'not attached'}</small></div>)}<Btn onClick={create}>＋ New skill</Btn></div>
      {skill && c && <div className="stack">
        <Card title={`${skill.name} — v${skill.activeVersion.version}`}>
          <div className="stack">
            <Field label="Instructions (loaded into the system prompt of attached agents)"><textarea rows={7} value={c.instructions} onChange={(e) => setC({ ...c, instructions: e.target.value })} /></Field>
            <div className="row2"><Field label="Input contract"><input value={c.inputContract} onChange={(e) => setC({ ...c, inputContract: e.target.value })} /></Field><Field label="Output contract"><input value={c.outputContract} onChange={(e) => setC({ ...c, outputContract: e.target.value })} /></Field></div>
            <Field label="Required tools (comma-separated)"><input value={c.requiredTools.join(', ')} onChange={(e) => setC({ ...c, requiredTools: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} /></Field>
            <div className="hstack" style={{ flexWrap: 'nowrap' }}><input placeholder="Change note" value={note} onChange={(e) => setNote(e.target.value)} /><Btn kind="primary" onClick={async () => { try { await api.saveSkill(skill.id, c, note || 'Edited'); toast({ kind: 'success', title: 'Skill version saved' }); skills.reload(); } catch (e) { toast({ kind: 'error', title: 'Invalid skill', body: (e as Error).message }); } }}>Save as new version</Btn>{!skill.builtin && <Btn kind="danger" onClick={async () => { if (confirm('Delete skill?')) { await api.deleteSkill(skill.id); setSel(null); skills.reload(); } }}>Delete</Btn>}</div>
          </div>
        </Card>
        <Card title="Attached to"><div className="hstack">{Object.values(agents).map((a) => <label key={a.id} className="hstack"><input type="checkbox" style={{ width: 'auto' }} checked={skill.agents.includes(a.id)} onChange={async (e) => { const next = e.target.checked ? [...skill.agents, a.id] : skill.agents.filter((x) => x !== a.id); await api.setSkillAgents(skill.id, next); skills.reload(); }} />{a.name}</label>)}</div><div className="muted" style={{ marginTop: 6, fontSize: 12 }}>Applies to the agent's next task; each session records the exact skill versions it used.</div></Card>
      </div>}
    </div>
  );
}

/* ───────────── tools & policy ───────────── */
function Policy() {
  const [mode, setMode] = useState<'live' | 'eval'>('live'); const order = useStore((s) => s.order); const agents = useStore((s) => s.agents);
  const { data } = useAsync(async () => { if (mode === 'live') return api.policyMatrix(); return Promise.all(order.filter((id) => agents[id]?.enabled).map(async (id) => ({ agentId: id, profileId: agents[id].config.profileId ?? 'default', decisions: await api.simulate(id, mode) }))); }, [mode, order.length]);
  const tools = useAsync(() => api.tools(), []);
  if (!data) return <Empty art="lab" compact>Loading…</Empty>;
  const names = data[0]?.decisions.map((d) => d.tool) ?? []; const by = (agentId: string, tool: string): PolicyDecisionDto | undefined => data.find((m) => m.agentId === agentId)?.decisions.find((d) => d.tool === tool);
  return (
    <div className="stack">
      <Card title="Policy simulation — what each agent would be allowed to do" right={<select style={{ width: 200 }} value={mode} onChange={(e) => setMode(e.target.value as never)}><option value="live">Live run</option><option value="eval">Evaluation / replay mode</option></select>}>
        <div className="muted" style={{ marginBottom: 8, fontSize: 12.5 }}>Computed by the same policy engine that enforces every tool call — permission level, profile allow/deny, per-task grant, run mode and the kill switch. Hover a cell for the reason.</div>
        <div style={{ overflow: 'auto' }}><table className="t"><thead><tr><th>Tool</th><th>Side effect</th>{data.map((m) => <th key={m.agentId}>{agents[m.agentId]?.name}<br /><small>{m.profileId}</small></th>)}</tr></thead>
          <tbody>{names.map((n) => { const t = tools.data?.find((x) => x.name === n); return <tr key={n}><td className="mono">{n}</td><td><Tag color={t?.sideEffect === 'external_effect' ? '#f87171' : t?.sideEffect === 'write_local' ? '#fbbf24' : '#94a3b8'}>{t?.sideEffect ?? ''}</Tag></td>{data.map((m) => { const d = by(m.agentId, n); return <td key={m.agentId} title={d?.reasons.join('; ') || d?.level}><Tag color={DEC[d?.decision ?? 'deny']}>{d?.decision}</Tag></td>; })}</tr>; })}</tbody></table></div>
      </Card>
      <Card title="Tool registry — declared behaviour">{!tools.data ? <Empty art="lab" compact>Loading…</Empty> : <table className="t"><thead><tr><th>Tool</th><th>Side effect</th><th>Idempotent</th><th>Output</th><th>Credential capability</th></tr></thead><tbody>{tools.data.map((t) => <tr key={t.name}><td className="mono">{t.name}</td><td>{t.sideEffect}</td><td>{t.idempotent ? 'yes' : <b style={{ color: 'var(--warn)' }}>no — never re-run on restart</b>}</td><td>{t.untrustedOutput ? <Tag color="#fbbf24">untrusted</Tag> : <Tag>trusted</Tag>}</td><td>{t.capabilities?.length ? t.capabilities.join(', ') : '—'}</td></tr>)}</tbody></table>}</Card>
    </div>
  );
}

/* ───────────── security ───────────── */
function Security() {
  const killed = useStore((s) => s.killed); const toast = useStore((s) => s.toast); const [sev, setSev] = useState('');
  const events = useAsync(() => api.securityEvents(sev || undefined), [sev, killed]); const cred = useAsync(() => api.credentialUse(), [killed]); const status = useAsync(() => api.securityStatus(), [killed]);
  return (
    <div className="stack">
      <Card title="Global kill switch" right={<Tag color={killed ? '#f87171' : '#34d399'}>{killed ? 'ENGAGED' : 'armed'}</Tag>}>
        <div className="muted" style={{ marginBottom: 10 }}>Immediately cancels every workflow, revokes all task grants, and blocks new work, model calls, tool calls and credential use until you release it. History is kept. The state survives restarts.</div>
        {killed ? <div className="hstack"><Btn kind="primary" onClick={async () => { await api.release(); toast({ kind: 'success', title: 'Released' }); }}>Release kill switch</Btn><span className="muted">{status.data?.reason}{status.data?.at ? ` · ${ago(status.data.at)}` : ''}</span></div> : <Btn kind="danger" onClick={async () => { if (confirm('Stop ALL work and block everything until released?')) { const r = await api.kill('Engaged from Harness Lab'); toast({ kind: 'error', title: 'Kill switch engaged', body: `${r.workflows} workflow(s) cancelled, ${r.grantsRevoked} grant(s) revoked` }); } }}>⏻ Engage kill switch</Btn>}
      </Card>
      <Card title="Security event timeline" right={<select style={{ width: 150 }} value={sev} onChange={(e) => setSev(e.target.value)}><option value="">All severities</option><option value="high">High</option><option value="warn">Warning</option><option value="info">Info</option></select>}>
        {!events.data?.length ? <Empty art="lab" compact>No security events.</Empty> : <table className="t"><thead><tr><th>When</th><th>Event</th><th>Agent</th><th>Detail</th></tr></thead><tbody>{events.data.slice(0, 60).map((e) => <tr key={e.id}><td>{ago(e.ts)}</td><td><Tag color={e.severity === 'high' ? '#f87171' : e.severity === 'warn' ? '#fbbf24' : '#94a3b8'}>{e.kind.replace(/_/g, ' ')}</Tag></td><td>{e.agentId ?? '—'}</td><td className="muted mono" style={{ fontSize: 11.5 }}>{JSON.stringify(e.detail).slice(0, 220)}</td></tr>)}</tbody></table>}
      </Card>
      <Card title="Credential use (secrets never leave the proxy — only these operations are recorded)">
        {!cred.data?.length ? <Empty art="lab" compact>No credential-backed operations yet.</Empty> : <table className="t"><thead><tr><th>When</th><th>Capability</th><th>Tool</th><th>Agent</th><th>Outcome</th></tr></thead><tbody>{cred.data.slice(0, 30).map((c) => <tr key={c.id}><td>{ago(c.ts)}</td><td className="mono">{c.capability}</td><td>{c.tool}</td><td>{c.agent_id}</td><td><Tag color={c.outcome === 'granted' ? '#34d399' : '#f87171'}>{c.outcome}</Tag>{c.detail && <small> {c.detail}</small>}</td></tr>)}</tbody></table>}
      </Card>
    </div>
  );
}
