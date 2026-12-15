/** One icon set for the whole product: 24×24 grid, 1.6 stroke, currentColor. */
const P: Record<string, JSX.Element> = {
  home: <><path d="M3.5 11L12 4l8.5 7" /><path d="M5.5 9.5V20h13V9.5" /><path d="M10 20v-5.5h4V20" /></>,
  flag: <path d="M5 21V4M5 4h11l-2 4 2 4H5" />,
  missions: <><rect x="3.5" y="3.5" width="6" height="6" rx="1.5" /><rect x="14.5" y="14.5" width="6" height="6" rx="1.5" /><path d="M9.5 6.5h4a2 2 0 012 2v6" /></>,
  check: <><circle cx="12" cy="12" r="8.5" /><path d="M8.5 12.2l2.4 2.4 4.6-5" /></>,
  brand: <><path d="M4 7.5L12 3.5l8 4v9l-8 4-8-4z" /><path d="M4 7.5l8 4 8-4M12 11.5v9" /></>,
  intel: <><path d="M12 3.5a5.8 5.8 0 013.6 10.4c-.8.7-1.1 1.4-1.1 2.1h-5c0-.7-.3-1.4-1.1-2.1A5.8 5.8 0 0112 3.5z" /><path d="M9.8 19h4.4M10.6 21.2h2.8" /></>,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.2-4.2" /></>,
  graph: <><circle cx="6" cy="6.5" r="2.4" /><circle cx="18" cy="8" r="2.4" /><circle cx="9" cy="18" r="2.4" /><path d="M8.2 7l7.4.8M7 8.7l1.5 6.9M16.6 10l-5.7 6.2" /></>,
  target: <><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r=".8" fill="currentColor" /></>,
  audience: <><circle cx="12" cy="8.5" r="3.2" /><path d="M5.5 20c.8-3.5 3.3-5.3 6.5-5.3s5.7 1.8 6.5 5.3" /><circle cx="4.8" cy="10.5" r="1.9" /><circle cx="19.2" cy="10.5" r="1.9" /></>,
  at: <><circle cx="12" cy="12" r="3.6" /><path d="M15.6 12v1.4a2.6 2.6 0 005.1 0V12a8.7 8.7 0 10-3.5 7" /></>,
  grid: <><rect x="3.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="13.5" width="7" height="7" rx="1.5" /></>,
  film: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M10 9.5v5l4.5-2.5z" /></>,
  bulb: <path d="M9 17.5h6M10 20.5h4M12 3.5a6 6 0 00-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0012 3.5z" />,
  pen: <><path d="M4 20l4-1 10.5-10.5a2.1 2.1 0 00-3-3L5 16z" /><path d="M14 6.5l3 3" /></>,
  cal: <><rect x="3.5" y="5" width="17" height="15" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
  trend: <><path d="M4 17l5.5-5.5 3.5 3.5L20 8" /><path d="M15 8h5v5" /></>,
  doc: <><path d="M6 3.5h8l4 4V20.5H6z" /><path d="M14 3.5v4h4M9 12.5h6M9 16h6" /></>,
  agents: <><circle cx="9" cy="8.5" r="3.5" /><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5" /><path d="M16 5a3.5 3.5 0 010 7M18 14.8c2 .7 3.2 2.4 3.5 5" /></>,
  lab: <><path d="M9 3.5h6M10 3.5v6L4.5 19a1.5 1.5 0 001.3 2.2h12.4a1.5 1.5 0 001.3-2.2L14 9.5v-6" /><path d="M7.5 15h9" /></>,
  eval: <><path d="M4 4.5h16v15H4z" /><path d="M8 12.2l3 3 5-6" /></>,
  trace: <><path d="M3 6h10M3 12h14M3 18h8" /><circle cx="17" cy="6" r="1.8" /><circle cx="21" cy="12" r="1.5" /><circle cx="14" cy="18" r="1.8" /></>,
  up: <><path d="M4 17l6-6 4 4 6-8" /><path d="M15 7h5v5" /></>,
  mem: <><ellipse cx="12" cy="6" rx="8" ry="3" /><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" /></>,
  skill: <path d="M12 3.5l2.6 5.5 6 .8-4.4 4.2 1.1 6L12 17l-5.3 3 1.1-6L3.4 9.8l6-.8z" />,
  pulse: <path d="M3 12h4l3-8 4 16 3-8h4" />,
  plug: <><path d="M9 3v5M15 3v5M6.5 8h11v3.5a5.5 5.5 0 01-11 0z" /><path d="M12 17v4" /></>,
  gear: <><circle cx="12" cy="12" r="3" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1" /></>,
  bell: <><path d="M6 16.5V11a6 6 0 1112 0v5.5l1.5 2h-15z" /><path d="M10 20.5a2 2 0 004 0" /></>,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  chev: <path d="M9 6l6 6-6 6" />, chevl: <path d="M15 6l-6 6 6 6" />,
  x: <path d="M6 6l12 12M18 6L6 18" />,
  plus: <path d="M12 5v14M5 12h14" />,
  play: <path d="M7 5l12 7-12 7z" />, pause: <><path d="M8 5v14M16 5v14" /></>, stop: <rect x="6" y="6" width="12" height="12" rx="1.5" />,
  zoomin: <><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.2-4.2M11 8v6M8 11h6" /></>, zoomout: <><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.2-4.2M8 11h6" /></>,
  reset: <><path d="M4 12a8 8 0 108-8H8" /><path d="M8 1.5L4 4.5 8 8" /></>,
  focus: <><circle cx="12" cy="12" r="3" /><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" /></>,
  tag: <><path d="M4 4h8l8 8-8 8-8-8z" /><circle cx="8.5" cy="8.5" r="1.2" /></>,
  user: <><circle cx="12" cy="8.5" r="3.5" /><path d="M5 20c.8-3.6 3.5-5.5 7-5.5s6.2 1.9 7 5.5" /></>,
  sound: <><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" /><path d="M15.5 9a4 4 0 010 6M18 6.5a7.5 7.5 0 010 11" /></>,
  mute: <><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" /><path d="M16 9.5l5 5M21 9.5l-5 5" /></>,
  power: <><path d="M12 3v8" /><path d="M7 6.2a7.5 7.5 0 1010 0" /></>,
  download: <><path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 20h14" /></>,
  filter: <path d="M4 5h16l-6 7.5V19l-4-2v-4.5z" />,
  link: <><path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1" /></>,
  warn: <><path d="M12 4L2.5 20h19z" /><path d="M12 10v4.5M12 17.2v.3" /></>,
  info: <><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5M12 8v.3" /></>,
};
export function I({ n, size = 18, className }: { n: keyof typeof P | string; size?: number; className?: string }) {
  return <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">{P[n] ?? P.info}</svg>;
}
/** Logo mark: the starburst glyph in white on a Royal Signal rounded square. */
export const Logo = ({ size = 28 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden focusable="false">
    <rect width="100" height="100" rx="26" fill="#145aff" />
    <g fill="#ffffff" transform="translate(22 22) scale(0.56)">
    <path d="M 45.13 1.28 L 54.87 1.28 L 54.87 42.42 L 45.13 38.09 Z" /><path d="M 79.47 12.10 L 87.90 20.53 L 58.80 49.62 L 53.45 38.13 Z" /><path d="M 98.72 45.13 L 98.72 54.87 L 57.58 54.87 L 61.91 45.13 Z" /><path d="M 87.90 79.47 L 79.47 87.90 L 50.38 58.80 L 61.87 53.45 Z" />
    <path d="M 54.87 98.72 L 45.13 98.72 L 45.13 57.58 L 54.87 61.91 Z" /><path d="M 20.53 87.90 L 12.10 79.47 L 41.20 50.38 L 46.55 61.87 Z" /><path d="M 1.28 54.87 L 1.28 45.13 L 42.42 45.13 L 38.09 54.87 Z" /><path d="M 12.10 20.53 L 20.53 12.10 L 49.62 41.20 L 38.13 46.55 Z" /></g>
  </svg>
);
