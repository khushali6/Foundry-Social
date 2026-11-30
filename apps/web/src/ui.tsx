import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ');
export function Btn({ children, onClick, kind = 'default', disabled, title, small, type = 'button' }: { children: ReactNode; onClick?: () => void; kind?: 'default' | 'primary' | 'danger' | 'ghost'; disabled?: boolean; title?: string; small?: boolean; type?: 'button' | 'submit' }) {
  return <button type={type} className={cx('btn', kind, small && 'small')} onClick={onClick} disabled={disabled} title={title}>{children}</button>;
}
export function Card({ title, right, children, className }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={cx('card', className)}>{(title || right) && <header className="card-h"><h3>{title}</h3><div>{right}</div></header>}{children}</section>;
}
export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) { return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>; }
export function Tag({ children, color }: { children: ReactNode; color?: string }) { return <span className="tag" style={color ? { ['--tag' as string]: color } : undefined}>{children}</span>; }
import { ART } from './art';
/** Empty / success / failure state with a custom illustration. `art` picks the asset; `compact` for use inside cards. */
export function Empty({ children, art = 'search', title, compact, action }: { children?: ReactNode; art?: keyof typeof ART; title?: string; compact?: boolean; action?: ReactNode }) {
  if (typeof children === 'string' && /^(Loading|Analysing)/.test(children)) return <Loading label={children} />;
  const A = ART[art];
  return <div className={cx('state', compact && 'compact')} role="status"><A />{title && <b>{title}</b>}{children && <p>{children}</p>}{action}</div>;
}
export function Loading({ label = 'Loading…' }: { label?: string }) { return <div className="state compact" role="status" aria-live="polite"><div className="spinner" /><p>{label}</p></div>; }
export function Skeleton({ h = 14, w = '100%' }: { h?: number; w?: number | string }) { return <div className="skeleton" style={{ height: h, width: w }} aria-hidden />; }
export function StateBox({ kind, title, children, action }: { kind: 'success' | 'failure'; title: string; children?: ReactNode; action?: ReactNode }) { return <Empty art={kind} title={title} action={action}>{children}</Empty>; }
export function PageHeader({ title, sub, right }: { title: string; sub?: ReactNode; right?: ReactNode }) { return <div className="page-h"><div><h2>{title}</h2>{sub && <div className="sub">{sub}</div>}</div>{right && <div className="hstack">{right}</div>}</div>; }
export function Status({ color, children, live }: { color: string; children: ReactNode; live?: boolean }) { return <span className={cx('status', live && 'live')} style={{ ['--c' as string]: color }}><i />{children}</span>; }
export function Modal({ children, onClose, label }: { children: ReactNode; onClose: () => void; label: string }) {
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  return <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}><div className="modal stack" role="dialog" aria-modal="true" aria-label={label}>{children}</div></div>;
}
export function Progress({ value, color }: { value: number; color?: string }) { return <div className="progress"><i style={{ width: `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`, background: color }} /></div>; }
export const ago = (iso: string | null | undefined) => { if (!iso) return '—'; const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000); return s < 5 ? 'just now' : s < 60 ? `${Math.floor(s)}s ago` : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`; };
export const dur = (ms: number) => ms < 1000 ? `${Math.round(ms)}ms` : ms < 60000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.floor(ms / 60000)}m ${Math.round((ms % 60000) / 1000)}s`;
export const money = (n: number) => (n === 0 ? '$0' : n < 0.01 ? '<$0.01' : `$${n.toFixed(n < 1 ? 3 : 2)}`);
export function useTick(ms = 1000) { const [, set] = useState(0); useEffect(() => { const id = setInterval(() => set((n) => n + 1), ms); return () => clearInterval(id); }, [ms]); }
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]): { data: T | null; error: string | null; loading: boolean; reload: () => void } {
  const [s, set] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: true }); const [n, setN] = useState(0);
  useEffect(() => { let live = true; set((p) => ({ ...p, loading: true })); fn().then((d) => live && set({ data: d, error: null, loading: false }), (e: Error) => live && set((p) => ({ ...p, error: e.message, loading: false }))); return () => { live = false; }; }, [...deps, n]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ...s, reload: () => setN((x) => x + 1) };
}
