import { useEffect, useRef, useState } from 'react';
import { ELEVENLABS_VOICES, OPENAI_VOICES, ugcBrief, ugcStyle, VIDEO_THEMES, videoTheme, type ThemeId, type CreativeProjectDto, type CreativeRequest, type MediaAssetDto, type PreflightDto } from '@ovelle/shared';
import { useStore } from '../store';
import { I } from '../icons';
import { intel } from '../intel/api';
import { Btn, Field, cx } from '../ui';
import { studio, type Preset } from './api';
import { PreflightPanel } from './Preflight';
import { UGC_DEFAULT, UgcFields, ugcMissing, type UgcState } from './UgcFields';

/** Vertical short-video placements only. Images, carousels and LinkedIn stay in the API; this screen makes videos. */
const PLACES: { id: string; platform: CreativeRequest['platform']; preset: string; label: string; sub: string }[] = [
  { id: 'tiktok', platform: 'tiktok', preset: 'tiktok_vertical', label: 'TikTok', sub: '9:16' },
  { id: 'reels', platform: 'instagram', preset: 'instagram_story', label: 'Instagram Reels', sub: '9:16' },
  { id: 'shorts', platform: 'youtube', preset: 'youtube_short', label: 'YouTube Shorts', sub: '9:16' },
];
const LENGTHS = [15, 30, 45, 60];
const MODES = [
  { id: 'research', label: 'Research it for me', sub: 'Give a product or topic. Noah finds what people say and what is working now, with sources.' },
  { id: 'idea', label: 'I have an idea', sub: 'Give your rough idea. Mira keeps its core and writes sharper versions.' },
  { id: 'ugc', label: 'Product video', sub: 'UGC-style video from photos of your product.' },
] as const;
type Mode = (typeof MODES)[number]['id'];
/** What actually happens after Start, per mode (the same steps the project page then shows live). */
const STEPS: Record<Mode, string[]> = {
  research: ['Fresh research with sources', 'Many rough ideas, the best 3 kept', '3 full scripts compared', 'You approve the plan and cost', 'Video made'],
  idea: ['Your idea, kept at its core', '5 sharper versions, the best 3 kept', '3 full scripts compared', 'You approve the plan and cost', 'Video made'],
  ugc: ['Your product and style', 'Ideas and hooks for it', '3 full scripts compared', 'You approve the plan and cost', 'Video made'],
};
const EXAMPLES: Record<'research' | 'idea', string[]> = {
  research: ['Our cold brew concentrate for people who make coffee at home', 'A habit-tracker app for students during exam season'],
  idea: ['Show someone opening the fridge at 7am, no coffee left, then our cold brew arrives at the door', 'Founder reads a 1-star review out loud, then shows the fix we shipped'],
};
const MAX_PHOTOS = 4;

/**
 * New video: pick how to start (research, your idea, or a product video), where it goes, how long, and the voice.
 * Everything else (budget, music, own clips, shot count) sits under Advanced. Nothing paid runs before the plan is approved.
 */
export function BriefForm({ brandId, onCreated, onCancel, compact, initialMode = 'research' }: { brandId: string; onCreated: (p: CreativeProjectDto) => void; onCancel?: () => void; compact?: boolean; initialMode?: Mode | 'post' }) {
  const toast = useStore((s) => s.toast); const setTab = useStore((s) => s.setTab);
  const [presets, setPresets] = useState<Record<string, Preset> | null>(null);
  const [brief, setBrief] = useState(useStore.getState().composeDraft ?? '');
  const [place, setPlace] = useState(PLACES[0].id);
  const [duration, setDuration] = useState(15); const [goal, setGoal] = useState(''); const [audience, setAudience] = useState('');
  const [voiceOn, setVoiceOn] = useState(true); const [voice, setVoice] = useState('');
  const [ideas, setIdeas] = useState('20'); const [budget, setBudget] = useState(''); const [creditCap, setCreditCap] = useState(''); const [useOwn, setUseOwn] = useState(true); const [fewer, setFewer] = useState(false); const [calm, setCalm] = useState(false); const [fit, setFit] = useState(true);
  const [photos, setPhotos] = useState<string[]>([]); const [owned, setOwned] = useState(false);
  const [music, setMusic] = useState(''); const [extra, setExtra] = useState<string[]>([]);
  const [media, setMedia] = useState<MediaAssetDto[]>([]);
  const [theme, setTheme] = useState<ThemeId | null>(null); const themeDef = videoTheme(theme); const silent = themeDef?.sound === 'silent';
  const [mode, setMode] = useState<Mode>(initialMode === 'post' ? 'research' : initialMode); const [ugc, setUgc] = useState<UgcState>(UGC_DEFAULT); const isUgc = mode === 'ugc';
  const reloadMedia = () => studio.media(brandId).then(setMedia, () => undefined);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<{ kind?: string; msg: string } | null>(null);
  const key = useRef(`brief-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`); // one key per form → a double click cannot create two projects

  useEffect(() => { studio.presets().then(setPresets, () => setPresets({})); studio.media(brandId).then(setMedia, () => setMedia([])); }, [brandId]);
  const tracks = media.filter((m) => m.mime.startsWith('audio/') && m.rightsConfirmed);
  const ownCount = media.filter((m) => m.rightsConfirmed && (m.mime.startsWith('image/') || m.mime.startsWith('video/'))).length;
  const pl = PLACES.find((p) => p.id === place)!;
  const preset = presets && !presets[pl.preset] ? Object.entries(presets).find(([, p]) => p.platform === pl.platform && p.height / p.width >= 1.7)?.[0] ?? pl.preset : pl.preset;
  const spoken = isUgc ? ugc.voiceover : voiceOn && !silent;
  const dlv: CreativeRequest['deliverables'] = spoken ? ['video', 'voiceover'] : ['video'];
  const n = Number(ideas); const bud = budget.trim() ? Number(budget) : null; const cc = creditCap.trim() ? Number(creditCap) : null;
  const missingUgc = isUgc ? ugcMissing(ugc) : null;
  const briefOk = brief.trim().length >= 10;
  const valid = Number.isInteger(n) && n >= 3 && n <= 24 && (bud === null || (bud > 0 && bud <= 10_000)) && (cc === null || (Number.isInteger(cc) && cc > 0 && cc <= 1_000_000)) && (isUgc ? !missingUgc : briefOk) && (!photos.length || owned || isUgc);

  // Preflight says which voice provider will speak; offer that provider's voices.
  const [pf, setPf] = useState<PreflightDto | null>(null); const [pfTick, setPfTick] = useState(0);
  const audioProvider = pf?.checks.find((c) => c.id === 'audio' && c.status === 'ok')?.provider ?? '';
  const voices = /elevenlabs/i.test(audioProvider) ? ELEVENLABS_VOICES : /openai/i.test(audioProvider) ? OPENAI_VOICES : [];
  useEffect(() => { if (voice && !voices.some((v) => v.id === voice)) setVoice(''); }, [voices, voice]);

  const ugcBody = () => ({ style: ugc.style, presenter: ugc.presenter, productAssetIds: ugc.photos, productName: ugc.productName.trim(), keyBenefit: ugc.keyBenefit.trim() || null, proof: ugcStyle(ugc.style)?.needsProof ? ugc.proof.trim() : null, acknowledgedAi: ugc.presenter === 'creator' ? ugc.acknowledgedAi : undefined });
  const body = (): CreativeRequest => ({
    brief: isUgc ? ugcBrief(ugcBody(), ugc.notes) : brief.trim(), platform: pl.platform, preset, deliverables: dlv, durationSec: duration, goal: goal.trim() || null, audience: audience.trim() || null,
    products: isUgc ? [ugc.productName.trim()].filter(Boolean) : [], idempotencyKey: key.current,
    conceptCount: n, budgetUsd: bud, creditCap: cc, useBrandAssets: useOwn, referenceAssetIds: isUgc ? [] : photos, musicAssetId: music || null, extraPresets: extra,
    shots: fewer ? 'fewer' : 'per_beat', editStyle: calm ? 'calm' : 'punchy', fitToCredits: fit, ...(spoken && voice ? { voice } : {}), ...(isUgc ? { ugc: ugcBody() } : { mode, ...(theme ? { theme } : {}) }),
  } as CreativeRequest);
  // Check keys and tools as soon as the choices change, and again right before starting.
  const check = async () => { const r = await studio.preflight(brandId, { ...body(), brief: briefOk || isUgc ? body().brief : 'Preflight check for this project' }); setPf(r); return r; };
  useEffect(() => {
    if (isUgc && missingUgc) { setPf(null); return; }
    const t = setTimeout(() => { void check().catch(() => setPf(null)); }, 250); return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brandId, preset, dlv.join(','), duration, bud, music, fewer, fit, pfTick, mode, theme, photos.join(','), isUgc ? `${ugc.style}|${ugc.presenter}|${ugc.photos.join(',')}|${missingUgc ?? ''}|${media.filter((m) => m.rightsConfirmed).length}` : '']);

  const go = async () => {
    setBusy(true); setErr(null);
    try {
      if (photos.length && owned) for (const id of photos) { const m = media.find((x) => x.id === id); if (m && !m.rightsConfirmed) await studio.setRights(brandId, id, { rightsConfirmed: true }); }
      const ready = await check();
      if (!ready.ok) return; // the panel below lists what is missing, with fields to add the keys
      const p = await studio.create(brandId, body());
      useStore.setState({ composeDraft: null });
      toast({ kind: 'success', title: 'Video started', body: mode === 'research' ? 'Noah is researching. You approve the plan and cost before anything paid is made.' : 'The team is working on it. You approve the plan and cost before anything paid is made.' });
      onCreated(p);
    } catch (e) { setErr({ kind: (e as { kind?: string }).kind, msg: (e as Error).message }); } finally { setBusy(false); }
  };
  const lengths = [...new Set([...LENGTHS, duration])].sort((a, b) => a - b);
  const est = pf?.estUsd ?? 0; const estCr = pf?.estCredits ?? null; const usesCredits = !!pf?.checks.some((c) => c.id === 'credits');
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="brief-mode brief-mode-3" role="tablist" aria-label="How do you want to start?">
        {MODES.map((m) => (
          <button key={m.id} type="button" role="tab" aria-selected={mode === m.id} className={mode === m.id ? 'on' : ''} onClick={() => { setMode(m.id); if (m.id === 'ugc') setDuration(ugcStyle(ugc.style)!.defaultSec); }}>
            <b>{m.label}</b><span>{m.sub}</span>
          </button>))}
      </div>
      <ol className="brief-steps" aria-label="What happens next">{STEPS[mode].map((s, i) => <li key={i}>{s}</li>)}</ol>

      {!isUgc && (
        <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
          <span>What kind of video?</span>
          <div className="seg-cards theme-cards" role="radiogroup" aria-label="Kind of video">
            <button type="button" role="radio" aria-checked={theme === null} className={cx('seg-card', theme === null && 'on')} onClick={() => setTheme(null)}><b>Any style</b><small>Let the team choose the format</small></button>
            {VIDEO_THEMES.map((t) => <button key={t.id} type="button" role="radio" aria-checked={theme === t.id} className={cx('seg-card', theme === t.id && 'on')} onClick={() => { setTheme(t.id); setDuration(t.defaultSec); }}><b>{t.label}</b><small>{t.blurb}</small></button>)}
          </div>
          {themeDef && <p className="muted" style={{ fontSize: 13, margin: '6px 0 0' }} aria-live="polite">{themeDef.bestFor} Ovelle writes every line{silent ? ', as on-screen text (no voice-over)' : ''} and the closing punchline. Structure: {themeDef.beats.map((b) => b.split(':')[0]).join(' → ')}.</p>}
        </fieldset>)}

      {isUgc ? <UgcFields brandId={brandId} media={media} value={ugc} onMediaChanged={reloadMedia} onChange={(next) => { if (next.style !== ugc.style) setDuration(ugcStyle(next.style)!.defaultSec); setUgc(next); }} />
      : <>
        <Field label={mode === 'idea' ? 'Your idea, as rough as you like' : 'What is the video about?'}
          hint={mode === 'idea' ? 'Mira keeps what matters in it and writes 5 sharper versions. You see what changed and why, and can keep your own.' : 'Your product or topic, and who it is for. The research is done live and every fact links to its source.'}>
          <textarea value={brief} onChange={(e) => setBrief(e.target.value)} rows={compact ? 3 : 4} maxLength={2000}
            placeholder={themeDef ? themeDef.placeholder : mode === 'idea' ? 'e.g. Someone opens the fridge at 7am, no coffee left…' : 'e.g. Our cold brew concentrate for people who make coffee at home'} />
        </Field>
        <div className="hstack" style={{ flexWrap: 'wrap', gap: 6, marginTop: -6 }}>
          {EXAMPLES[mode].map((x, i) => <Btn key={i} small kind="ghost" onClick={() => setBrief(x)}>Example {i + 1}</Btn>)}
        </div>
      </>}

      <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
        <span>Where will it be posted?</span>
        <div className="seg-cards" role="radiogroup" aria-label="Platform">
          {PLACES.map((p) => <button key={p.id} type="button" role="radio" aria-checked={place === p.id} className={cx('seg-card', place === p.id && 'on')} onClick={() => setPlace(p.id)}><b>{p.label}</b><small>{p.sub}</small></button>)}
        </div>
      </fieldset>

      <div className="grid2">
        <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
          <span>Length</span>
          <div className="seg" role="radiogroup" aria-label="Length in seconds">
            {lengths.map((s) => <button key={s} type="button" role="radio" aria-checked={duration === s} className={duration === s ? 'on' : ''} onClick={() => setDuration(s)}>{s}s</button>)}
          </div>
        </fieldset>
        <Field label="Voice" hint={!spoken ? (silent ? 'This kind of video is silent: the story is read on screen.' : 'Captions only, no voice-over.') : voices.length ? `Read by ${audioProvider.split(' (')[0]}.` : 'Set up a voice provider to choose a voice.'}>
          <div className="hstack" style={{ gap: 8 }}>
            {!isUgc && <label className="hstack" style={{ gap: 6, whiteSpace: 'nowrap' }}><input type="checkbox" checked={voiceOn && !silent} disabled={silent} onChange={(e) => setVoiceOn(e.target.checked)} />Voice-over</label>}
            <select value={voice} onChange={(e) => setVoice(e.target.value)} disabled={!spoken || !voices.length} aria-label="Voice" style={{ flex: 1, minWidth: 0 }}>
              <option value="">Default voice</option>{voices.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
            </select>
          </div>
        </Field>
      </div>

      {!isUgc && <ProductPhotos brandId={brandId} media={media} value={photos} onChange={setPhotos} owned={owned} onOwned={setOwned} onMediaChanged={reloadMedia} />}

      <details className="advanced">
        <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Advanced: goal, budget, music, your own clips</summary>
        <div className="stack" style={{ gap: 12, marginTop: 10 }}>
          <div className="grid2">
            <Field label="Goal (optional)"><input value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="e.g. Saves from first-time visitors" maxLength={300} /></Field>
            {!isUgc && <Field label="Audience (optional)" hint="Leave blank to use the brand profile."><input value={audience} onChange={(e) => setAudience(e.target.value)} maxLength={600} /></Field>}
          </div>
          <div className="grid2">
            {mode === 'research' && <Field label="Rough ideas to start from" hint="Cheap first pass; Ava judges them and only the best 3 get scripts."><input type="number" min={3} max={24} value={ideas} onChange={(e) => setIdeas(e.target.value)} /></Field>}
            <Field label="Budget cap, USD (optional)" hint="Model calls and media. The project pauses and asks you before going over it."><input type="number" min={0} step="0.5" value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="No cap" /></Field>
            <Field label="Higgsfield credit cap (optional)" hint="Most subscription credits this video may use. It pauses and asks you before going over."><input type="number" min={1} step="1" value={creditCap} onChange={(e) => setCreditCap(e.target.value)} placeholder="No cap" /></Field>
          </div>
          <label className="ugc-check"><input type="checkbox" checked={fewer} onChange={(e) => setFewer(e.target.checked)} /><span>Fewer, longer shots<small>Cheaper, but less variety. By default each beat of the script gets its own shot.</small></span></label>
          <label className="ugc-check"><input type="checkbox" checked={calm} onChange={(e) => setCalm(e.target.checked)} /><span>Calm edit<small>One steady shot per beat. By default the editor cuts every 1–2 s with punch-ins, cuts on the music’s beat and uses bold captions, at the pace of your reference videos.</small></span></label>
          <label className="ugc-check"><input type="checkbox" checked={fit} onChange={(e) => setFit(e.target.checked)} /><span>Fit to my Higgsfield credits<small>If the video would cost more credits than you have, make as many 5-second clips as your credits cover and reuse them across the whole script. The full voice-over is kept. You see the clips and credits before you approve.</small></span></label>
          <label className="ugc-check"><input type="checkbox" checked={useOwn} onChange={(e) => setUseOwn(e.target.checked)} /><span>Use my own photos and clips first<small>{ownCount} with confirmed rights. Free, and only what is missing is generated.</small></span></label>
          <Field label="Background music" hint={tracks.length ? 'Only tracks you confirmed the rights to are listed.' : 'Upload a track in Library and confirm you hold the rights to use it.'}>
            <select value={music} onChange={(e) => setMusic(e.target.value)} disabled={!tracks.length}><option value="">No music</option>{tracks.map((m) => <option key={m.id} value={m.id}>{m.filename}</option>)}</select></Field>
          <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}><span>Also export for (free, local resize)</span>
            <div className="chips">{Object.entries(presets ?? {}).filter(([k, x]) => k !== preset && x.height / x.width >= 1.7).map(([k, x]) => <label key={k} className={`chipcheck${extra.includes(k) ? ' on' : ''}`}><input type="checkbox" checked={extra.includes(k)} disabled={!extra.includes(k) && extra.length >= 4} onChange={() => setExtra((xs) => xs.includes(k) ? xs.filter((y) => y !== k) : [...xs, k])} />{x.label}</label>)}</div></fieldset>
        </div>
      </details>

      {pf && <PreflightPanel pf={pf} onSaved={() => setPfTick((x) => x + 1)} onOpenSettings={() => { onCancel?.(); setTab('env'); }} />}
      {isUgc && missingUgc && <p className="muted" style={{ fontSize: 13, margin: 0 }} aria-live="polite">Still needed: {missingUgc}.</p>}
      {!isUgc && photos.length > 0 && !owned && <p className="muted" style={{ fontSize: 13, margin: 0 }}>Confirm the photos are yours to use, or remove them.</p>}
      {err && <div className="banner bad"><span className="grow">{err.msg}</span>{err.kind === 'no_model' && <Btn small onClick={() => { onCancel?.(); setTab('setup'); }}>Set up AI (free)</Btn>}</div>}
      <div className="brief-go">
        <div className="brief-cost" aria-live="polite">
          <span>{est > 0 && <><b>≈ ${est.toFixed(2)}</b> estimated for {usesCredits ? 'the voice' : 'the video and voice'}</>}{est > 0 && usesCredits && ' · '}{usesCredits && (estCr != null ? <><b>≈ {Math.ceil(estCr)} Higgsfield credits</b>{pf?.credits != null ? ` (you have ${Math.floor(pf.credits)})` : ''}</> : <b>Higgsfield credits: checked before each clip</b>)}{est <= 0 && !usesCredits && <b>No paid media expected</b>}</span>
          <small>Writing uses your configured models. Nothing paid is made until you approve the plan, which shows each provider and its cost.</small>
        </div>
        <div className="hstack" style={{ gap: 8 }}>
          {onCancel && <Btn onClick={onCancel}>Cancel</Btn>}
          <Btn kind="primary" onClick={() => void go()} disabled={busy || !valid || (pf != null && !pf.ok)} title={pf && !pf.ok ? 'Add the missing keys above first' : !valid && !isUgc && !briefOk ? 'Write at least a sentence first' : undefined}>{busy ? 'Checking…' : 'Start video'}</Btn>
        </div>
      </div>
    </div>
  );
}

/** Optional photos of the product, sent to the video provider as references so it draws the real thing. */
function ProductPhotos({ brandId, media, value, onChange, owned, onOwned, onMediaChanged }: { brandId: string; media: MediaAssetDto[]; value: string[]; onChange: (ids: string[]) => void; owned: boolean; onOwned: (v: boolean) => void; onMediaChanged: () => Promise<void> }) {
  const file = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false); const [err, setErr] = useState<string | null>(null);
  const images = media.filter((m) => m.mime.startsWith('image/'));
  // Photos research found on the brand's own website come first: they are the likeliest real product shots.
  const fromSite = (m: MediaAssetDto) => m.origin === 'website';
  const site = images.filter(fromSite); const siteToConfirm = site.filter((m) => !m.rightsConfirmed);
  const confirmedProduct = images.filter((m) => m.rightsConfirmed && (m.tags ?? []).includes('product'));
  const rest = images.filter((m) => !value.includes(m.id)).sort((a, b) => Number(fromSite(b)) - Number(fromSite(a)));
  const tiles = [...value.map((id) => images.find((m) => m.id === id)).filter((m): m is MediaAssetDto => !!m), ...rest].slice(0, 8);
  const [confirming, setConfirming] = useState(false);
  const confirmSite = async () => {
    setConfirming(true); setErr(null);
    try { for (const m of siteToConfirm) await studio.setRights(brandId, m.id, { rightsConfirmed: true }); await onMediaChanged(); }
    catch (e) { setErr((e as Error).message); } finally { setConfirming(false); }
  };
  const toggle = (id: string) => {
    if (value.includes(id)) { onChange(value.filter((x) => x !== id)); return; }
    if (value.length >= MAX_PHOTOS) { setErr(`Up to ${MAX_PHOTOS} photos. Remove one first.`); return; }
    setErr(null); onChange([...value, id]);
  };
  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    const list = [...files]; const room = MAX_PHOTOS - value.length;
    const bad = list.find((f) => !/^image\/(jpeg|png|webp)$/.test(f.type));
    if (bad) { setErr(`“${bad.name}” is not a JPG, PNG or WebP image.`); return; }
    if (room <= 0) { setErr(`Up to ${MAX_PHOTOS} photos. Remove one first.`); return; }
    setUploading(true); setErr(null);
    try {
      const added: string[] = [];
      for (const f of list.slice(0, room)) { const r = await intel.upload(brandId, f, { tags: ['product'] }); if (!value.includes(r.asset.id) && !added.includes(r.asset.id)) added.push(r.asset.id); }
      await onMediaChanged(); onChange([...value, ...added]);
    } catch (e) { setErr((e as Error).message); } finally { setUploading(false); if (file.current) file.current.value = ''; }
  };
  return (
    <details className="advanced" open={value.length > 0 || siteToConfirm.length > 0}>
      <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Product photos (optional){value.length ? ` · ${value.length} chosen` : siteToConfirm.length ? ` · ${siteToConfirm.length} found on your website` : ''}</summary>
      <div className="stack" style={{ gap: 10, marginTop: 10 }}>
        {siteToConfirm.length > 0 && (
          <div className="banner" role="status">
            <span className="grow">Research found {siteToConfirm.length} photo{siteToConfirm.length > 1 ? 's' : ''} of your product on your website (marked “Website”). Confirm {siteToConfirm.length > 1 ? 'they are' : 'it is'} your own product and the video copies your real packaging and label instead of inventing one.</span>
            <button type="button" className="btn small" onClick={() => void confirmSite()} disabled={confirming}>{confirming ? 'Confirming…' : 'Yes, these are my product'}</button>
          </div>)}
        <div className="ugc-photos" role="group" aria-label="Product photos">
          <button type="button" className="ugc-add" onClick={() => file.current?.click()} disabled={uploading || value.length >= MAX_PHOTOS}><I n="plus" size={20} /><span>{uploading ? 'Uploading…' : 'Add photos'}</span></button>
          {tiles.map((m) => { const k = value.indexOf(m.id); return (
            <button type="button" key={m.id} className={cx('ugc-tile', k >= 0 && 'on')} onClick={() => toggle(m.id)} aria-pressed={k >= 0} title={m.filename}>
              <img src={`/api/intel/${brandId}/media/${m.id}/file`} alt={m.filename} loading="lazy" />{k >= 0 && <span className="ugc-badge">{k + 1}</span>}
              {fromSite(m) && <span className="ugc-badge site">{m.rightsConfirmed ? 'Website ✓' : 'Website'}</span>}
            </button>); })}
        </div>
        <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => void upload(e.target.files)} />
        <small className="muted">So the product in the video looks like yours. Sharp photos from a couple of angles work best.{!value.length && confirmedProduct.length > 0 ? ` If you pick none, your ${confirmedProduct.length > 1 ? `${Math.min(2, confirmedProduct.length)} confirmed product photos are` : 'confirmed product photo is'} used automatically.` : ''}</small>
        {value.length > 0 && <label className="ugc-check"><input type="checkbox" checked={owned} onChange={(e) => onOwned(e.target.checked)} /><span>These are photos of my own product, and they may be sent to my video provider as references.</span></label>}
        {err && <div className="banner bad" role="alert"><span className="grow">{err}</span></div>}
      </div>
    </details>
  );
}
