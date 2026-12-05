import { useEffect, useMemo, useRef, useState } from 'react';
import type { CreativeProjectDto, CreativeRequest } from '@foundry/shared';
import { useStore } from '../store';
import { Btn, Field } from '../ui';
import { studio, type Preset } from './api';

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

/** The creative brief: platform → placement → deliverables (+ duration) → goal. Shared by the New-project dialog and the Projects page. */
export function BriefForm({ brandId, onCreated, onCancel, compact }: { brandId: string; onCreated: (p: CreativeProjectDto) => void; onCancel?: () => void; compact?: boolean }) {
  const toast = useStore((s) => s.toast); const setTab = useStore((s) => s.setTab);
  const [presets, setPresets] = useState<Record<string, Preset> | null>(null);
  const [brief, setBrief] = useState(useStore.getState().composeDraft ?? '');
  const [platform, setPlatform] = useState<CreativeRequest['platform']>('instagram');
  const [preset, setPreset] = useState('instagram_portrait');
  const [deliverables, setDeliverables] = useState<CreativeRequest['deliverables']>(['image']);
  const [duration, setDuration] = useState('20'); const [goal, setGoal] = useState(''); const [audience, setAudience] = useState(''); const [products, setProducts] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<{ kind?: string; msg: string } | null>(null);
  const key = useRef(`brief-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`); // one key per form → a double click cannot create two projects

  useEffect(() => { studio.presets().then(setPresets, () => setPresets({})); }, []);
  const options = useMemo(() => Object.entries(presets ?? {}).filter(([, p]) => p.platform === platform), [presets, platform]);
  useEffect(() => { if (options.length && !options.some(([k]) => k === preset)) setPreset(options[0][0]); }, [options, preset]);
  const timed = deliverables.includes('video') || deliverables.includes('voiceover');
  const toggle = (d: CreativeRequest['deliverables'][number]) => setDeliverables((xs) => (xs.includes(d) ? xs.filter((x) => x !== d) : [...xs, d]));
  const dur = Number(duration);
  const valid = brief.trim().length >= 10 && deliverables.length > 0 && (!timed || (Number.isInteger(dur) && dur >= 5 && dur <= 180));

  const go = async () => {
    setBusy(true); setErr(null);
    try {
      const p = await studio.create(brandId, {
        brief: brief.trim(), platform, preset, deliverables, durationSec: timed ? dur : null, goal: goal.trim() || null, audience: audience.trim() || null,
        products: products.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 10), idempotencyKey: key.current,
      });
      useStore.setState({ composeDraft: null }); toast({ kind: 'success', title: 'Project started', body: 'Noah is gathering evidence. You will be asked to approve before anything paid is generated.' }); onCreated(p);
    } catch (e) { setErr({ kind: (e as { kind?: string }).kind, msg: (e as Error).message }); } finally { setBusy(false); }
  };
  const sel = presets?.[preset];
  return (
    <div className="stack" style={{ gap: 14 }}>
      <Field label="What do you want to make?" hint="A sentence or two. Mention the product, the moment, the feeling — the team does the research.">
        <textarea value={brief} onChange={(e) => setBrief(e.target.value)} rows={compact ? 4 : 5} placeholder="e.g. A short Reel that…" />
      </Field>
      <div className="hstack" style={{ flexWrap: 'wrap' }}>{EXAMPLES.map((x, i) => <Btn key={i} small kind="ghost" onClick={() => setBrief(x)}>Example {i + 1}</Btn>)}</div>
      <div className="grid2">
        <Field label="Platform"><select value={platform} onChange={(e) => setPlatform(e.target.value as CreativeRequest['platform'])}>{PLATFORMS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></Field>
        <Field label="Placement" hint={sel ? `${sel.width} × ${sel.height} px — media is cropped to exactly this size` : undefined}>
          <select value={preset} onChange={(e) => setPreset(e.target.value)} disabled={!options.length}>{options.map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}</select>
        </Field>
      </div>
      <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
        <span>Deliverables</span>
        <div className="chips" role="group" aria-label="Deliverables">{DELIVERABLES.map((d) => (
          <label key={d.id} className={`chipcheck${deliverables.includes(d.id) ? ' on' : ''}`} title={d.hint}>
            <input type="checkbox" checked={deliverables.includes(d.id)} onChange={() => toggle(d.id)} />{d.label}
          </label>))}</div>
      </fieldset>
      <div className="grid2">
        {timed && <Field label="Duration (seconds)" hint="Scripts are timed to this ±10% at a natural speaking pace."><input type="number" min={5} max={180} value={duration} onChange={(e) => setDuration(e.target.value)} /></Field>}
        <Field label="Goal (optional)"><input value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="e.g. Saves from first-time visitors" maxLength={300} /></Field>
      </div>
      {!compact && <div className="grid2">
        <Field label="Audience (optional)" hint="Leave blank to use the brand profile."><input value={audience} onChange={(e) => setAudience(e.target.value)} maxLength={600} /></Field>
        <Field label="Products to feature (optional)" hint="Comma separated"><input value={products} onChange={(e) => setProducts(e.target.value)} /></Field>
      </div>}
      <p className="muted" style={{ fontSize: 13, margin: 0 }}>Text work (research, ideas, scripts, critique) uses your configured models. Images, video and audio are only generated after you approve the plan, and the plan shows the provider and estimated cost first.</p>
      {err && <div className="banner bad"><span className="grow">{err.msg}</span>{err.kind === 'no_model' && <Btn small onClick={() => { onCancel?.(); setTab('providers'); }}>Set up models</Btn>}</div>}
      <div className="modal-f" style={{ padding: 0 }}>{onCancel && <Btn onClick={onCancel}>Cancel</Btn>}<Btn kind="primary" onClick={() => void go()} disabled={busy || !valid}>{busy ? 'Starting…' : 'Start project'}</Btn></div>
    </div>
  );
}
