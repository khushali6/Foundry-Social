/**
 * The landing page's "team at work" demo: a scripted, simulated run for a fictional brand.
 *
 * Nothing here calls an AI model, a media provider or a posting service. One clock (seconds of demo time) drives
 * everything: panel elements carry `data-t="time:class time:class"` and get each class once the clock passes its
 * time, the team rail and the thread read the tables below, and the two sample cuts are silent MP4s made with FFmpeg.
 * Because every view is a pure function of the clock, seeking (the step tabs, Restart) is just setting the clock.
 */
const ws = document.getElementById('ws');
if (ws) {
  const $ = (s, r = ws) => r.querySelector(s); const $$ = (s, r = ws) => [...r.querySelectorAll(s)];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const STEPS = [0, 11, 23, 38, 52, 61]; const END = 72;
  const NAMES = ['Research', 'Ideas', 'Script', 'Production', 'Review', 'Publish'];
  const WHO = { mira: ['Mira', 0], noah: ['Noah', 1], ava: ['Ava', 2], leo: ['Leo', 3] };

  /** [time, agent, state, text]; state is work | wait | you | done | idle */
  const STATUS = [
    [0, 'mira', 'work', 'Reading your brief'], [1.2, 'mira', 'wait', 'Waiting for research'], [0.6, 'noah', 'work', 'Reading the brand’s site'],
    [3.6, 'noah', 'work', 'Checking Instagram and competitors'], [8.0, 'noah', 'work', 'Writing up findings'], [10.6, 'noah', 'done', 'Research done, sources kept'],
    [11.2, 'mira', 'work', 'Pitching 20 rough ideas'], [12.8, 'ava', 'work', 'Judging the ideas'], [13.2, 'mira', 'wait', 'Hearing the verdicts'],
    [14.4, 'noah', 'work', 'Checking ideas against evidence'], [16.0, 'noah', 'done', 'Evidence checked'], [18.6, 'ava', 'done', 'Idea chosen'],
    [19.8, 'mira', 'work', 'Writing hooks'], [23.0, 'mira', 'work', 'Writing script v1'], [24.0, 'ava', 'work', 'Reviewing v1'],
    [25.2, 'ava', 'wait', 'Sent v1 back'], [25.4, 'mira', 'work', 'Revising, round 1'], [28.2, 'ava', 'work', 'Reviewing v2'],
    [29.2, 'ava', 'wait', 'Sent v2 back'], [29.4, 'mira', 'work', 'Revising, round 2'], [30.6, 'noah', 'work', 'Quoting sources for v3'],
    [32.2, 'ava', 'work', 'Reviewing v3'], [33.0, 'noah', 'done', 'Every claim sourced'], [33.2, 'ava', 'done', 'v3 passed'],
    [33.2, 'mira', 'done', 'Script passed'], [34.6, 'mira', 'you', 'Waiting for your approval'], [36.4, 'mira', 'done', 'Plan approved by you'],
    [37.4, 'leo', 'work', 'Reading the approved plan'], [39.4, 'leo', 'work', 'Making 5 scenes · Higgsfield'], [42.6, 'leo', 'work', 'Voice-over · ElevenLabs'],
    [44.4, 'leo', 'work', 'Captions and edit · FFmpeg'], [47.0, 'leo', 'done', 'Cut 1 ready for review'], [47.4, 'mira', 'idle', 'Watching cut 1'],
    [51.6, 'ava', 'work', 'Checking cut 1'], [53.8, 'ava', 'wait', 'Sent scene 2 back'], [54.0, 'leo', 'work', 'Remaking scene 2'],
    [55.4, 'leo', 'done', 'Scene 2 replaced'], [55.8, 'ava', 'work', 'Re-checking cut 2'], [56.8, 'ava', 'done', 'Cut 2 passed'],
    [60.0, 'leo', 'work', 'Writing caption and hashtags'], [63.2, 'leo', 'you', 'Waiting for your OK to post'], [64.6, 'leo', 'work', 'Publishing (simulated)'],
    [66.2, 'leo', 'done', 'Published (simulated)'], [67.4, 'noah', 'work', 'Watching for results'], [69.6, 'mira', 'done', 'Brief done'],
  ].sort((a, b) => a[0] - b[0]);

  /** [time, who ('you' for the owner), tag, label, text]; tag picks the colour of the label */
  const THREAD = [
    [0.3, 'mira', '', '', 'New brief from you: a 20-second UGC Reel for Yuzu Morning on Instagram. Noah, what do we know?'],
    [1.4, 'noah', '', '', 'Reading lumen-and-leaf.vercel.app: home, the collection and the brewing process.'],
    [3.4, 'noah', 'fact', 'Fact', 'Three proof points, quoted: brewed cold for 14 hours, zero sugar, 10–12 calories a can.'],
    [5.0, 'noah', 'warn', 'Careful', 'The reviews on the site are labelled sample notes. We can’t use them as customer proof.'],
    [6.0, 'noah', 'warn', 'Careful', '@lumenandleaf is a placeholder handle, so there’s no feed to read. I won’t guess what they post.'],
    [7.6, 'noah', '', '', 'Both demo competitors lead with gut health. Nobody owns the afternoon.'],
    [8.6, 'noah', 'gap', 'Gap', 'No video anywhere. The pour and the sparkle are only described.'],
    [9.8, 'noah', 'guess', 'Assumption', 'Audience: office workers 22–40 who want a 3 PM drink that isn’t coffee. A guess, marked as one.'],
    [11.4, 'mira', '', '', 'Twenty rough ideas in, from those findings. Ava, judge them against the brand and the audience.'],
    [13.5, 'ava', 'rej', 'Rejected', '“Detox your afternoon”: a health claim, and the brand rules out “detox”.'],
    [15.0, 'noah', 'rej', 'Rejected', '“Kombucha taste test” puts a competitor in the hook. Keep the myth as one line instead.'],
    [16.5, 'ava', 'rej', 'Rejected', '“Unboxing the Mixed Box” is generic. Nothing in it only this brand could say.'],
    [18.5, 'ava', 'win', 'Chosen', '“The 3 PM reset”, 8.6: a moment the site already owns, and three proof points fit in 20 s.'],
    [20.0, 'mira', '', '', 'Agreed. Ten hooks for it, then a timed script.'],
    [21.6, 'noah', '', '', 'I’ll attach the source to every line you use.'],
    [23.4, 'mira', '', '', 'Script v1 is up.'],
    [25.0, 'ava', 'back', 'Sent back', 'v1 opens on “Tired of boring drinks?” Generic, and no product in the first 2 s. Round 1 of 3.'],
    [27.4, 'mira', '', '', 'v2 opens on the desk, with the can in frame.'],
    [29.0, 'ava', 'back', 'Sent back', 'v2 says “I swapped my 3 PM coffee for this.” That’s a customer result we have no proof of. Round 2 of 3.'],
    [31.4, 'mira', '', '', 'v3 talks to the viewer, and every claim is quoted from the site.'],
    [33.0, 'ava', 'pass', 'Passed', 'v3: hook in 2 s, product in beat 1, 47 words for 20 s, every claim sourced.'],
    [34.6, 'mira', '', '', 'The plan is ready for you: script, sources, scenes and the estimated cost.'],
    [36.4, 'you', 'ok', 'Approved', 'Approved this exact plan.'],
    [38.4, 'leo', '', '', 'Starting from your Yuzu Morning photo. It’s the reference for every scene.'],
    [39.8, 'leo', '', '', 'Higgsfield is turning the photo into 5 scenes, image to video.'],
    [42.8, 'leo', '', '', 'ElevenLabs is reading the whole script: 19.6 s, nothing cut.'],
    [44.6, 'leo', '', '', 'Captions come from the script. FFmpeg puts it together at 1080×1920, free.'],
    [47.2, 'leo', '', '', 'Cut 1 is ready. Ava, it’s yours.'],
    [49.0, 'mira', '', '', 'The hook lands in the first second. Nice.'],
    [52.4, 'ava', '', '', 'Checking cut 1 frame by frame against the script, the site and the product photo.'],
    [53.8, 'ava', 'back', 'Sent back', 'Scene 2 pours from a white Jasmine Dusk can. This Reel is Yuzu Morning. Leo, scene 2 only.'],
    [55.4, 'leo', '', '', 'Remade scene 2 from the Yuzu Morning photo. The other four scenes are kept, not paid for again.'],
    [56.8, 'ava', 'pass', 'Passed', 'Cut 2: the right can in every scene, captions clear of the label, claims match the site.'],
    [58.6, 'mira', '', '', 'Good catch. Leo, prepare the post.'],
    [61.4, 'leo', '', '', 'Caption, five hashtags and a Thursday 3 PM slot, to match the idea.'],
    [63.2, 'leo', '', '', 'Needs your OK: the exact caption, account and time.'],
    [64.6, 'you', 'ok', 'Approved', 'Approved the post.'],
    [66.2, 'leo', 'pub', 'Published', 'Simulated here. In a real run it goes out through Zernio and the live link appears in the app.'],
    [68.0, 'noah', '', '', 'I’ll collect its results once they come in, so the next brief learns from them.'],
    [69.6, 'mira', '', '', 'One brief, one Reel. The next one starts from what this one teaches us.'],
  ];

  /** on-screen lines of the sample cut, in video seconds (the approved script's "on screen" column) */
  const CAPS = [[0, 3, '3 PM. Not another coffee.'], [3, 8, 'White tea, yuzu, 14-hour cold brew'], [8, 13, 'Zero sugar · 12 calories'], [13, 17, 'Not kombucha. Just tea and time.'], [17, 20, 'The Mixed Box · on our site']];

  const timed = $$('[data-t]').map((el) => ({ el, cues: el.dataset.t.trim().split(/\s+/).map((c) => { const [t, cls] = c.split(':'); return [Number(t), cls]; }) }));
  const counts = $$('[data-count]').map((el) => { const [t, n] = el.dataset.count.split(':').map(Number); return { el, t, n }; });
  const panels = $$('.pn'); const tabs = $$('#wsSteps button'); const feed = $('#wsFeed');
  const team = Object.fromEntries($$('#wsTeam li').map((li) => [li.dataset.agent, { li, em: $('em', li) }]));
  const phones = $$('video').map((v) => ({ v, cap: v.parentElement.querySelector('.cap'), panel: v.closest('.pn'), gate: v.closest('[data-t]') ?? v }));
  const playBtn = $('#wsPlay'), speedBtn = $('#wsSpeed');

  let t = 0, playing = false, inView = false, speed = 1, raf = 0, last = 0, shown = 0, typing = null;
  const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const stepAt = (x) => { let i = 0; STEPS.forEach((s, j) => { if (x >= s) i = j; }); return i; };

  function msgEl([, who, tag, label, text]) {
    const li = document.createElement('li'); li.className = `msg${who === 'you' ? ' me' : ''}`;
    const face = who === 'you' ? '<span class="you" aria-hidden="true">You</span>' : `<span class="av" style="--i:${WHO[who][1]}" aria-hidden="true"></span>`;
    const name = who === 'you' ? 'You' : WHO[who][0];
    li.innerHTML = `${face}<p class="bub${tag ? ` t-${tag}` : ''}"><b>${name}${label ? `<i>${label}</i>` : ''}</b></p>`;
    li.querySelector('.bub').append(text); // text, never markup
    return li;
  }

  let lastStep = -1;
  function render() {
    const step = stepAt(t);
    if (step !== lastStep) { // keep the current tab in view when the tabs scroll sideways (phones), without moving the page
      lastStep = step; const bar = tabs[0].closest('ol'); const tab = tabs[step].parentElement;
      if (bar.scrollWidth > bar.clientWidth) bar.scrollTo({ left: Math.max(0, tab.offsetLeft - 8), behavior: reduced ? 'auto' : 'smooth' });
    }
    panels.forEach((p, i) => { const on = i === step; p.classList.toggle('cur', on); p.setAttribute('aria-hidden', String(!on)); p.inert = !on; });
    tabs.forEach((b, i) => {
      const a = STEPS[i], z = STEPS[i + 1] ?? END;
      b.style.setProperty('--p', String(Math.max(0, Math.min(1, (t - a) / (z - a)))));
      b.classList.toggle('past', t >= z); if (i === step) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
    });
    for (const { el, cues } of timed) {
      const want = new Set(cues.filter(([at]) => t >= at).map(([, c]) => c));
      for (const [, c] of cues) el.classList.toggle(c, want.has(c));
    }
    for (const c of counts) c.el.textContent = String(Math.round(Math.max(0, Math.min(1, (t - c.t) / 1.6)) * c.n));
    for (const id of Object.keys(team)) {
      let s = ['idle', id === 'mira' ? 'Waiting for your brief' : 'Waiting']; for (const r of STATUS) if (r[1] === id && r[0] <= t) s = [r[2], r[3]];
      const { li, em } = team[id]; if (em.textContent !== s[1]) em.textContent = s[1]; em.dataset.state = s[0]; li.classList.toggle('busy', s[0] === 'work' || s[0] === 'you');
    }
    // the thread: rebuilt when the clock goes back, appended when it moves on; a "thinking" row shows who speaks next
    const due = THREAD.filter((m) => m[0] <= t).length;
    if (due < shown) { feed.replaceChildren(); shown = 0; typing = null; }
    const next = THREAD[due]; const think = next && next[1] !== 'you' && next[0] - t < 0.9 && playing ? due : -1;
    if (typing && (typing.dataset.for !== String(think) || shown < due)) { typing.remove(); typing = null; }
    while (shown < due) feed.append(msgEl(THREAD[shown++]));
    if (think >= 0 && !typing) {
      typing = document.createElement('li'); typing.className = 'msg typing'; typing.dataset.for = String(think); typing.setAttribute('aria-hidden', 'true');
      typing.innerHTML = `<span class="av" style="--i:${WHO[next[1]][1]}"></span><p class="bub">${WHO[next[1]][0]} is thinking<span class="dots"><i></i><i></i><i></i></span></p>`;
      feed.append(typing);
    }
    while (feed.children.length > 14) feed.firstElementChild.remove();
    // the sample cuts play only while their panel is up, the clock runs and the page is on screen
    for (const p of phones) {
      const live = playing && inView && !reduced && p.panel.classList.contains('cur') && p.gate.classList.contains('on');
      if (live && !p.v.src) { p.v.src = p.v.dataset.src; }
      if (live && p.v.paused) p.v.play().catch(() => {}); else if (!live && !p.v.paused) p.v.pause();
      if (p.cap) { const vt = p.v.currentTime || 0; const line = (p.v.src && p.gate.classList.contains('on') ? CAPS.find(([a, z]) => vt >= a && vt < z) : null)?.[2] ?? ''; if (p.cap.dataset.line !== line) { p.cap.dataset.line = line; p.cap.innerHTML = ''; if (line) { const s = document.createElement('span'); s.textContent = line; p.cap.append(s); } } }
    }
    $('#wsNow').textContent = t >= END ? 'Done · six steps, two approvals from you' : `Step ${step + 1} of 6 · ${NAMES[step]}`;
    $('#wsClock').textContent = `${fmt(Math.min(t, END))} / ${fmt(END)}`;
    playBtn.setAttribute('aria-pressed', String(playing)); playBtn.setAttribute('aria-label', playing ? 'Pause the demo' : t >= END ? 'Replay the demo' : 'Play the demo');
  }

  function frame(now) {
    raf = 0; if (!playing || !inView) { render(); return; }
    const dt = Math.min(0.1, (now - last) / 1000); last = now; t += dt * speed;
    if (t >= END) { t = END; playing = false; }
    render(); if (playing) raf = requestAnimationFrame(frame);
  }
  function kick() { if (!raf && playing && inView) { last = performance.now(); raf = requestAnimationFrame(frame); } else render(); }
  function seek(x, play = playing) { t = Math.max(0, Math.min(END, x)); playing = play && t < END; render(); kick(); }

  playBtn.addEventListener('click', () => { if (t >= END) seek(0, true); else { playing = !playing; kick(); } });
  $('#wsRestart').addEventListener('click', () => seek(0, true));
  speedBtn.addEventListener('click', () => { speed = speed === 1 ? 2 : 1; speedBtn.textContent = `${speed}×`; speedBtn.setAttribute('aria-label', `Playback speed, ${speed} times`); });
  // a tab jumps to the start of its step; with reduced motion it shows the step as it ends instead
  tabs.forEach((b, i) => b.addEventListener('click', () => seek(reduced ? (STEPS[i + 1] ?? END) - 0.01 : STEPS[i] + 0.01, !reduced)));

  // plays on its own the first time it is on screen, pauses off screen; reduced motion starts on the finished run, paused
  let started = false;
  new IntersectionObserver((es) => es.forEach((e) => {
    inView = e.isIntersecting;
    if (inView && !started) { started = true; if (!reduced) playing = true; }
    kick();
  }), { threshold: 0.3 }).observe(ws);
  document.addEventListener('visibilitychange', () => { inView = !document.hidden && ws.getBoundingClientRect().bottom > 0 && ws.getBoundingClientRect().top < innerHeight; kick(); });
  if (reduced) t = END;
  render();
}
