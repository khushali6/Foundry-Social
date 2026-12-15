import { useEffect, useMemo, useRef, useState } from 'react';
import { ugcBrief, ugcStyle, type CreativeProjectDto, type CreativeRequest, type MediaAssetDto, type PreflightDto } from '@foundry/shared';
import { useStore } from '../store';
import { Btn, Field } from '../ui';
import { studio, type Preset } from './api';
import { PreflightPanel } from './Preflight';
import { UGC_DEFAULT, UgcFields, ugcMissing, type UgcState } from './UgcFields';

const PLATFORMS: { id: CreativeRequest['platform']; label: string }[] = [
  { id: 'instagram', label: 'Instagram' }, { id: 'linkedin', label: 'LinkedIn' }, { id: 'tiktok', label: 'TikTok' }, { id: 'youtube', label: 'YouTube Shorts' },
];
const DELIVERABLES: { id: CreativeRequest['deliverables'][number]; label: string; hint: string }[] = [
  { id: 'image', label: 'Single image', hint: 'One still at the placement size' },
  { id: 'carousel', label: 'Carousel', hint: 'Three slides' },
  { id: 'video', label: 'Short video', hint: 'Needs a duration' },
  { id: 'voiceover', label: 'Voiceover', hint: 'Narration of the script' },
];
const EXAMPLES = [
  'A 20-second Reel that shows how our serum fits a 2-minute morning routine, aimed at busy people who skip skincare.',
  'A LinkedIn carousel explaining what we learned from 100 customer conversations, in a candid founder voice.',
];

type Mode = 'post' | 'ugc';
/**
 * The creative brief: platform → placement → deliverables (+ duration) → goal. Shared by the New-project dialog and the Projects page.
 * "Product video" swaps the free-text brief for product photos, a video style and who is on screen; the rest of the form is shared.
 */
export function BriefForm({ brandId, onCreated, onCancel, compact, initialMode = 'post' }: { brandId: string; onCreated: (p: CreativeProjectDto) => void; onCancel?: () => void; compact?: boolean; initialMode?: Mode }) {
  const toast = useStore((s) => s.toast); const setTab = useStore((s) => s.setTab);
  const [presets, setPresets] = useState<Record<string, Preset> | null>(null);
  const [brief, setBrief] = useState(useStore.getState().composeDraft ?? '');
  const [platform, setPlatform] = useState<CreativeRequest['platform']>('instagram');
  const [preset, setPreset] = useState('instagram_portrait');
  const [deliverables, setDeliverables] = useState<CreativeRequest['deliverables']>(['image']);
  const [duration, setDuration] = useState('20'); const [goal, setGoal] = useState(''); const [audience, setAudience] = useState(''); const [products, setProducts] = useState('');
  const [ideas, setIdeas] = useState('20'); const [budget, setBudget] = useState(''); const [useOwn, setUseOwn] = useState(true);
  const [refs, setRefs] = useState<string[]>([]); const [music, setMusic] = useState(''); const [extra, setExtra] = useState<string[]>([]);
  const [media, setMedia] = useState<MediaAssetDto[]>([]);
  const [mode, setMode] = useState<Mode>(initialMode); const [ugc, setUgc] = useState<UgcState>(UGC_DEFAULT); const isUgc = mode === 'ugc';
  const reloadMedia = () => studio.media(brandId).then(setMedia, () => undefined);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<{ kind?: string; msg: string } | null>(null);
  const key = useRef(`brief-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`); // one key per form → a double click cannot create two projects

  useEffect(() => { studio.presets().then(setPresets, () => setPresets({})); studio.media(brandId).then(setMedia, () => setMedia([])); }, [brandId]);
  const images = media.filter((m) => m.mime.startsWith('image/')); const tracks = media.filter((m) => m.mime.startsWith('audio/') && m.rightsConfirmed);
  const owned = media.filter((m) => m.rightsConfirmed && (m.mime.startsWith('image/') || m.mime.startsWith('video/'))).length;
  // A product video is full-screen vertical (9:16: Reels, TikTok, Shorts); LinkedIn has no such placement here.
  const options = useMemo(() => Object.entries(presets ?? {}).filter(([, p]) => p.platform === platform && (!isUgc || p.height / p.width >= 1.7)), [presets, platform, isUgc]);
  const platforms = isUgc ? PLATFORMS.filter((p) => p.id !== 'linkedin') : PLATFORMS;
  useEffect(() => { if (isUgc && platform === 'linkedin') setPlatform('tiktok'); }, [isUgc, platform]);
  useEffect(() => { if (options.length && !options.some(([k]) => k === preset)) setPreset(options[0][0]); }, [options, preset]);
  const dlv: CreativeRequest['deliverables'] = isUgc ? (ugc.voiceover ? ['video', 'voiceover'] : ['video']) : deliverables;
  const timed = dlv.includes('video') || dlv.includes('voiceover');
  // Ticking Video also ticks Voice-over (a Reel's script is spoken); it can be unticked for a captions-only video.
  const toggle = (d: CreativeRequest['deliverables'][number]) => setDeliverables((xs) => (xs.includes(d) ? xs.filter((x) => x !== d) : d === 'video' && !xs.includes('voiceover') ? [...xs, d, 'voiceover'] : [...xs, d]));
  const dur = Number(duration);
  const n = Number(ideas); const bud = budget.trim() ? Number(budget) : null;
  const missingUgc = isUgc ? ugcMissing(ugc) : null;
  const valid = Number.isInteger(n) && n >= 3 && n <= 24 && (bud === null || (bud > 0 && bud <= 10_000)) && (isUgc ? !missingUgc : brief.trim().length >= 10) && dlv.length > 0 && (!timed || (Number.isInteger(dur) && dur >= 5 && dur <= 180));

  const ugcBody = () => ({ style: ugc.style, presenter: ugc.presenter, productAssetIds: ugc.photos, productName: ugc.productName.trim(), keyBenefit: ugc.keyBenefit.trim() || null, proof: ugcStyle(ugc.style)?.needsProof ? ugc.proof.trim() : null, acknowledgedAi: ugc.presenter === 'creator' ? ugc.acknowledgedAi : undefined });
  const body = (): CreativeRequest => ({
    brief: isUgc ? ugcBrief(ugcBody(), ugc.notes) : brief.trim(), platform, preset, deliverables: dlv, durationSec: timed ? dur : null, goal: goal.trim() || null, audience: audience.trim() || null,
    products: isUgc ? [ugc.productName.trim()].filter(Boolean) : products.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 10), idempotencyKey: key.current,
    conceptCount: n, budgetUsd: bud, useBrandAssets: useOwn, referenceAssetIds: isUgc ? refs.filter((x) => !ugc.photos.includes(x)).slice(0, Math.max(0, 4 - ugc.photos.length)) : refs, musicAssetId: dlv.includes('video') && music ? music : null, extraPresets: extra,
    ...(isUgc ? { ugc: ugcBody() } : {}),
  } as CreativeRequest);
  // Check keys and tools for this kind of content as soon as the choices change, and again right before starting.
  const [pf, setPf] = useState<PreflightDto | null>(null); const [pfTick, setPfTick] = useState(0);
  const check = async () => { const r = await studio.preflight(brandId, { ...body(), brief: brief.trim().length >= 10 ? brief.trim() : 'Preflight check for this project' }); setPf(r); return r; };
  useEffect(() => {
    if (!dlv.length || (timed && !(Number.isInteger(dur) && dur >= 5 && dur <= 180)) || (isUgc && missingUgc)) { if (isUgc) setPf(null); return; }
    const t = setTimeout(() => { void check().catch(() => setPf(null)); }, 250); return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brandId, preset, platform, dlv.join(','), timed ? dur : 0, bud, music, pfTick, mode, isUgc ? `${ugc.style}|${ugc.presenter}|${ugc.photos.join(',')}|${missingUgc ?? ''}|${media.filter((m) => m.rightsConfirmed).length}` : '']);

  const go = async () => {
    setBusy(true); setErr(null);
    try {
      const ready = await check();
      if (!ready.ok) return; // the panel below lists what is missing, with fields to add the keys
      const p = await studio.create(brandId, body());
      useStore.setState({ composeDraft: null }); toast({ kind: 'success', title: 'Project started', body: 'Noah is gathering evidence. You will be asked to approve before anything paid is generated.' }); onCreated(p);
    } catch (e) { setErr({ kind: (e as { kind?: string }).kind, msg: (e as Error).message }); } finally { setBusy(false); }
  };
  const sel = presets?.[preset];
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="brief-mode" role="tablist" aria-label="What are you making?">
        {([['post', 'Social post', 'Image, carousel or video from a written brief'], ['ugc', 'Product video', 'UGC-style video from photos of your product']] as const).map(([m, label, sub]) => (
          <button key={m} type="button" role="tab" aria-selected={mode === m} className={mode === m ? 'on' : ''} onClick={() => { setMode(m); if (m === 'ugc') setDuration(String(ugcStyle(ugc.style)!.defaultSec)); }}>
            <b>{label}</b><span>{sub}</span>
          </button>))}
      </div>
      {isUgc ? <UgcFields brandId={brandId} media={media} value={ugc} onMediaChanged={reloadMedia} onChange={(next) => { if (next.style !== ugc.style) setDuration(String(ugcStyle(next.style)!.defaultSec)); setUgc(next); }} />
      : <>
      <Field label="What do you want to make?" hint="A sentence or two. Mention the product, the moment, the feeling — the team does the research.">
        <textarea value={brief} onChange={(e) => setBrief(e.target.value)} rows={compact ? 4 : 5} placeholder="e.g. A short Reel that…" />
      </Field>
      <div className="hstack" style={{ flexWrap: 'wrap' }}>{EXAMPLES.map((x, i) => <Btn key={i} small kind="ghost" onClick={() => setBrief(x)}>Example {i + 1}</Btn>)}</div>
      </>}
      <div className="grid2">
        <Field label="Platform"><select value={platform} onChange={(e) => setPlatform(e.target.value as CreativeRequest['platform'])}>{platforms.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></Field>
        <Field label="Placement" hint={sel ? `${sel.width} × ${sel.height} px — media is cropped to exactly this size` : undefined}>
          <select value={preset} onChange={(e) => setPreset(e.target.value)} disabled={!options.length}>{options.map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}</select>
        </Field>
      </div>
      {!isUgc && <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
        <span>Deliverables</span>
        <div className="chips" role="group" aria-label="Deliverables">{DELIVERABLES.map((d) => (
          <label key={d.id} className={`chipcheck${deliverables.includes(d.id) ? ' on' : ''}`} title={d.hint}>
            <input type="checkbox" checked={deliverables.includes(d.id)} onChange={() => toggle(d.id)} />{d.label}
          </label>))}</div>
      </fieldset>}
      <div className="grid2">
        {timed && <Field label="Duration (seconds)" hint="Scripts are timed to this ±10% at a natural speaking pace."><input type="number" min={5} max={180} value={duration} onChange={(e) => setDuration(e.target.value)} /></Field>}
        <Field label="Goal (optional)"><input value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="e.g. Saves from first-time visitors" maxLength={300} /></Field>
      </div>
      {!compact && !isUgc && <div className="grid2">
        <Field label="Audience (optional)" hint="Leave blank to use the brand profile."><input value={audience} onChange={(e) => setAudience(e.target.value)} maxLength={600} /></Field>
        <Field label="Products to feature (optional)" hint="Comma separated"><input value={products} onChange={(e) => setProducts(e.target.value)} /></Field>
      </div>}
      <details className="advanced">
        <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Ideas, budget, your assets and extra sizes</summary>
        <div className="stack" style={{ gap: 12, marginTop: 10 }}>
          <div className="grid2">
            <Field label="Rough ideas to start from" hint="Cheap first pass; Ava judges them and only the top 3 get hooks and a script."><input type="number" min={3} max={24} value={ideas} onChange={(e) => setIdeas(e.target.value)} /></Field>
            <Field label="Project budget, USD (optional)" hint="Model calls + media, estimated. The project pauses and asks you before crossing it."><input type="number" min={0} step="0.5" value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="No cap" /></Field>
          </div>
          <label className="hstack" style={{ gap: 8 }}><input type="checkbox" checked={useOwn} onChange={(e) => setUseOwn(e.target.checked)} />Use my own photos and clips first ({owned} with confirmed rights) — free, and only generate what is missing</label>
          {images.length > 0 && <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}><span>Reference images for a consistent look (up to 4)</span>
            <div className="chips">{images.slice(0, 24).map((m) => <label key={m.id} className={`chipcheck${refs.includes(m.id) ? ' on' : ''}`}><input type="checkbox" checked={refs.includes(m.id)} disabled={!refs.includes(m.id) && refs.length >= 4} onChange={() => setRefs((xs) => xs.includes(m.id) ? xs.filter((x) => x !== m.id) : [...xs, m.id])} />{m.filename}</label>)}</div></fieldset>}
          {dlv.includes('video') && <Field label="Background music" hint={tracks.length ? 'Only tracks you confirmed the rights to are listed.' : 'Upload a track in Library and confirm you hold the rights to use it.'}>
            <select value={music} onChange={(e) => setMusic(e.target.value)} disabled={!tracks.length}><option value="">No music</option>{tracks.map((m) => <option key={m.id} value={m.id}>{m.filename}</option>)}</select></Field>}
          <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}><span>Also resize to (free, local)</span>
            <div className="chips">{Object.entries(presets ?? {}).filter(([k]) => k !== preset).map(([k, x]) => <label key={k} className={`chipcheck${extra.includes(k) ? ' on' : ''}`}><input type="checkbox" checked={extra.includes(k)} disabled={!extra.includes(k) && extra.length >= 4} onChange={() => setExtra((xs) => xs.includes(k) ? xs.filter((y) => y !== k) : [...xs, k])} />{x.label}</label>)}</div></fieldset>
        </div>
      </details>
      <p className="muted" style={{ fontSize: 13, margin: 0 }}>Text work (research, ideas, scripts, critique) uses your configured models. Images, video and audio are only generated after you approve the plan, and the plan shows the provider and estimated cost first.</p>
      {pf && <PreflightPanel pf={pf} onSaved={() => setPfTick((x) => x + 1)} onOpenSettings={() => { onCancel?.(); setTab('env'); }} />}
      {isUgc && missingUgc && <p className="muted" style={{ fontSize: 13, margin: 0 }} aria-live="polite">Still needed: {missingUgc}.</p>}
      {err && <div className="banner bad"><span className="grow">{err.msg}</span>{err.kind === 'no_model' && <Btn small onClick={() => { onCancel?.(); setTab('setup'); }}>Set up AI (free)</Btn>}</div>}
      <div className="modal-f" style={{ padding: 0 }}>{onCancel && <Btn onClick={onCancel}>Cancel</Btn>}<Btn kind="primary" onClick={() => void go()} disabled={busy || !valid || (pf != null && !pf.ok)} title={pf && !pf.ok ? 'Add the missing keys above first' : undefined}>{busy ? 'Checking…' : 'Start project'}</Btn></div>
    </div>
  );
}
