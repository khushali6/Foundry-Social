import { useEffect, useState, type ReactNode } from 'react';
import type { ClaimType, EvidenceDto, FactDto, StageStatus } from '@foundry/shared';
import { useStore } from '../store';
import { Btn, Card, Empty, PageHeader, Tag } from '../ui';

export const CLAIM_COLOR: Record<ClaimType, string> = { stated: '#8fb4d6', observed: '#5fc9b8', interpretation: '#b7a4d6', hypothesis: '#e3b45f', prediction: '#e57f78' };
export const CLAIM_HELP: Record<ClaimType, string> = { stated: 'From your brand profile', observed: 'Literally on a source, or measured in data', interpretation: 'A reading of the evidence', hypothesis: 'A testable idea built on cited facts', prediction: 'A forecast — treat with care' };
export const STAGE_COLOR: Record<StageStatus, string> = { pending: '#8a99ab', running: '#74c7e6', completed: '#5fc9b8', blocked: '#e3b45f', needs_input: '#e3b45f', failed: '#e57f78', skipped: '#8a99ab' };
export const STAGE_LABEL: Record<StageStatus, string> = { pending: 'Pending', running: 'Running', completed: 'Completed', blocked: 'Blocked', needs_input: 'Needs input', failed: 'Failed', skipped: 'Skipped' };
export const AGENT_NAME: Record<string, string> = { mira: 'Mira', noah: 'Noah', bobo: 'Bobo', ava: 'Ava', nia: 'Nia', leo: 'Leo', pip: 'Pip' };
export const PLATFORMS = ['instagram', 'tiktok', 'youtube', 'twitter', 'facebook', 'linkedin', 'threads', 'pinterest'];
export const pct = (x: number) => `${Math.round(x * 100)}%`;
export const num = (n: number | null | undefined) => (n == null ? '—' : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1)}K` : n.toLocaleString());

export function ClaimTag({ t }: { t: ClaimType }) { return <span title={CLAIM_HELP[t]}><Tag color={CLAIM_COLOR[t]}>{t}</Tag></span>; }
export function StagePill({ s }: { s: StageStatus }) { return <span className={`status${s === 'running' ? ' live' : ''}`} style={{ ['--c' as string]: STAGE_COLOR[s] }}><i />{STAGE_LABEL[s]}</span>; }
export function Conf({ v, w = 70 }: { v: number; w?: number }) { return <span className="hstack" style={{ gap: 6 }} title={`Confidence ${pct(v)}`}><span className="bar" style={{ width: w, display: 'inline-block' }}><i style={{ width: pct(v), background: v >= 0.7 ? 'var(--good)' : v >= 0.45 ? 'var(--warn)' : 'var(--bad)' }} /></span><small className="muted">{pct(v)}</small></span>; }
export const host = (u: string) => { try { return u.startsWith('foundry://') ? u.replace('foundry://', 'internal: ').split('/')[0] : new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };

/** The active brand, or a prompt to choose/create one. Every intelligence page is brand-scoped. */
export function useBrand(): string | null { return useStore((s) => s.activeBrandId); }
export function NeedBrand({ what = 'brand intelligence' }: { what?: string }) {
  const brands = useStore((s) => s.brands); const setTab = useStore((s) => s.setTab);
  return <Card><Empty title={brands.length ? 'Choose a brand' : 'No brand yet'} action={<Btn kind="primary" onClick={() => setTab('brands')}>{brands.length ? 'Open Brands' : 'Create a brand'}</Btn>}>
    {brands.length ? `Pick a brand in the top bar to see its ${what}.` : 'Create your first brand to begin building its intelligence profile.'}</Empty></Card>;
}
/** Standard page frame. */
export function Page({ title, sub, right, eyebrow, children }: { title: ReactNode; sub?: ReactNode; right?: ReactNode; eyebrow?: string; children: ReactNode }) {
  return <div className="view"><div className="view-inner"><PageHeader title={title} sub={sub} right={right} eyebrow={eyebrow} />{children}</div></div>;
}
/** Re-run `fn` whenever intelligence events arrive (debounced in the store). */
export function useIntelRev() { return useStore((s) => s.intelRev); }
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]): { data: T | null; error: string | null; loading: boolean; reload: () => void } {
  const rev = useIntelRev(); const [s, set] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: true }); const [n, setN] = useState(0);
  useEffect(() => { let live = true; set((p) => ({ ...p, loading: p.data === null })); fn().then((d) => live && set({ data: d, error: null, loading: false }), (e: Error) => live && set((p) => ({ ...p, error: e.message, loading: false }))); return () => { live = false; }; }, [...deps, n, rev]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ...s, reload: () => setN((x) => x + 1) };
}
export function useAct() {
  const toast = useStore((s) => s.toast); const [busy, setBusy] = useState<string | null>(null);
  const run = async <T,>(key: string, fn: () => Promise<T>, ok?: string): Promise<T | undefined> => { setBusy(key); try { const r = await fn(); if (ok) toast({ kind: 'success', title: ok }); return r; } catch (e) { toast({ kind: 'error', title: 'Action failed', body: (e as Error).message }); return undefined; } finally { setBusy(null); } };
  return { busy, run };
}
export function Evidence({ ev, max = 3 }: { ev: EvidenceDto[]; max?: number }) {
  const shown = ev.filter((e) => e.grounded).slice(0, max);
  if (!shown.length) return <small className="muted">No grounded quote</small>;
  return <div className="stack" style={{ gap: 6 }}>{shown.map((e) => (
    <blockquote key={e.id} className="quote">“{e.excerpt.length > 280 ? `${e.excerpt.slice(0, 277)}…` : e.excerpt}”<cite>{e.sourceUrl.startsWith('http') ? <a href={e.sourceUrl} target="_blank" rel="noreferrer noopener">{e.sourceTitle || host(e.sourceUrl)}</a> : <span>{e.sourceTitle || host(e.sourceUrl)}</span>}</cite></blockquote>
  ))}</div>;
}
export function FactRow({ f, onReject, compact }: { f: FactDto; onReject?: (f: FactDto) => void; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`fact${f.status !== 'grounded' ? ' dim' : ''}`}>
      <div className="hstack" style={{ alignItems: 'flex-start', gap: 10 }}>
        <ClaimTag t={f.claimType} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="fact-s">{f.statement}</div>
          {!compact && <div className="muted fact-m">{f.stage?.replace(/_/g, ' ')} · {f.method.startsWith('model:') ? 'model-extracted' : f.method.replace(/_/g, ' ')} · {f.evidence.length} quote{f.evidence.length === 1 ? '' : 's'}{f.status !== 'grounded' && <> · <b style={{ color: f.status === 'rejected' ? 'var(--bad)' : 'var(--warn)' }}>{f.status}</b></>}</div>}
        </div>
        <Conf v={f.confidence} w={46} />
        <button className="linkbtn" onClick={() => setOpen((v) => !v)} aria-expanded={open}>{open ? 'Hide' : 'Evidence'}</button>
      </div>
      {open && <div style={{ marginTop: 8, paddingLeft: 4 }}><Evidence ev={f.evidence} max={5} />{onReject && f.status === 'grounded' && <div style={{ marginTop: 8 }}><Btn small kind="ghost" onClick={() => onReject(f)}>Mark as wrong…</Btn></div>}</div>}
    </div>
  );
}
export function Section({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) { return <Card title={title} right={right}>{children}</Card>; }
export function HBars({ rows, fmt = (v: number) => v.toFixed(2), max }: { rows: { label: string; value: number; sub?: string; color?: string }[]; fmt?: (v: number) => string; max?: number }) {
  const m = max ?? Math.max(1e-9, ...rows.map((r) => r.value));
  return <div className="stack" style={{ gap: 8 }}>{rows.map((r) => (
    <div key={r.label} className="hbar"><div className="hbar-l"><span>{r.label}</span>{r.sub && <small className="muted">{r.sub}</small>}</div><div className="bar"><i style={{ width: `${Math.max(2, (r.value / m) * 100)}%`, background: r.color ?? 'var(--cyan)' }} /></div><b>{fmt(r.value)}</b></div>
  ))}</div>;
}
export function Download({ href, children }: { href: string; children: ReactNode }) { return <a className="btn small" href={href} download>{children}</a>; }
