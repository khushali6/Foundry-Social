/**
 * The landing page's "team at work" demo: a scripted, simulated run for a fictional brand.
 *
 * Nothing here calls an AI model, a media provider or a posting service. One clock (seconds of demo time) drives
 * everything: panel elements carry `data-t="time:class time:class"` and get each class once the clock passes its
 * time, and the team rail and the thread read the tables below. The final video is a sample clip supplied for the demo;
 * it plays muted unless the visitor turns the sound on.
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
    [37.4, 'leo', 'work', 'Reading the approved plan'], [39.4, 'leo', 'work', 'Making 2 shots · Higgsfield'], [42.6, 'leo', 'work', 'Voice-over · ElevenLabs'],
    [45.4, 'leo', 'work', 'Edit · FFmpeg'], [47.0, 'leo', 'done', 'Take 1 ready for review'], [47.4, 'mira', 'idle', 'Watching take 1'],
    [51.6, 'ava', 'work', 'Checking take 1'], [53.8, 'ava', 'wait', 'Sent the last shot back'], [54.0, 'leo', 'work', 'Remaking the last shot'],
    [55.4, 'leo', 'done', 'Last shot replaced'], [55.8, 'ava', 'work', 'Re-checking take 2'], [56.8, 'ava', 'done', 'Take 2 passed'],
    [57.0, 'mira', 'done', 'Take 2 approved by Ava'], [60.0, 'leo', 'work', 'Writing caption and hashtags'], [61.8, 'ava', 'work', 'Checking the caption'], [62.2, 'ava', 'wait', 'Sent the caption back'], [62.2, 'leo', 'work', 'Rewriting the caption'], [63.0, 'ava', 'done', 'Caption passed'],
    [63.6, 'leo', 'you', 'Waiting for your OK to post'], [64.8, 'leo', 'work', 'Publishing (simulated)'],
    [66.2, 'leo', 'done', 'Published (simulated)'], [67.4, 'noah', 'work', 'Watching for results'], [69.6, 'mira', 'done', 'Brief done'],
  ].sort((a, b) => a[0] - b[0]);

  /** [time, who ('you' for the owner), tag, label, text]; tag picks the colour of the label */
  const THREAD = [
    [0.3, 'mira', '', '', 'New brief from you: a 10-second UGC Reel for Yuzu Morning on Instagram. Noah, what do we know?'],
    [1.4, 'noah', '', '', 'Reading lumen-and-leaf.vercel.app: home, the collection and the brewing process.'],
    [3.4, 'noah', 'fact', 'Fact', 'Three proof points, quoted: brewed cold for 14 hours, zero sugar, 10–12 calories a can.'],
    [5.0, 'noah', 'warn', 'Careful', 'The reviews on the site are labelled sample notes. We can’t use them as customer proof.'],
    [6.0, 'noah', 'warn', 'Careful', '@lumenandleaf is a placeholder handle, so there’s no feed to read. I won’t guess what they post.'],
    [7.6, 'noah', '', '', 'Both demo competitors lead with gut health. Nobody shows what it’s like to drink it.'],
    [8.6, 'noah', 'gap', 'Gap', 'No video anywhere. The pour and the sparkle are only described.'],
    [9.8, 'noah', 'guess', 'Assumption', 'Audience: adults 22–40 who want something worth pouring that isn’t sugar or alcohol. A guess, marked as one.'],
    [11.4, 'mira', '', '', 'Twenty rough ideas in, from those findings. Ava, judge them against the brand and the audience.'],
    [13.5, 'ava', 'rej', 'Rejected', '“Detox your afternoon”: a health claim, and the brand rules out “detox”.'],
    [15.0, 'noah', 'rej', 'Rejected', '“Kombucha taste test” puts a competitor in the hook. Keep the myth as one line instead.'],
    [16.5, 'ava', 'rej', 'Rejected', '“Unboxing the Mixed Box” is generic. Nothing in it only this brand could say.'],
    [18.5, 'ava', 'win', 'Chosen', '“The double take”, 8.6: the glass makes people curious, the can gives the answer, and it fits in 10 s.'],
    [20.0, 'mira', '', '', 'Agreed. Ten hooks for it, then a timed script.'],
    [21.6, 'noah', '', '', 'I’ll attach the source to every fact you use.'],
    [23.4, 'mira', '', '', 'Script v1 is up.'],
    [25.0, 'ava', 'back', 'Sent back', 'v1 opens on “Tired of boring drinks?” Generic, and no product in the first 2 s. Round 1 of 3.'],
    [27.4, 'mira', '', '', 'v2 opens on the glass, and she answers him.'],
    [29.0, 'ava', 'back', 'Sent back', 'v2 has her call it “the healthy swap for wine”. That’s a health claim, and the brand rules them out. Round 2 of 3.'],
    [31.4, 'mira', '', '', 'v3 lets the can do the talking. The facts go in the caption, quoted from the site.'],
    [33.0, 'ava', 'pass', 'Passed', 'v3: the drink in the first second, the can by 0:07, 10 s, nothing we can’t back up.'],
    [34.6, 'mira', '', '', 'The plan is ready for you: script, sources, shots and the estimated cost.'],
    [36.4, 'you', 'ok', 'Approved', 'Approved this exact plan.'],
    [38.4, 'leo', '', '', 'Starting from your Yuzu Morning photo. The can in the last shot has to match it.'],
    [39.8, 'leo', '', '', 'Higgsfield is making 2 shots: the sip and the reveal.'],
    [42.8, 'leo', '', '', 'ElevenLabs: his line and her answer, two voices.'],
    [45.4, 'leo', '', '', 'FFmpeg puts it together: 9:16, 10.0 s, free.'],
    [47.2, 'leo', '', '', 'Take 1 is ready. Ava, it’s yours.'],
    [49.0, 'mira', '', '', 'His face when he sips is the hook. Nice.'],
    [52.4, 'ava', '', '', 'Checking take 1 frame by frame against the script and the product photo.'],
    [53.8, 'ava', 'back', 'Sent back', 'Take 1 ends on his face. The can never shows, so nobody learns what he’s drinking. Leo, the last shot only.'],
    [55.4, 'leo', '', '', 'Remade the last shot: she holds up the can, label to camera. The first shot is kept, not paid for again.'],
    [56.8, 'ava', 'pass', 'Passed', 'Take 2: the Yuzu Morning can on screen from 0:07, the right product, 10.0 s.'],
    [57.8, 'ava', 'warn', 'Note', 'Not a rejection: the stemmed glass reads as a cocktail until the can shows. That’s the joke, and the can answers it.'],
    [58.8, 'mira', '', '', 'Good catch. Leo, prepare the post.'],
    [61.4, 'leo', '', '', 'Caption, five hashtags and a Friday 7 PM slot, to match the evening scene.'],
    [62.2, 'ava', 'back', 'Sent back', 'The caption calls it “the healthy swap”. Same health claim as script v2. Facts from the site only.'],
    [62.9, 'leo', '', '', 'Rewritten: “Looks like a spritz. It’s tea.” Then 14 hours, zero sugar, 12 calories, all quoted.'],
    [63.6, 'leo', '', '', 'Needs your OK: the exact caption, account and time.'],
    [64.8, 'you', 'ok', 'Approved', 'Approved the post.'],
    [66.2, 'leo', 'pub', 'Published', 'Simulated here. In a real run it goes out through Zernio and the live link appears in the app.'],
    [68.0, 'noah', '', '', 'I’ll collect its results once they come in, so the next brief learns from them.'],
    [69.6, 'mira', '', '', 'One brief, one Reel. The next one starts from what this one teaches us.'],
  ];


  const timed = $$('[data-t]').map((el) => ({ el, cues: el.dataset.t.trim().split(/\s+/).map((c) => { const [t, cls] = c.split(':'); return [Number(t), cls]; }) }));
  const counts = $$('[data-count]').map((el) => { const [t, n] = el.dataset.count.split(':').map(Number); return { el, t, n }; });
  const panels = $$('.pn'); const tabs = $$('#wsSteps button'); const feed = $('#wsFeed');
  const team = Object.fromEntries($$('#wsTeam li').map((li) => [li.dataset.agent, { li, em: $('em', li) }]));
  const phones = $$('video').map((v) => ({ v, btn: v.parentElement.querySelector('.snd'), panel: v.closest('.pn'), gate: v.closest('[data-t]') ?? v, asked: false }));
  const playBtn = $('#wsPlay'), speedBtn = $('#wsSpeed');

  let sound = false; // the visitor's choice, shared by every video in the demo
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
    // a video plays while its panel is up, the run is playing and the page is on screen, or once the visitor asked for sound
    for (const p of phones) {
      const shown = inView && p.panel.classList.contains('cur') && p.gate.classList.contains('on');
      const live = shown && ((playing && !reduced) || p.asked);
      if (live && !p.v.src) p.v.src = p.v.dataset.src;
      p.v.muted = !sound;
      if (live && p.v.paused) p.v.play().catch(() => {}); else if (!live && !p.v.paused) p.v.pause();
      if (p.btn) { p.btn.setAttribute('aria-pressed', String(sound)); p.btn.textContent = sound ? 'Sound off' : 'Sound on'; }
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

  for (const p of phones) p.btn?.addEventListener('click', () => {
    sound = !sound; if (!sound) phones.forEach((q) => { q.asked = false; }); else p.asked = true; const on = sound;
    if (on && !p.v.src) p.v.src = p.v.dataset.src;
    if (on) { p.v.muted = false; p.v.play().catch(() => {}); }
    render();
  });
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
