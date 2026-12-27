import { useEffect, useRef, useState } from 'react';

// The looping sky (public/site/assets/bg), the same as the landing page, behind the whole app.
// The still shows until the video plays; with reduced motion only the still is shown. Paused while the tab is hidden.
const VIDEO = '/site/assets/bg/sky.mp4';
const STILL = '/site/assets/bg/sky.webp';

export function Backdrop() {
  const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [playing, setPlaying] = useState(false);
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = ref.current; if (!v) return;
    const onVis = () => { if (document.hidden) v.pause(); else v.play().catch(() => undefined); };
    document.addEventListener('visibilitychange', onVis); v.play().catch(() => undefined);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);
  return (
    <div className="backdrop" aria-hidden="true">
      {!reduce && <video ref={ref} src={VIDEO} poster={STILL} autoPlay muted loop playsInline preload="auto" onPlaying={() => setPlaying(true)} />}
      <img src={STILL} alt="" style={{ opacity: playing ? 0 : 1 }} />
    </div>
  );
}
