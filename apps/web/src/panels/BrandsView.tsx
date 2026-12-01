import { useEffect, useState } from 'react';
import type { BrandDto } from '@foundry/shared';
import { api } from '../api';
import { useStore } from '../store';
import { Btn, Card, Empty, Field, Modal, PageHeader, Tag, ago } from '../ui';

type Draft = { name: string; domain: string; industry: string; category: string; geography: string; languages: string; description: string; positioning: string; audience: string; tone: string; values: string; restrictions: string; products: string; competitors: string };
const EMPTY: Draft = { name: '', domain: '', industry: '', category: '', geography: '', languages: '', description: '', positioning: '', audience: '', tone: '', values: '', restrictions: '', products: '', competitors: '' };
const toDraft = (b: BrandDto): Draft => ({ name: b.name, domain: b.domain ?? '', industry: b.industry ?? '', category: b.category ?? '', geography: b.geography ?? '', languages: b.languages.join(', '), description: b.description ?? '', positioning: b.positioning ?? '', audience: b.audience ?? '', tone: b.tone ?? '', values: b.values ?? '', restrictions: b.restrictions ?? '', products: b.products.join(', '), competitors: b.competitors.join(', ') });
const list = (s: string) => s.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
const toBody = (d: Draft) => ({ name: d.name.trim(), domain: d.domain.trim() || null, industry: d.industry || null, category: d.category || null, geography: d.geography || null, languages: list(d.languages), description: d.description || null, positioning: d.positioning || null, audience: d.audience || null, tone: d.tone || null, values: d.values || null, restrictions: d.restrictions || null, products: list(d.products), competitors: list(d.competitors) });

/** Brand workspaces: every brand keeps its own workflows and memories; agents never see another brand's research. */
export function BrandsView() {
  const brands = useStore((s) => s.brands); const activeId = useStore((s) => s.activeBrandId); const toast = useStore((s) => s.toast);
  const [edit, setEdit] = useState<{ id: string | null; d: Draft } | null>(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { void useStore.getState().refreshBrands(); }, []);
  const save = async () => {
    if (!edit) return; setBusy(true); setErr(null);
    try { if (edit.id) await api.updateBrand(edit.id, toBody(edit.d)); else await api.createBrand(toBody(edit.d)); await useStore.getState().refreshBrands(); toast({ kind: 'success', title: edit.id ? 'Brand updated' : 'Brand workspace created', body: edit.d.name }); setEdit(null); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const act = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); await useStore.getState().refreshBrands(); toast({ kind: 'success', title: ok }); } catch (e) { toast({ kind: 'error', title: 'Action failed', body: (e as Error).message }); } };
  const F = (k: keyof Draft, label: string, area = false, hint?: string) => <Field label={label} hint={hint}>{area ? <textarea rows={3} value={edit!.d[k]} onChange={(e) => setEdit({ ...edit!, d: { ...edit!.d, [k]: e.target.value } })} /> : <input value={edit!.d[k]} onChange={(e) => setEdit({ ...edit!, d: { ...edit!.d, [k]: e.target.value } })} />}</Field>;
  return (
    <div className="view"><div className="view-inner">
      <PageHeader title="Brands" sub="Each brand is its own workspace: research, memories and missions stay inside it. Agents working for one brand never retrieve another brand's knowledge." right={<Btn kind="primary" onClick={() => setEdit({ id: null, d: EMPTY })}>＋ New brand</Btn>} />
      {brands.length === 0 ? <Card><Empty art="workflow" title="No brands yet" action={<Btn kind="primary" onClick={() => setEdit({ id: null, d: EMPTY })}>Create your first brand</Btn>}>Add a brand to keep its research, memories and campaigns separate. Missions you start are attached to the active brand.</Empty></Card> : (
        <div className="grid3">{brands.map((b) => (
          <Card key={b.id} title={b.name} right={<span className="hstack" style={{ gap: 6 }}>{b.id === activeId && <Tag color="#5be3a8">Active</Tag>}{b.status === 'archived' && <Tag color="#94a3b8">Archived</Tag>}</span>}>
            <div className="muted" style={{ fontSize: 12.5, minHeight: 36 }}>{[b.domain, b.industry, b.geography].filter(Boolean).join(' · ') || 'No details yet'}</div>
            {b.description && <p style={{ margin: '8px 0 0', fontSize: 13, lineHeight: 1.45 }}>{b.description.slice(0, 180)}{b.description.length > 180 ? '…' : ''}</p>}
            {b.competitors.length > 0 && <div className="hstack" style={{ marginTop: 8, gap: 4 }}>{b.competitors.slice(0, 5).map((c) => <Tag key={c} color="#ffb36b">{c}</Tag>)}</div>}
            <div className="hstack" style={{ marginTop: 12, justifyContent: 'space-between' }}><small className="mono">{b.stats.workflows} missions · {b.stats.memories} memories · updated {ago(b.updatedAt)}</small></div>
            <div className="hstack" style={{ marginTop: 10 }}>
              {b.status === 'active' && b.id !== activeId && <Btn small kind="primary" onClick={() => useStore.getState().setActiveBrand(b.id)}>Make active</Btn>}
              <Btn small onClick={() => setEdit({ id: b.id, d: toDraft(b) })}>Edit</Btn>
              {b.status === 'active' ? <Btn small kind="ghost" onClick={() => act(() => api.updateBrand(b.id, { status: 'archived' }), `${b.name} archived`)}>Archive</Btn> : <Btn small onClick={() => act(() => api.updateBrand(b.id, { status: 'active' }), `${b.name} restored`)}>Restore</Btn>}
              <Btn small kind="danger" onClick={() => { if (confirm(`Delete "${b.name}"?\n\nIts ${b.stats.memories} brand memories are deleted. Past missions are kept but detached from the brand. This cannot be undone.`)) void act(() => api.deleteBrand(b.id), `${b.name} deleted`); }}>Delete</Btn>
            </div>
          </Card>))}
        </div>)}
      {edit && (
        <Modal onClose={() => setEdit(null)} label={edit.id ? 'Edit brand' : 'New brand'}>
          <h2>{edit.id ? 'Edit brand' : 'New brand workspace'}</h2>
          <div className="row2">{F('name', 'Brand name')}{F('domain', 'Official website', false, 'e.g. cadbury.co.in')}</div>
          <div className="row3">{F('industry', 'Industry')}{F('category', 'Category')}{F('geography', 'Geography')}</div>
          <div className="row2">{F('languages', 'Research languages', false, 'Comma-separated, e.g. en, hi')}{F('competitors', 'Known competitors', false, 'Comma-separated; you confirm discovered ones later')}</div>
          {F('description', 'What the brand sells', true)}
          <div className="row2">{F('positioning', 'Positioning', true)}{F('audience', 'Target audience', true)}</div>
          <div className="row3">{F('tone', 'Tone of voice')}{F('values', 'Brand values')}{F('products', 'Product lines', false, 'Comma-separated')}</div>
          {F('restrictions', 'Restrictions (never do / never say)', true)}
          <small className="muted">Only facts you enter here are stored now; research runs will add sourced findings separately.</small>
          {err && <div className="banner bad">{err}</div>}
          <div className="hstack" style={{ justifyContent: 'flex-end' }}><Btn onClick={() => setEdit(null)}>Cancel</Btn><Btn kind="primary" onClick={save} disabled={busy || !edit.d.name.trim()}>{busy ? 'Saving…' : edit.id ? 'Save changes' : 'Create brand'}</Btn></div>
        </Modal>
      )}
    </div></div>
  );
}
