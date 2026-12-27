import { useEffect, useRef, useState } from 'react';

// The same slow nature video as the landing page (public/site), behind the whole app, under a cream veil.
// The still shows until the video plays; with reduced motion only the still is shown. Paused while the tab is hidden.
const CDN = 'https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/';
const VIDEO = `${CDN}hf_20261022_054532_4648c53b-8840-4872-b054-016a86833f5c.mp4`;
const STILL = `${CDN}hf_20261021_093821_db49f268-cd69-4ac0-b92b-e0b8a7062322.png`;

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
