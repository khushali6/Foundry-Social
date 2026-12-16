/**
 * Proof: a web page lying flat, as Brand X-Ray reads it. A browser bar with
 * three dots, a heavy title block, uneven lines of copy and a button. The line
 * under the pointer lifts off the page as evidence, leaving a dashed slot where
 * it sat; its neighbours rise less, staggered outwards. At rest one line is
 * already lifted and bright: the quote that was found. The slider is the lift.
 */
const {
  Cam, clamp, facing, fit, poly, proj, ringAt, rings, prism, seg, unproj,
  tdone, tset, tval, tween, disposer, mk, place, pointer, put, reflect, register, solid,
} = HL;

const PW = 124, PH = 100, PR = 7, PB = 2, TOP = 3;
// the parts that lift: [x0, y0, x1, y1, corner, thickness, name]
const ROWS = [
  [10, 19, 74, 29, 3, 4, "title"],
  [10, 35, 110, 40, 2.5, 2.4, "line 1"],
  [10, 45, 96, 50, 2.5, 2.4, "line 2"],
  [10, 55, 104, 60, 2.5, 2.4, "line 3"],
  [10, 65, 66, 70, 2.5, 2.4, "line 4"],
  [10, 78, 46, 89, 5, 3.4, "button"],
];
const REST_ROW = 2, REST_K = 0.55, NEAR = [1, 0.3, 0.1];

function mount({ stage, svg, read }, value) {
  const bag = disposer();
  let lift = value;

  // fitted to the page with a line at the slider's highest lift, so no pose leaves the frame
  const C = Cam(45, 0.5, 1.9);
  fit(C, [[0, 0, 0], [PW, PH, -10], [PW, 0, 0], [0, PH, 0], [10, 19, TOP + 4 + 30], [110, 35, TOP + 2.4 + 30]], 200, 166);
  const P = proj(C), front = facing(C);

  const g = mk("g", {}, svg);
  const [ring, inner] = rings(0, 0, PW, PH, PR, PB);
  reflect(svg, g, P, front, ring, 0, 14);
  put(solid(g), prism(P, front, ring, inner, 0, TOP));

  // the browser bar: a rule across the top of the page and three dots
  mk("path", { d: seg(P(PB + 2, 12, TOP), P(PW - PB - 2, 12, TOP)), class: "nf lo" }, g);
  [7, 12, 17].forEach((x) => { const d = mk("circle", { r: 1.3, class: "dot off" }, g); place(d, P(x, 6.5, TOP)); });

  // the rows, far to near; each has a dashed slot on the page, painted before its own solid
  const rows = ROWS.map(([x0, y0, x1, y1, r, th, name], i) => {
    const [rr, ri] = rings(x0, y0, x1, y1, r, Math.min(0.8, (y1 - y0) / 2 - 0.4));
    const grp = mk("g", {}, g);
    const slot = mk("path", { class: "dash nf" }, grp);
    const s = solid(grp);
    const rest = i === REST_ROW ? lift * REST_K : 0;
    return { rr, ri, th, name, slot, s, z: tween(rest), last: -1, y: (y0 + y1) / 2 };
  });

  function draw(row, z) {
    if (Math.abs(z - row.last) < 0.01) return;
    row.last = z;
    put(row.s, prism(P, front, row.rr, row.ri, TOP + z, TOP + z + row.th));
    row.slot.setAttribute("d", z > 0.6 ? poly(ringAt(P, row.rr, TOP)) : "");
  }

  const B = register(stage, (_dt, now) => {
    let moving = false;
    rows.forEach((row) => { draw(row, tval(row.z, now)); if (!tdone(row.z, now)) moving = true; });
    return moving;
  });
  bag.add(B.unregister);

  // hit: the pointer on the page's top plane, which never moves; the nearest row by its resting centre
  function hit([sx, sy]) {
    const [x, y] = unproj(C, sx, sy, TOP);
    if (x < 0 || x > PW || y < 14 || y > PH) return -1;
    let best = -1, bd = Infinity;
    rows.forEach((row, i) => { const d = Math.abs(y - row.y); if (d < bd) { bd = d; best = i; } });
    return best;
  }

  let act = -2;
  const STEP = 45;
  function setActive(a) {
    if (a === act) return;
    const now = performance.now(), from = a >= 0 ? a : act >= 0 ? act : REST_ROW;
    act = a;
    rows.forEach((row, i) => {
      const k = a < 0 ? (i === REST_ROW ? REST_K : 0) : (NEAR[Math.abs(i - a)] ?? 0);
      tset(row.z, clamp(k * lift, 0, 30), now, Math.abs(i - from) * STEP);
      row.s.sil.classList.toggle("hi", a < 0 ? i === REST_ROW : i === a);
    });
    read.textContent = a < 0 ? "rest" : rows[a].name;
    B.wake();
  }
  setActive(-1);

  bag.add(pointer(stage, { move: (p) => setActive(hit(p)), leave: () => setActive(-1) }));
  bag.add(() => svg.replaceChildren());

  return {
    set: (v) => { lift = v; const a = act; act = -2; setActive(a); },
    destroy: bag.dispose,
  };
}

hairline({
  name: "proof",
  means: "A web page as Brand X-Ray reads it: the line under the pointer lifts off the page as evidence.",
  rules: [1, 2, 4, 5],
  range: [10, 18, 28],
  tour: [[165, 118], [187, 173], [282, 193], null],
  mount,
});
