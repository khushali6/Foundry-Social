import { useRef, useState } from 'react';
import { UGC_PRESENTER_INFO, UGC_PRESENTERS, UGC_STYLES, ugcStyle, type MediaAssetDto, type UgcPresenter, type UgcStyleId } from '@foundry/shared';
import { I } from '../icons';
import { Field, cx } from '../ui';
import { intel } from '../intel/api';
import { studio } from './api';

export interface UgcState {
  productName: string; keyBenefit: string; photos: string[]; owned: boolean;
  style: UgcStyleId; presenter: UgcPresenter; proof: string; acknowledgedAi: boolean; notes: string; voiceover: boolean;
}
export const UGC_DEFAULT: UgcState = { productName: '', keyBenefit: '', photos: [], owned: false, style: 'demo', presenter: 'hands', proof: '', acknowledgedAi: false, notes: '', voiceover: true };
const MAX_PHOTOS = 4; const MAX_MB = 20;

/** What is still missing before a UGC project can start, in the order the form asks for it. */
export function ugcMissing(u: UgcState): string | null {
  if (!u.productName.trim()) return 'Name the product';
  if (!u.photos.length) return 'Add at least one product photo';
  if (!u.owned) return 'Confirm the photos are of your own product';
  if (ugcStyle(u.style)?.needsProof && u.proof.trim().length < 10) return `${ugcStyle(u.style)!.label} needs real customer words or a real result`;
  if (u.presenter === 'creator' && !u.acknowledgedAi) return 'Confirm how the AI creator will be labelled';
  return null;
}

/**
 * The product-video (UGC) part of the brief: product photos, style, who is on screen and — for styles that rest on it — real proof.
 * Photos go into the brand library (so they are reusable and deduplicated) and are marked as the owner's own when the box is ticked.
 */
export function UgcFields({ brandId, media, value: u, onChange, onMediaChanged }: { brandId: string; media: MediaAssetDto[]; value: UgcState; onChange: (u: UgcState) => void; onMediaChanged: () => Promise<void> }) {
  const set = (p: Partial<UgcState>) => onChange({ ...u, ...p });
  const file = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false); const [err, setErr] = useState<string | null>(null);
  const images = media.filter((m) => m.mime.startsWith('image/'));
  // Selected photos first (in the owner's order), then the rest of the library, newest first.
  const tiles = [...u.photos.map((id) => images.find((m) => m.id === id)).filter((m): m is MediaAssetDto => !!m), ...images.filter((m) => !u.photos.includes(m.id))].slice(0, 12);
  const style = ugcStyle(u.style)!;

  const confirm = async (ids: string[]) => {
    const todo = ids.filter((id) => images.find((m) => m.id === id && !m.rightsConfirmed));
    for (const id of todo) await studio.setRights(brandId, id, { rightsConfirmed: true });
    if (todo.length) await onMediaChanged();
  };
  const toggle = (id: string) => {
    const on = u.photos.includes(id);
    if (!on && u.photos.length >= MAX_PHOTOS) { setErr(`Up to ${MAX_PHOTOS} photos. Remove one first.`); return; }
    setErr(null); const photos = on ? u.photos.filter((x) => x !== id) : [...u.photos, id];
    set({ photos }); if (!on && u.owned) void confirm([id]).catch((e) => setErr((e as Error).message));
  };
  const setOwned = (owned: boolean) => { set({ owned }); if (owned) void confirm(u.photos).catch((e) => setErr((e as Error).message)); };
  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    const list = [...files]; const room = MAX_PHOTOS - u.photos.length;
    const bad = list.find((f) => !/^image\/(jpeg|png|webp)$/.test(f.type));
    if (bad) { setErr(`“${bad.name}” is not a JPG, PNG or WebP image${/heic|heif/i.test(bad.type || bad.name) ? ' (iPhone HEIC photos: export or share them as JPG first)' : ''}.`); return; }
    const big = list.find((f) => f.size > MAX_MB * 1e6); if (big) { setErr(`“${big.name}” is over ${MAX_MB} MB.`); return; }
    if (room <= 0) { setErr(`Up to ${MAX_PHOTOS} photos. Remove one first.`); return; }
    setUploading(true); setErr(null);
    try {
      const added: string[] = [];
      for (const f of list.slice(0, room)) {
        const r = await intel.upload(brandId, f, { rightsConfirmed: u.owned, tags: ['product', ...(u.productName.trim() ? [u.productName.trim().slice(0, 40)] : [])] });
        if (!u.photos.includes(r.asset.id) && !added.includes(r.asset.id)) added.push(r.asset.id);
        if (u.owned && !r.asset.rightsConfirmed) await studio.setRights(brandId, r.asset.id, { rightsConfirmed: true }); // the same file was in the library already
      }
      await onMediaChanged(); onChange({ ...u, photos: [...u.photos, ...added] });
      if (list.length > room) setErr(`Only the first ${room} were added: up to ${MAX_PHOTOS} photos per video.`);
    } catch (e) { setErr((e as Error).message); } finally { setUploading(false); if (file.current) file.current.value = ''; }
  };

  return (
    <div className="ugc">
      <section className="ugc-step" aria-labelledby="ugc-s1">
        <h3 id="ugc-s1"><span className="ugc-n">1</span>Your product</h3>
        <div className="grid2">
          <Field label="Product name"><input value={u.productName} onChange={(e) => set({ productName: e.target.value })} maxLength={120} placeholder="e.g. Trail Mug 12 oz" /></Field>
          <Field label="Main benefit (optional)" hint="One concrete thing it does. Leave blank to let the team find it in your research."><input value={u.keyBenefit} onChange={(e) => set({ keyBenefit: e.target.value })} maxLength={300} placeholder="e.g. Keeps coffee hot for 6 hours" /></Field>
        </div>
        <div className="field">
          <span>Product photos <small className="ugc-count">{u.photos.length}/{MAX_PHOTOS}</small></span>
          <div className="ugc-photos" role="group" aria-label="Product photos">
            <button type="button" className="ugc-add" onClick={() => file.current?.click()} disabled={uploading || u.photos.length >= MAX_PHOTOS}>
              <I n="plus" size={20} /><span>{uploading ? 'Uploading…' : 'Add photos'}</span>
            </button>
            {tiles.map((m) => { const k = u.photos.indexOf(m.id); return (
              <button type="button" key={m.id} className={cx('ugc-tile', k >= 0 && 'on')} onClick={() => toggle(m.id)} aria-pressed={k >= 0} title={m.filename}>
                <img src={`/api/intel/${brandId}/media/${m.id}/file`} alt={m.filename} loading="lazy" />
                {k >= 0 && <span className="ugc-badge">{k === 0 ? 'Main' : k + 1}</span>}
              </button>); })}
          </div>
          <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => void upload(e.target.files)} />
          <small>2–4 sharp photos from different angles work best: front with the label readable, side, and one in use. The first is the main reference.</small>
        </div>
        <label className="ugc-check"><input type="checkbox" checked={u.owned} onChange={(e) => setOwned(e.target.checked)} />
          <span>These are photos of my own product, and they may be sent to my image or video provider as references.</span></label>
        {err && <div className="banner bad" role="alert"><span className="grow">{err}</span></div>}
      </section>

      <section className="ugc-step" aria-labelledby="ugc-s2">
        <h3 id="ugc-s2"><span className="ugc-n">2</span>Video style</h3>
        <div className="ugc-cards" role="radiogroup" aria-label="Video style">
          {UGC_STYLES.map((s) => (
            <label key={s.id} className={cx('ugc-card', u.style === s.id && 'on')}>
              <input type="radio" name="ugc-style" checked={u.style === s.id} onChange={() => set({ style: s.id, presenter: u.presenter === 'creator' ? 'creator' : s.presenter })} />
              <b>{s.label}</b><span>{s.blurb}</span>
              <small>~{s.defaultSec}s{s.needsProof ? ' · needs real proof' : ''}</small>
            </label>))}
        </div>
        <p className="ugc-best"><b>Best for:</b> {style.bestFor}</p>
      </section>

      <section className="ugc-step" aria-labelledby="ugc-s3">
        <h3 id="ugc-s3"><span className="ugc-n">3</span>Who is on screen</h3>
        <div className="ugc-cards ugc-cards-3" role="radiogroup" aria-label="Who is on screen">
          {UGC_PRESENTERS.map((p) => (
            <label key={p} className={cx('ugc-card', u.presenter === p && 'on')}>
              <input type="radio" name="ugc-presenter" checked={u.presenter === p} onChange={() => set({ presenter: p })} />
              <b>{UGC_PRESENTER_INFO[p].label}{p === 'hands' && <em className="ugc-rec">Recommended</em>}</b><span>{UGC_PRESENTER_INFO[p].blurb}</span>
            </label>))}
        </div>
        {u.presenter === 'creator' && <label className="ugc-check warn"><input type="checkbox" checked={u.acknowledgedAi} onChange={(e) => set({ acknowledgedAi: e.target.checked })} />
          <span>I will label this post as AI-generated and will not present the person as a real customer. Fake testimonials are illegal in the US, UK and EU.</span></label>}
      </section>

      {style.needsProof && <section className="ugc-step" aria-labelledby="ugc-s4">
        <h3 id="ugc-s4"><span className="ugc-n">4</span>Real proof</h3>
        <Field label={u.style === 'review' ? 'A genuine customer review you may quote' : 'A real, typical result'} hint="The script quotes only these words and attributes them to your customer. Nothing is invented on their behalf.">
          <textarea rows={3} value={u.proof} onChange={(e) => set({ proof: e.target.value })} maxLength={800} placeholder={u.style === 'review' ? '“Still warm after my whole commute.” — Sam R., verified buyer' : 'e.g. Grout cleaned in 4 minutes with one pass (our own test, photos on file)'} />
        </Field>
      </section>}

      <div className="grid2">
        <Field label="Anything else? (optional)" hint="A moment, a setting, who it is for."><input value={u.notes} onChange={(e) => set({ notes: e.target.value })} maxLength={600} placeholder="e.g. Early-morning commuters" /></Field>
        <label className="ugc-check ugc-vo"><input type="checkbox" checked={u.voiceover} onChange={(e) => set({ voiceover: e.target.checked })} /><span>Voice-over read aloud<small>Untick for a captions-only video.</small></span></label>
      </div>
    </div>
  );
}
