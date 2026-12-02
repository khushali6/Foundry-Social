import { useState } from 'react';
import type { BrandDto } from '@foundry/shared';
import { api } from '../api';
import { intel } from '../intel/api';
import { useStore } from '../store';
import { Btn, DataTable, Empty, Field, Menu, Modal, PageHeader, Status, Tag, ago, useAsync, ask } from '../ui';
import { I } from '../icons';

type Draft = { name: string; domain: string; industry: string; category: string; geography: string; languages: string; description: string; positioning: string; audience: string; tone: string; values: string; restrictions: string; products: string; competitors: string };
const EMPTY: Draft = { name: '', domain: '', industry: '', category: '', geography: '', languages: '', description: '', positioning: '', audience: '', tone: '', values: '', restrictions: '', products: '', competitors: '' };
const toDraft = (b: BrandDto): Draft => ({ name: b.name, domain: b.domain ?? '', industry: b.industry ?? '', category: b.category ?? '', geography: b.geography ?? '', languages: b.languages.join(', '), description: b.description ?? '', positioning: b.positioning ?? '', audience: b.audience ?? '', tone: b.tone ?? '', values: b.values ?? '', restrictions: b.restrictions ?? '', products: b.products.join(', '), competitors: b.competitors.join(', ') });
const list = (s: string) => s.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
const toBody = (d: Draft) => ({ name: d.name.trim(), domain: d.domain.trim() || null, industry: d.industry || null, category: d.category || null, geography: d.geography || null, languages: list(d.languages), description: d.description || null, positioning: d.positioning || null, audience: d.audience || null, tone: d.tone || null, values: d.values || null, restrictions: d.restrictions || null, products: list(d.products), competitors: list(d.competitors) });
const VC = { sufficient: '#5fc9b8', partial: '#e3b45f', insufficient: '#e57f78' };

/** Brand management: one row per brand; opening a brand switches the workspace to it. */
export function BrandsView() {
  const brands = useStore((s) => s.brands); const activeId = useStore((s) => s.activeBrandId); const toast = useStore((s) => s.toast); const setTab = useStore((s) => s.setTab); const rev = useStore((s) => s.intelRev);
  const ov = useAsync(() => intel.overview().catch(() => []), [rev, brands.length]); const [show, setShow] = useState<'active' | 'archived'>('active');
  const [edit, setEdit] = useState<{ id: string | null; d: Draft } | null>(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const rows = brands.filter((b) => (show === 'active' ? b.status === 'active' : b.status === 'archived')); const info = new Map((ov.data ?? []).map((o) => [o.brandId, o]));
  const refresh = () => useStore.getState().refreshBrands();
  const save = async () => { if (!edit) return; setBusy(true); setErr(null); try { if (edit.id) await api.updateBrand(edit.id, toBody(edit.d)); else { const b = await api.createBrand(toBody(edit.d)); await useStore.getState().setActiveBrand(b.id); } await refresh(); toast({ kind: 'success', title: edit.id ? 'Brand updated' : 'Brand created', body: edit.d.name }); setEdit(null); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  const act = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); await refresh(); toast({ kind: 'success', title: ok }); } catch (e) { toast({ kind: 'error', title: 'Action failed', body: (e as Error).message }); } };
  const open = async (b: BrandDto) => { await useStore.getState().setActiveBrand(b.id); setTab('intel'); };
  const F = (k: keyof Draft, label: string, o: { area?: boolean; hint?: string; span?: number; ph?: string } = {}) => <div style={{ gridColumn: `span ${o.span ?? 6}` }} className="fcell"><Field label={label} hint={o.hint}>{o.area ? <textarea rows={3} value={edit!.d[k]} placeholder={o.ph} onChange={(e) => setEdit({ ...edit!, d: { ...edit!.d, [k]: e.target.value } })} /> : <input value={edit!.d[k]} placeholder={o.ph} onChange={(e) => setEdit({ ...edit!, d: { ...edit!.d, [k]: e.target.value } })} />}</Field></div>;
  return (
    <div className="view"><div className="view-inner">
      <PageHeader title="Brands" sub="Each brand is its own workspace. Research, evidence, accounts and campaigns never mix between brands." right={<Btn kind="primary" icon="plus" onClick={() => setEdit({ id: null, d: EMPTY })}>Add brand</Btn>} />
      <div className="toolbar"><div className="segmented" role="tablist" aria-label="Brand status">{(['active', 'archived'] as const).map((s) => <button key={s} role="tab" aria-selected={show === s} className={show === s ? 'on' : ''} onClick={() => setShow(s)}>{s}{s === 'archived' && brands.some((b) => b.status === 'archived') ? ` (${brands.filter((b) => b.status === 'archived').length})` : ''}</button>)}</div></div>
      <DataTable label="Brands" rows={rows} rowKey={(b) => b.id} onRow={(b) => void open(b)} pageSize={15} empty={<Empty title={show === 'active' ? 'No brands yet' : 'No archived brands'} action={show === 'active' ? <Btn kind="primary" onClick={() => setEdit({ id: null, d: EMPTY })}>Add your first brand</Btn> : undefined}>{show === 'active' ? 'Create your first brand to begin building its intelligence profile.' : 'Archived brands are hidden from the switcher and can be restored here.'}</Empty>} cols={[
        { key: 'name', header: 'Brand', sort: (a, c) => a.name.localeCompare(c.name), render: (b) => <div className="hstack nowrap" style={{ gap: 12 }}><span className="logo-sm" aria-hidden>{b.name.slice(0, 1).toUpperCase()}</span><div><b style={{ fontWeight: 600 }}>{b.name}</b>{b.id === activeId && <Tag color="#74c7e6">Active</Tag>}<div className="dim mono" style={{ fontSize: 12 }}>{b.domain ?? 'no website'}</div></div></div> },
        { key: 'cat', header: 'Category', sort: (a, c) => (a.category ?? '').localeCompare(c.category ?? ''), render: (b) => b.category ?? b.industry ?? <span className="dim">—</span> }, { key: 'geo', header: 'Region', render: (b) => b.geography ?? <span className="dim">—</span> },
        { key: 'acc', header: 'Accounts', num: true, render: (b) => { const o = info.get(b.id); return o ? <span title={`${o.discovered} discovered, not authorized`}>{o.accounts}</span> : '—'; }, sort: (a, c) => (info.get(a.id)?.accounts ?? 0) - (info.get(c.id)?.accounts ?? 0) },
        { key: 'res', header: 'Research', render: (b) => { const r = info.get(b.id)?.run; return r ? <span className="hstack" style={{ gap: 8 }}><Status color={r.status === 'completed' ? '#5fc9b8' : r.status === 'failed' ? '#e57f78' : '#74c7e6'} live={r.status === 'running'}>{r.status.replace('_', ' ')}</Status>{r.verdict && r.verdict !== 'sufficient' && <Tag color={VC[r.verdict]}>{r.verdict}</Tag>}</span> : <span className="dim">Not researched</span>; } },
        { key: 'camp', header: 'Campaigns', num: true, render: (b) => info.get(b.id)?.campaigns ?? '—' }, { key: 'upd', header: 'Updated', sort: (a, c) => a.updatedAt.localeCompare(c.updatedAt), render: (b) => <span className="muted">{ago(b.updatedAt)}</span> },
        { key: 'm', header: '', width: 48, render: (b) => <div onClick={(e) => e.stopPropagation()}><Menu trigger={({ toggle }) => <button className="iconbtn" onClick={toggle} aria-label={`Actions for ${b.name}`} aria-haspopup="menu"><I n="gear" size={16} /></button>}>{(close) => <>
          <button onClick={() => { void open(b); close(); }}>Open workspace</button>
          {b.status === 'active' && b.id !== activeId && <button onClick={() => { void useStore.getState().setActiveBrand(b.id); close(); }}>Make active</button>}
          <button onClick={() => { setEdit({ id: b.id, d: toDraft(b) }); close(); }}>Edit profile</button>
          <button onClick={() => { void act(() => api.updateBrand(b.id, { status: b.status === 'active' ? 'archived' : 'active' }), b.status === 'active' ? 'Brand archived' : 'Brand restored'); close(); }}>{b.status === 'active' ? 'Archive' : 'Restore'}</button><hr />
          <button className="danger" onClick={async () => { if (await ask(`Delete “${b.name}” and all of its research, memories and media? Missions are kept but detached. This cannot be undone.`)) void act(() => api.deleteBrand(b.id), 'Brand deleted'); close(); }}>Delete…</button></>}</Menu></div> }]} />
      {edit && <Modal wide onClose={() => setEdit(null)} label={edit.id ? 'Edit brand' : 'Add brand'}>
        <h2>{edit.id ? 'Edit brand' : 'Add brand'}</h2>
        <div className="fgrid">{F('name', 'Name *', { span: 6 })}{F('domain', 'Official website', { span: 6, ph: 'brand.com', hint: 'Used by research to read the brand’s own site.' })}{F('category', 'Category', { span: 4, ph: 'e.g. chocolate confectionery' })}{F('industry', 'Industry', { span: 4 })}{F('geography', 'Region', { span: 4, ph: 'e.g. United Kingdom' })}
          {F('description', 'Description', { area: true, span: 12 })}{F('positioning', 'Positioning', { area: true, span: 6 })}{F('audience', 'Target audience', { area: true, span: 6 })}{F('tone', 'Tone of voice', { area: true, span: 6 })}{F('values', 'Values', { area: true, span: 6, hint: 'Comma-separated.' })}
          {F('products', 'Products', { span: 6, hint: 'Comma-separated.' })}{F('competitors', 'Known competitors', { span: 6, hint: 'Comma-separated.' })}{F('languages', 'Languages', { span: 4, ph: 'en, hi' })}{F('restrictions', 'Restrictions', { span: 8, hint: 'Topics, claims or words content must never include.' })}</div>
        {err && <div className="banner bad" role="alert">{err}</div>}
        <div className="modal-f"><Btn onClick={() => setEdit(null)}>Cancel</Btn><Btn kind="primary" onClick={() => void save()} disabled={busy || !edit.d.name.trim()}>{busy ? 'Saving…' : edit.id ? 'Save changes' : 'Create brand'}</Btn></div>
      </Modal>}
    </div></div>
  );
}
