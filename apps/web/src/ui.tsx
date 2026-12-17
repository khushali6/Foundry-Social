import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { I } from './icons';

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ');

/* ───────── buttons, fields, labels ───────── */
export function Btn({ children, onClick, kind = 'default', disabled, title, small, type = 'button', icon, ariaLabel, pressed }: { children?: ReactNode; onClick?: () => void; kind?: 'default' | 'primary' | 'danger' | 'ghost'; disabled?: boolean; title?: string; small?: boolean; type?: 'button' | 'submit'; icon?: string; ariaLabel?: string; pressed?: boolean }) {
  return <button type={type} className={cx('btn', kind, small && 'small', !children && icon && 'icon')} onClick={onClick} disabled={disabled} title={title} aria-pressed={pressed} aria-label={ariaLabel ?? (typeof children === 'string' ? undefined : title)}>{icon && <I n={icon} size={small ? 15 : 16} />}{children}</button>;
}
export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) { return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>; }
export function Tag({ children, color, title }: { children: ReactNode; color?: string; title?: string }) { return <span className="tag" title={title} style={color ? { ['--tag' as string]: color } : undefined}>{children}</span>; }
export function Status({ color, children, live }: { color: string; children: ReactNode; live?: boolean }) { return <span className={cx('status', live && 'live')} style={{ ['--c' as string]: color }}><i />{children}</span>; }
export function Progress({ value, color, label = 'Progress' }: { value: number; color?: string; label?: string }) { return <div className="progress" role="progressbar" aria-label={label} aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`, background: color }} /></div>; }

/* ───────── layout ───────── */
export function Card({ title, right, children, className, flush }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  return <section className={cx('card', flush && 'flush', className)}>{(title || right) && <header className="card-h"><h3>{title}</h3><div>{right}</div></header>}{children}</section>;
}
export function PageHeader({ title, sub, right, eyebrow }: { title: ReactNode; sub?: ReactNode; right?: ReactNode; eyebrow?: string }) {
  return <header className="page-h"><div>{eyebrow && <span className="eyebrow">{eyebrow}</span>}<h1>{title}</h1>{sub && <div className="sub">{sub}</div>}</div>{right && <div className="hstack">{right}</div>}</header>;
}
export function Section({ title, sub, right, children }: { title: ReactNode; sub?: ReactNode; right?: ReactNode; children: ReactNode }) {
  return <section className="section"><div className="section-h"><div><h3>{title}</h3>{sub && <p>{sub}</p>}</div>{right && <div className="hstack">{right}</div>}</div>{children}</section>;
}
export function KeyFigures({ items }: { items: { label: string; value: ReactNode; note?: ReactNode }[] }) {
  return <div className="keyfigs">{items.map((k) => <div className="keyfig" key={k.label}><span>{k.label}</span><b>{k.value}</b>{k.note && <small>{k.note}</small>}</div>)}</div>;
}
export function Banner({ kind, children, action }: { kind?: 'warn' | 'bad' | 'ok'; children: ReactNode; action?: ReactNode }) {
  return <div className={cx('banner', kind)} role={kind === 'bad' ? 'alert' : 'status'}><I n={kind === 'bad' || kind === 'warn' ? 'warn' : 'info'} size={18} /><div className="grow">{children}</div>{action}</div>;
}

/* ───────── states ───────── */
export function Empty({ children, title, compact, action, secondary }: { children?: ReactNode; art?: string; title?: string; compact?: boolean; action?: ReactNode; secondary?: ReactNode }) {
  if (typeof children === 'string' && /^(Loading|Analysing)/.test(children)) return <Loading label={children} />;
  return <div className={cx('state', compact && 'compact')} role="status">{title && <b>{title}</b>}{children && <p>{children}</p>}{(action || secondary) && <div className="acts">{action}{secondary}</div>}</div>;
}
export const EmptyState = Empty;
export function Loading({ label = 'Loading…' }: { label?: string }) { return <div className="state compact" role="status" aria-live="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}><div className="spinner" /><p>{label}</p></div>; }
export function Skeleton({ h = 14, w = '100%' }: { h?: number; w?: number | string }) { return <div className="skeleton" style={{ height: h, width: w }} aria-hidden />; }
export function StateBox({ title, children, action }: { kind?: 'success' | 'failure'; title: string; children?: ReactNode; action?: ReactNode }) { return <Empty title={title} action={action}>{children}</Empty>; }
export function ErrorState({ error, retry }: { error: string; retry?: () => void }) { return <Banner kind="bad" action={retry && <Btn small onClick={retry}>Retry</Btn>}><b>Something went wrong.</b> {error}</Banner>; }

/* ───────── overlays ───────── */
function useEsc(onClose: () => void) { useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]); }
function useFocusTrap(ref: React.RefObject<HTMLElement>) {
  useEffect(() => {
    const el = ref.current; if (!el) return; const prev = document.activeElement as HTMLElement | null;
    const focusables = () => Array.from(el.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select,textarea,[tabindex]:not([tabindex="-1"])'));
    (focusables()[0] ?? el).focus();
    const k = (e: KeyboardEvent) => { if (e.key !== 'Tab') return; const f = focusables(); if (!f.length) return; const first = f[0]; const last = f[f.length - 1]; if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); } };
    el.addEventListener('keydown', k); return () => { el.removeEventListener('keydown', k); prev?.focus?.(); };
  }, [ref]);
}
export function Modal({ children, onClose, label, wide }: { children: ReactNode; onClose: () => void; label: string; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null); useEsc(onClose); useFocusTrap(ref);
  return <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}><div ref={ref} tabIndex={-1} className={cx('modal stack', wide && 'modal-wide')} role="dialog" aria-modal="true" aria-label={label}>{children}</div></div>;
}
export function Drawer({ title, sub, onClose, children, footer, wide }: { title: ReactNode; sub?: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLElement>(null); useEsc(onClose); useFocusTrap(ref);
  return <><div className="drawer-bg" onMouseDown={onClose} /><aside ref={ref} tabIndex={-1} className={cx('drawer', wide && 'wide')} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : 'Details'}>
    <header className="drawer-h"><div><h3>{title}</h3>{sub && <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>{sub}</div>}</div><Btn kind="ghost" small icon="x" ariaLabel="Close" onClick={onClose} /></header>
    <div className="drawer-b">{children}</div>{footer && <footer className="drawer-f">{footer}</footer>}</aside></>;
}
/** Small anchored dropdown (menus). Closes on outside click and Escape. */
export function Menu({ trigger, children, align = 'right' }: { trigger: (o: { open: boolean; toggle: () => void }) => ReactNode; children: (close: () => void) => ReactNode; align?: 'left' | 'right' }) {
  const [open, setOpen] = useState(false); const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!open) return; const d = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); }; const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); }; document.addEventListener('mousedown', d); document.addEventListener('keydown', k); return () => { document.removeEventListener('mousedown', d); document.removeEventListener('keydown', k); }; }, [open]);
  return <div className="menu-wrap" ref={ref}>{trigger({ open, toggle: () => setOpen((v) => !v) })}{open && <div className="menu" role="menu" style={align === 'left' ? { left: 0, right: 'auto' } : undefined}>{children(() => setOpen(false))}</div>}</div>;
}

/* ───────── tabs ───────── */
export function Tabs<T extends string>({ tabs, value, onChange, label }: { tabs: { id: T; label: string; count?: number | string }[]; value: T; onChange: (t: T) => void; label?: string }) {
  const onKey = (e: React.KeyboardEvent) => { const i = tabs.findIndex((t) => t.id === value); if (e.key === 'ArrowRight') onChange(tabs[(i + 1) % tabs.length].id); if (e.key === 'ArrowLeft') onChange(tabs[(i - 1 + tabs.length) % tabs.length].id); };
  return <div className="tabs" role="tablist" aria-label={label} onKeyDown={onKey}>{tabs.map((t) => <button key={t.id} role="tab" id={`tab-${t.id}`} aria-selected={t.id === value} tabIndex={t.id === value ? 0 : -1} className={t.id === value ? 'on' : ''} onClick={() => onChange(t.id)}>{t.label}{t.count !== undefined && <span className="n">{t.count}</span>}</button>)}</div>;
}

/* ───────── data table: sorting, pagination, selection ───────── */
export interface Col<T> { key: string; header: ReactNode; render: (r: T) => ReactNode; sort?: (a: T, b: T) => number; num?: boolean; mono?: boolean; width?: number | string }
export function DataTable<T>({ rows, cols, rowKey, onRow, selectedKey, pageSize = 25, empty, initialSort, label, server }: {
  rows: T[]; cols: Col<T>[]; rowKey: (r: T) => string; onRow?: (r: T) => void; selectedKey?: string | null; pageSize?: number; empty?: ReactNode; initialSort?: { key: string; dir: 1 | -1 }; label: string;
  /** Server-side paging: rows are the current page only. */ server?: { total: number; page: number; pageSize: number; onPage: (p: number) => void; sort?: string; dir?: 1 | -1; onSort?: (key: string, dir: 1 | -1) => void };
}) {
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(initialSort ?? null); const [page, setPage] = useState(1);
  useEffect(() => { setPage(1); }, [rows.length]);
  const sortKey = server?.sort ?? sort?.key; const sortDir = server?.dir ?? sort?.dir ?? 1;
  const sorted = useMemo(() => { if (server || !sort) return rows; const c = cols.find((x) => x.key === sort.key); return c?.sort ? [...rows].sort((a, b) => c.sort!(a, b) * sort.dir) : rows; }, [rows, sort, cols, server]);
  const total = server ? server.total : sorted.length; const size = server ? server.pageSize : pageSize; const cur = server ? server.page : page; const pages = Math.max(1, Math.ceil(total / size));
  const shown = server ? sorted : sorted.slice((cur - 1) * size, cur * size);
  const toggle = (c: Col<T>) => { if (!c.sort && !server?.onSort) return; const dir = sortKey === c.key ? (sortDir === 1 ? -1 : 1) : 1; if (server?.onSort) server.onSort(c.key, dir as 1 | -1); else setSort({ key: c.key, dir: dir as 1 | -1 }); };
  const go = (p: number) => (server ? server.onPage(p) : setPage(p));
  return (
    <div className="tbl-wrap">
      <table className="t" aria-label={label}>
        <thead><tr>{cols.map((c) => <th key={c.key} style={c.width ? { width: c.width } : undefined} className={cx(c.num && 'num', (c.sort || server?.onSort) && 'sortable')} aria-sort={sortKey === c.key ? (sortDir === 1 ? 'ascending' : 'descending') : undefined}
          onClick={() => toggle(c)} tabIndex={c.sort || server?.onSort ? 0 : undefined} onKeyDown={(e) => e.key === 'Enter' && toggle(c)}>{c.header}{sortKey === c.key && <span aria-hidden> {sortDir === 1 ? '↑' : '↓'}</span>}</th>)}</tr></thead>
        <tbody>{shown.length === 0 ? <tr><td colSpan={cols.length}>{empty ?? <span className="muted">Nothing to show.</span>}</td></tr> : shown.map((r) => {
          const k = rowKey(r); return <tr key={k} className={cx(onRow && 'clickable', selectedKey === k && 'sel')} onClick={onRow ? () => onRow(r) : undefined} tabIndex={onRow ? 0 : undefined} onKeyDown={onRow ? (e) => { if (e.key === 'Enter') onRow(r); } : undefined}>
            {cols.map((c) => <td key={c.key} className={cx(c.num && 'num', c.mono && 'mono')}>{c.render(r)}</td>)}</tr>; })}</tbody>
      </table>
      {total > size && <div className="tbl-foot"><span>{(cur - 1) * size + 1}–{Math.min(total, cur * size)} of {total.toLocaleString()}</span><span className="hstack"><Btn small kind="ghost" disabled={cur <= 1} onClick={() => go(cur - 1)} icon="chevl" ariaLabel="Previous page" /><span>Page {cur} of {pages}</span><Btn small kind="ghost" disabled={cur >= pages} onClick={() => go(cur + 1)} icon="chev" ariaLabel="Next page" /></span></div>}
    </div>
  );
}
export function SearchInput({ value, onChange, placeholder = 'Search…', label = 'Search' }: { value: string; onChange: (v: string) => void; placeholder?: string; label?: string }) {
  const [v, setV] = useState(value); useEffect(() => setV(value), [value]);
  useEffect(() => { const t = setTimeout(() => v !== value && onChange(v), 250); return () => clearTimeout(t); }, [v]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="search"><I n="search" size={16} /><input type="search" value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} aria-label={label} /></div>;
}

/* ───────── formatting + data hooks ───────── */
export const ago = (iso: string | null | undefined) => { if (!iso) return '—'; const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000); return s < 5 ? 'just now' : s < 60 ? `${Math.floor(s)}s ago` : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`; };
export const dur = (ms: number) => ms < 1000 ? `${Math.round(ms)}ms` : ms < 60000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.floor(ms / 60000)}m ${Math.round((ms % 60000) / 1000)}s`;
export const money = (n: number) => (n === 0 ? '$0' : n < 0.01 ? '<$0.01' : `$${n.toFixed(n < 1 ? 3 : 2)}`);
export const fmtDate = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—');
export function useTick(ms = 1000) { const [, set] = useState(0); useEffect(() => { const id = setInterval(() => set((n) => n + 1), ms); return () => clearInterval(id); }, [ms]); }
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]): { data: T | null; error: string | null; loading: boolean; reload: () => void } {
  const [s, set] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: true }); const [n, setN] = useState(0);
  useEffect(() => { let live = true; set((p) => ({ ...p, loading: true })); fn().then((d) => live && set({ data: d, error: null, loading: false }), (e: Error) => live && set((p) => ({ ...p, error: e.message, loading: false }))); return () => { live = false; }; }, [...deps, n]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ...s, reload: () => setN((x) => x + 1) };
}

/* ───────── In-app dialogs (replace window.confirm / window.prompt) ───────── */
type DialogReq = { kind: 'confirm'; msg: string; done: (v: boolean) => void } | { kind: 'text'; msg: string; ok?: string; danger?: boolean; done: (v: string | null) => void };
let dialogHost: ((r: DialogReq) => void) | null = null;
/** Ask for confirmation. Resolves false when cancelled. */
export const ask = (msg: string) => new Promise<boolean>((done) => (dialogHost ? dialogHost({ kind: 'confirm', msg, done }) : done(false)));
/** Ask for a short piece of text. Resolves null when cancelled. `ok` labels the confirm button (default "Create"). */
export const askText = (msg: string, o: { ok?: string; danger?: boolean } = {}) => new Promise<string | null>((done) => (dialogHost ? dialogHost({ kind: 'text', msg, ok: o.ok, danger: o.danger, done }) : done(null)));
export function DialogHost() {
  const [req, setReq] = useState<DialogReq | null>(null); const [val, setVal] = useState('');
  useEffect(() => { dialogHost = (r) => { setVal(''); setReq(r); }; return () => { dialogHost = null; }; }, []);
  if (!req) return null;
  const close = (ok: boolean) => { const r = req; setReq(null); if (r.kind === 'confirm') r.done(ok); else r.done(ok && val.trim() ? val.trim() : null); };
  const [title, ...rest] = req.msg.split('\n').filter((l) => l.trim()); const danger = req.kind === 'confirm' ? /^(delete|remove|stop|emergency|disconnect|discard)/i.test(req.msg) : !!req.danger;
  return (
    <Modal label={title} onClose={() => close(false)}>
      <h3>{title}</h3>{rest.length > 0 && <p className="muted" style={{ margin: 0 }}>{rest.join(' ')}</p>}
      {req.kind === 'text' && <input autoFocus aria-label={title} value={val} onChange={(e) => setVal(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && val.trim() && close(true)} />}
      <div className="modal-f"><Btn onClick={() => close(false)}>Cancel</Btn><Btn kind={danger ? 'danger' : 'primary'} disabled={req.kind === 'text' && !val.trim()} onClick={() => close(true)}>{req.kind === 'text' ? (req.ok ?? 'Create') : danger ? title.split(' ')[0].replace(/[^a-zA-Z]/g, '') : 'Continue'}</Btn></div>
    </Modal>
  );
}
