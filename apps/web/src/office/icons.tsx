import type { ReactNode } from 'react';
import type { AgentDto, AgentStatus } from '@foundry/shared';

/** Small inline SVG glyphs used by the in-scene labels, speech-bubble icons and the HUD. */
const S = (children: ReactNode, vb = 24) => <svg viewBox={`0 0 ${vb} ${vb}`} width="1em" height="1em" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{children}</svg>;
export const Icon: Record<string, () => JSX.Element> = {
  sparkle: () => <svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden><path d="M12 1.5l2.6 7.3 7.4 2.7-7.4 2.7L12 21.5l-2.6-7.3L2 11.5l7.4-2.7z" fill="currentColor" /></svg>,
  doc: () => S(<><path d="M7 3h7l4 4v14H7z" fill="currentColor" fillOpacity=".25" /><path d="M10 12h5M10 16h5" /></>),
  palette: () => <svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden><circle cx="12" cy="12" r="10" fill="currentColor" /><circle cx="8.5" cy="10" r="1.4" fill="#2a1f00" /><circle cx="15.5" cy="10" r="1.4" fill="#2a1f00" /><path d="M7.5 15c1.2 2 7.8 2 9 0" stroke="#2a1f00" strokeWidth="1.8" fill="none" strokeLinecap="round" /></svg>,
  gear: () => S(<><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1" /></>),
  shield: () => S(<><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" fill="currentColor" fillOpacity=".25" /><path d="M8.5 12l2.5 2.5L16 9.5" /></>),
  bars: () => <svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden><rect x="3" y="12" width="5" height="9" rx="1" fill="currentColor" /><rect x="10" y="7" width="5" height="14" rx="1" fill="currentColor" /><rect x="17" y="3" width="5" height="18" rx="1" fill="currentColor" /></svg>,
  person: () => S(<><circle cx="12" cy="8" r="4" /><path d="M4 21c1-4 4-6 8-6s7 2 8 6" /></>),
  chart: () => S(<><path d="M4 20V10M10 20V4M16 20v-8M22 20H2" strokeWidth="3" /></>),
  pencil: () => S(<><path d="M4 20l1-5L16 4l4 4L9 19z" fill="currentColor" fillOpacity=".3" /><path d="M14 6l4 4" /></>),
  image: () => S(<><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="M4 18l5-5 4 4 3-3 4 4" /></>),
  check: () => S(<path d="M4 12l5 5L20 6" strokeWidth="3" />),
  search: () => S(<><circle cx="10" cy="10" r="6" /><path d="M15 15l6 6" strokeWidth="3" /></>),
  rocket: () => S(<><path d="M5 19c0-3 1-5 3-7l5-5c3-3 6-3 7-3 0 1 0 4-3 7l-5 5c-2 2-4 3-7 3z" fill="currentColor" fillOpacity=".3" /><circle cx="15" cy="9" r="1.6" /><path d="M5 19l-1 3 3-1" /></>),
  chat: () => S(<><path d="M4 5h16v11H10l-5 4v-4H4z" fill="currentColor" fillOpacity=".25" /><path d="M8 9h8M8 12h5" /></>),
  hand: () => S(<><path d="M8 13V6a1.5 1.5 0 013 0v5M11 11V4.5a1.5 1.5 0 013 0V11M14 11V6a1.5 1.5 0 013 0v8c0 4-2 7-6 7-3 0-5-2-6-5l-1-4a1.5 1.5 0 012.5-1z" /></>),
  alert: () => S(<><path d="M12 3l10 18H2z" fill="currentColor" fillOpacity=".25" /><path d="M12 10v5M12 18v.5" strokeWidth="3" /></>),
  party: () => S(<><path d="M3 21l5-14 9 9z" fill="currentColor" fillOpacity=".3" /><path d="M14 5v2M19 9h2M17 3l1 1M20 14l1 1" /></>),
  dots: () => <svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden><circle cx="5" cy="12" r="2.4" fill="currentColor" /><circle cx="12" cy="12" r="2.4" fill="currentColor" /><circle cx="19" cy="12" r="2.4" fill="currentColor" /></svg>,
  pause: () => S(<><path d="M8 5v14M16 5v14" strokeWidth="3" /></>),
  target: () => S(<><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1.5" fill="currentColor" /></>),
};
const BADGE: Record<string, { icon: string; color: string }> = {
  mira: { icon: 'sparkle', color: '#a78bfa' }, noah: { icon: 'doc', color: '#34d399' }, bobo: { icon: 'palette', color: '#facc15' },
  ava: { icon: 'gear', color: '#2dd4bf' }, nia: { icon: 'shield', color: '#f472b6' }, leo: { icon: 'bars', color: '#3b82f6' },
};
export const badgeFor = (a: AgentDto) => BADGE[a.id] ?? { icon: 'person', color: a.appearance.accent };
export const WORK_ICON: Record<string, string> = { mira: 'chart', noah: 'pencil', bobo: 'image', ava: 'check', nia: 'search', leo: 'rocket' };
/** The speech-bubble glyph for what the agent is really doing right now (derived from backend status only; idle shows none). */
export function statusIcon(agent: AgentDto, status: AgentStatus): string | null {
  switch (status) {
    case 'idle': return null;
    case 'working': return WORK_ICON[agent.id] ?? 'pencil';
    case 'thinking': return agent.id === 'mira' ? 'chart' : 'dots';
    case 'reading': return 'search';
    case 'talking': case 'listening': case 'collaborating': return 'chat';
    case 'presenting': return agent.id === 'leo' ? 'rocket' : 'check';
    case 'waiting_approval': return 'hand';
    case 'blocked': case 'error': return 'alert';
    case 'celebrating': return 'party';
    case 'paused': return 'pause';
  }
}
