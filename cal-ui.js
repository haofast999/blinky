// ================================================================
// cal-ui.js  -  calibration screens (Figma: intro-1, intro-2, intro-3)
// Only draws. Collecting and all decisions stay in panel.js.
// ================================================================
const CalUI = (() => {
  const ARROW = `<svg class="lucide lucide-arrow-left" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" > <path d="m12 19-7-7 7-7" /> <path d="M19 12H5" /> </svg>`, REDO = `<svg class="lucide lucide-rotate-ccw" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" > <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /> <path d="M3 3v5h5" /> </svg>`;
  const $ = id => document.getElementById(id), still = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const STEP = { open:[1,'Eyes open'], light:[2,'Light blink'], hard:[3,'Hard blink'], blinkrate:[4,'Natural blink'] };
  const READY = {
    open_ready:  ['open', 'Eyes open', 'Look at your screen as usual<br>for <b>3 seconds</b>.<br>Blinking is fine.'],
    light_ready: ['light', 'Blink lightly', 'Blink once at each beep, <b>5 times</b>.<br>The way you normally do,<br>no force.'],
    hard_ready:  ['hard', 'Blink hard', 'Close your eyes tight, then open wide.<br>Do it <b>3 times</b>.'],
    blink_ready: ['blinkrate', 'Blink naturally', 'Look at your screen as usual<br>for <b>30 seconds</b>.<br>We’ll measure your normal blink rate.']
  };
  const ISSUE = {
    noface_open:  ['open', 'We can’t see your face', 'Check that the camera is on<br>and there is light on your face.'],
    noface_light: ['light', 'We can’t see your eyes', 'Check that the camera is on<br>and there is light on your face.'],
    shaky:        ['open', 'The signal is shaky', 'Often it is glare on glasses.<br>Tilt the screen or move the lamp,<br>then try again.', 'Continue'],
    weak_light:   ['light', 'We can barely see light blinks', 'Move closer or add light, then try again.<br>If you continue, some light blinks<br>may be missed.', 'Continue'],
    weak_hard:    ['hard', 'We can’t see hard blinks', 'Move closer, add light,<br>or tilt your glasses a little.<br>You can also skip this step.', 'Skip'],
    noblink:      ['blinkrate', 'No blinks were counted', 'Try again and blink<br>the way you normally do.']
  };
  const btn = (act, label, icon = '', cls = '') => `<button class="b gl cb ${cls}" data-act="${act}">${icon}${label}</button>`;
  // step 4 ready = 80%, measuring = 80 to 90%, done = 100% (as in Figma)
  const footer = (n, name, pct, buttons) => `<div class="c-hr" style="top:497px"></div><div class="c-t s" style="left:18px;top:508px">Step ${n} of 5 · ${name}</div>
    <div class="c-bar"><i id="c-done" style="width:${pct}%"></i>${pct < 100 ? "<u></u><em></em>" : ""}</div><div class="c-t s" style="left:18px;top:539px" id="c-pct">Calibration ${pct}%</div>
    <div class="c-hr" style="top:566px"></div><div class="c-btns">${buttons}</div>`;
  let page = '', root;

  function build(key, html) {
    if (page === key) return false;
    page = key; root = root || $('cal-wrap'); root.innerHTML = `<div class="c-page"><div class="c-hr" style="top:48px"></div>${html}</div>`;
    root.querySelectorAll('[data-act]').forEach(b => b.onclick = () => calAction(b.dataset.act));
    return true;
  }
  const canvas = id => { const c = $(id), r = Math.min(3, devicePixelRatio || 1), w = c.offsetWidth, h = c.offsetHeight; if (!w) return null;
    if (c.width !== Math.round(w * r)) { c.width = Math.round(w * r); c.height = Math.round(h * r); } const x = c.getContext('2d'); x.setTransform(r, 0, 0, r, 0, 0); x.clearRect(0, 0, w, h); return [x, w, h]; };

  function intro() {
    build('intro', `<canvas id="c-eye" class="c-abs" style="left:0;top:120px;width:347px;height:150px"></canvas><div class="c-c" style="top:290px;font-size:28px;line-height:32px">Blinky</div>
      <div class="c-c n" style="top:330px">Biometric Eye Fatigue Intervention</div><button class="c-main" style="top:392px;width:236px" data-act="begin">Start Calibration</button>
      <div class="c-c tip" style="top:447px">5 short steps, under 2 minutes.</div><div class="c-hr" style="top:566px"></div><div class="c-c tip" style="top:586px">Video never leaves this device.</div>`);
    const g = canvas('c-eye'); if (g) BlinkyUI.introEye(g[0]);
  }
  function ready(state, m) {
    const [k, title, text] = READY[state], [n, name] = STEP[k];
    build(state + m.done, `${m.done ? `<div class="c-c ok" style="top:168px"><i></i>${m.done}</div>` : ''}<div class="c-c" style="top:216px;font-size:18px">${title}</div><div class="c-c n" style="top:254px">${text}</div>
      <button class="c-main" style="top:322px" data-act="start">Start</button><div class="c-c tip" style="top:377px">Stay in front of the camera.</div>
      ${footer(n, name, n * 20, btn('back', 'Back', ARROW) + btn('startover', 'Start over', REDO))}`);
  }
  function problem(id) {
    const [k, title, text, go] = ISSUE[id], [n, name] = STEP[k];
    build('issue' + id, `<div class="c-c" style="top:196px;font-size:17px;color:#ffd060">${title}</div><div class="c-c n" style="top:236px">${text}</div>
      <button class="c-main" style="top:322px" data-act="retry">Try again</button>${footer(n, name, n * 20, (go ? btn('continue', go) : btn('retry', 'Back', ARROW)) + btn('startover', 'Start over', REDO))}`);
  }
  function measure(state, m) {
    const [n, name] = STEP[state];
    build(state, `<div class="c-c" style="top:72px;font-size:18px" id="c-title"></div><div class="c-c n" style="top:100px" id="c-sub"></div>
      <svg class="c-abs" style="left:98px;top:140px" width="150" height="150" viewBox="0 0 150 150"><circle cx="75" cy="75" r="71" fill="none" stroke="#fff" stroke-opacity=".18" stroke-width="8"/><circle id="c-ring" cx="75" cy="75" r="71" fill="none" stroke="#00d66e" stroke-width="8" stroke-linecap="round" pathLength="100" stroke-dasharray="0 200" transform="rotate(-90 75 75)"/></svg>
      <div class="c-mid"><span id="c-big"></span><small id="c-small"></small></div><div class="c-c" style="top:308px;font-size:13px" id="c-count"></div>
      <div class="c-t s dim" style="left:30px;top:346px">Eye openness (live)</div><canvas id="c-trace" class="c-abs" style="left:20px;top:366px;width:307px;height:74px"></canvas>
      <div class="c-c tip" style="top:448px" id="c-note"></div>${footer(n, name, n * 20, btn('cancel', 'Cancel') + btn('redo', 'Redo', REDO))}`);
    const T = (id, v) => { const e = $(id); if (e.textContent !== String(v)) e.textContent = v; }, noFace = m.face === false;
    T('c-title', m.title); T('c-sub', noFace ? 'No face detected' : m.sub); $('c-sub').style.color = noFace || m.warn ? '#ffd060' : '';
    $('c-ring').setAttribute('stroke-dasharray', `${Math.max(0, Math.min(1, m.ring)) * 100} 200`); $('c-ring').style.opacity = m.ring > 0 ? 1 : 0;
    T('c-big', m.big); $('c-big').style.cssText = `font-size:${typeof m.big === 'number' ? 40 : 26}px;color:${m.on ? '#00f080' : '#fff'}`; T('c-small', m.small);
    const cnt = m.count ? m.count.join(' ') : ''; if ($('c-count').dataset.v !== cnt) { $('c-count').dataset.v = cnt; $('c-count').innerHTML = m.count ? `<span class="g">${m.count[0]}</span> ${m.count[1]}` : ''; }
    T('c-note', state === 'open' ? 'A steady line is good' : 'Each dip is a blink');
    const pct = Math.round(n * 20 + Math.max(0, Math.min(1, m.within)) * 10); $('c-done').style.width = pct + '%'; T('c-pct', `Calibration ${pct}%`);
    line(m.trace, m.cut);
  }
  // live curve; the scale adapts, so a light blink is as easy to see as a hard one
  let floor = 0.7;
  function line(pts, cut) {
    const g = canvas('c-trace'); if (!g) return; const [x, w, h] = g; if (pts.length < 2) { floor = 0.75; return; }
    const now = pts[pts.length - 1].t, win = pts.filter(p => now - p.t < 6000), lo = Math.min(0.80, ...win.map(p => p.v)) - 0.04; floor += (lo - floor) * 0.15;
    const X = t => 10 + (1 - (now - t) / 6000) * (w - 22), Y = v => 6 + (1 - Math.max(0, Math.min(1, (v - floor) / (1.08 - floor)))) * (h - 20);
    if (cut) { x.setLineDash([3, 3]); x.strokeStyle = 'rgba(255,255,255,.6)'; x.beginPath(); x.moveTo(10, Y(cut)); x.lineTo(w - 12, Y(cut)); x.stroke(); x.setLineDash([]); x.fillStyle = 'rgba(255,255,255,.75)'; x.font = "9px 'Nico Moji'"; x.textAlign = 'right'; x.fillText('threshold', w - 12, h - 1); }
    const G = x.createLinearGradient(10, 0, 80, 0); G.addColorStop(0, 'rgba(0,214,110,0)'); G.addColorStop(1, '#00e676'); x.strokeStyle = G; x.lineWidth = 2; x.lineJoin = 'round'; x.beginPath(); win.forEach(p => x.lineTo(X(p.t), Y(p.v))); x.stroke();
    const v = pts[pts.length - 1].v; x.fillStyle = '#00e676'; x.shadowColor = '#00e676'; x.shadowBlur = 8; x.beginPath(); x.arc(X(now), Y(v), 3.5, 0, 7); x.fill(); x.shadowBlur = 0;
  }
  function profile() {
    const lo = squeezeEAR, hi = openEAR, pad = (hi - lo) * 0.12 || 0.02, at = v => 30 + Math.max(0, Math.min(1, (v - lo + pad) / (hi - lo + pad * 1.5))) * 286;
    const cutX = at(customThreshold), tick = v => `<i class="c-tick" style="left:${at(v) - 1}px"></i>`, lab = (t, v, y) => `<div class="c-lab" style="left:${Math.max(46, Math.min(301, at(v)))}px;top:${y}px">${t}<br>${v.toFixed(3)}</div>`;
    const near = at(hi) - at(closedEAR) < 62 || at(closedEAR) - at(lo) < 62;
    if (!build('profile', `<div class="c-c" style="top:76px;font-size:18px">Your blink profile</div><div class="c-c ok" style="top:103px"><i></i>Calibrated</div>
      <div class="c-lab" style="left:${cutX}px;top:134px">Threshold ${customThreshold.toFixed(3)}</div><div class="c-scale" style="background:linear-gradient(90deg,rgba(255,255,255,.2) ${(cutX - 30) / 2.86}%,rgba(0,214,110,.85) 0)"></div>
      ${tick(lo)}${tick(closedEAR)}${tick(customThreshold)}${tick(hi)}${lab('Hard', lo, 184)}${lab('Light', closedEAR, near ? 208 : 184)}${lab('Open', hi, 184)}
      <div class="c-card" style="left:18px"><small>Usual rhythm</small><span data-n="${avgBlinkInterval.toFixed(1)}">0</span>s</div><div class="c-card" style="left:179.5px"><small>Baseline rate</small><span data-n="${Math.round(60 / avgBlinkInterval)}">0</span>/min</div>
      <button class="c-main" style="top:350px;background:rgba(0,0,0,.4)" data-act="launch">Launch Blinky</button><div class="c-c tip" style="top:404px">You can recalibrate anytime.</div>${footer(5, 'Done', 100, btn('startover', 'Recalibrate', REDO, 'wide'))}`)) return;
    root.querySelectorAll('[data-n]').forEach(e => { const to = +e.dataset.n, d = (e.dataset.n.split('.')[1] || '').length, t0 = performance.now(); (function up() { const k = still ? 1 : Math.min(1, (performance.now() - t0) / 700); e.textContent = (to * (1 - Math.pow(1 - k, 3))).toFixed(d); if (k < 1) requestAnimationFrame(up); })(); });
  }
  return { show(state, m) { if (state === 'intro') intro(); else if (READY[state]) ready(state, m); else if (state === 'issue') problem(m.issue); else if (state === 'calibrated') profile(); else if (STEP[state]) measure(state, m); } };
})();
