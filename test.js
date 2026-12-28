// test.js - records eye-openness numbers and compares the detector with a human count. No images are kept.
const refineOn = new URLSearchParams(location.search).get('refine') === '1';
let tFaceMesh, tVideo;
function preload() { ml5.setBackend('webgl'); tFaceMesh = ml5.faceMesh({ maxFaces: 1, refineLandmarks: refineOn }); }
function setup() {
  noCanvas(); noLoop();
  tVideo = createCapture(VIDEO); tVideo.size(320, 240); tVideo.hide();
  tFaceMesh.detectStart(tVideo, onFace);
}
const $id = i => document.getElementById(i);
let seen = 0, phase = 'idle', rows = [], marks = [], cues = [], lost = 0, total = 0, t0 = 0, out = null;
function onFace(r) {
  const k = r && r[0] && r[0].keypoints;
  if (k && !seen) { seen = 1; $id('go').disabled = false; $id('go').textContent = '开始'; }
  if (phase === 'idle' || phase === 'count') return;
  total++; if (!k) { lost++; return; }
  const e = BlinkCore.eyes(k); rows.push({ t: performance.now() - t0, l: e.l, r: e.r, pose: e.pose, phase });
}
const wait = ms => new Promise(r => setTimeout(r, ms));
let ac; const beep = f => { ac = ac || new AudioContext(); const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime; o.frequency.value = f; g.gain.setValueAtTime(.08, t); g.gain.exponentialRampToValueAtTime(.0001, t + .15); o.connect(g).connect(ac.destination); o.start(t); o.stop(t + .15); };
async function count(sec, text) { $id('cue').textContent = text; for (let i = sec; i > 0; i--) { $id('left').textContent = i; await wait(1000); } $id('left').textContent = ''; }
async function hard(n, gap) { for (let i = 1; i <= n; i++) { await wait(gap - 1300); $id('run').classList.add('hit'); $id('cue').textContent = '用力眨'; $id('left').textContent = i + '/' + n; beep(740); cues.push({ t: performance.now() - t0, phase }); await wait(1300); $id('run').classList.remove('hit'); $id('cue').textContent = '放松'; } await wait(1500); }
async function run() {
  const SPEED = +(new URLSearchParams(location.search).get('speed') || 1);
  rows = []; marks = []; cues = []; lost = total = 0; t0 = performance.now();
  $id('intro').hidden = $id('done').hidden = true; $id('run').hidden = false; $id('note').textContent = '';
  phase = 'count'; await count(3, '看着屏幕');
  phase = 'open'; await count(3, '保持睁眼'); beep(880);
  phase = 'callight'; for (let i = 1; i <= 5; i++) { await wait(i === 1 ? 600 : 1500); cues.push({ t: performance.now() - t0, phase, name: 'light_cue' }); beep(700); $id('cue').textContent = '轻轻眨一下'; $id('left').textContent = i + '/5'; await wait(800); $id('cue').textContent = '等一下'; } await wait(1500);
  phase = 'calhard'; await hard(3, 4000);
  phase = 'natural'; $id('note').textContent = '旁边的人：每看到一次眨眼，按一下空格'; await count(Math.round(90 / SPEED), '自然看屏幕，不用管眨眼'); $id('note').textContent = '';
  phase = 'move'; $id('note').textContent = '旁边的人：这时看到眨眼也按空格';
  for (const a of ['左右摇头', '换个坐姿', '低头看键盘，再抬头']) { beep(600); cues.push({ t: performance.now() - t0, phase, name: a }); await count(7, a); }
  $id('note').textContent = '';
  phase = 'hard'; await hard(6, 5000);
  phase = 'idle'; beep(880); finish();
}
document.addEventListener('keydown', e => { if (e.code === 'Space' && (phase === 'natural' || phase === 'move')) { e.preventDefault(); if (!e.repeat) { marks.push({ t: performance.now() - t0, phase }); $id('note').textContent = '已记 ' + marks.length + ' 次'; } } });
// same steps as the calibration page, then the same tracker as the background detector
function analyse(rows, cues) {
  const of = p => rows.filter(r => r.phase === p); if (of('open').length < 15) return null;
  let cal = BlinkCore.fromOpen(of('open'));
  const play = (c, a) => { const T = new BlinkCore.Tracker(c), ev = []; a.forEach(r => { const e = T.feed(r.l, r.r, r.t, r.pose); if (e) ev.push({ ...e, t: r.t, phase: r.phase }); }); return ev; };
  const Q = new BlinkCore.LightCollector(cal); cues.filter(c => c.phase === 'callight').forEach(c => Q.cue(c.t)); of('callight').forEach(r => Q.feed(r.l, r.r, r.t)); const lightM = Q.result(); if (lightM.light > 0) cal = BlinkCore.addLight(cal, lightM);
  const H = new BlinkCore.HardCollector(cal); of('calhard').forEach(r => H.feed(r.l, r.r, r.t, r.pose)); const h = H.events; cal = BlinkCore.addHard(cal, h);
  const nat = of('natural'), n0 = nat.length ? nat[0].t : 0;
  cal = BlinkCore.addSoft(cal, play(cal, nat.filter(r => r.t < n0 + 30000)));
  const ev = play(cal, rows.filter(r => ['natural', 'move', 'hard'].includes(r.phase))), N = ev.filter(e => e.phase === 'natural'), q = cues.filter(c => c.phase === 'hard');
  return { cal, lightM, ev, calHard: h.length, natural: N.length, move: ev.filter(e => e.phase === 'move').length, naturalAsHard: N.filter(e => e.rw > .55).length, hardHit: q.filter(c => ev.some(e => e.rw > .55 && e.t > c.t && e.t < c.t + 3000)).length, hardAll: q.length };
}
function finish() {
  $id('run').hidden = true; $id('done').hidden = false; $id('real').value = marks.filter(m => m.phase === 'natural').length || ''; out = analyse(rows, cues); show();
}
function show() {
  const T = $id('res'); T.textContent = ''; const add = (a, b) => { const r = T.insertRow(); r.insertCell().textContent = a; r.insertCell().textContent = b; };
  if (!out) { add('数据不够', '请检查光线后重测'); return; }
  const real = $id('real').value, sec = rows[rows.length - 1].t - rows[0].t;
  add('自然眨眼，识别到', out.natural + (real ? ' / ' + real : '')); add('其中被错当成用力眨', out.naturalAsHard); add('乱动时识别到 / 旁边的人看到', out.move + ' / ' + marks.filter(m => m.phase === 'move').length); add('用力眨，识别到', out.hardHit + ' / ' + out.hardAll);
  add('校准时抓到的用力眨', out.calHard + ' / 3'); add('轻眨时读数下降 / 不眨时的抖动', Math.round(out.lightM.light * 100) + '% / ' + Math.round(out.lightM.noiseDip * 100) + '%'); add('用力眨时读数下降', Math.round(out.cal.depth * 100) + '%'); add('睁眼时读数抖动', (out.cal.noise * 100).toFixed(1) + '%'); add('每秒画面数', (total / sec * 1000).toFixed(0)); add('没找到脸的画面', Math.round(lost / Math.max(1, total) * 100) + '%');
}
$id('real').oninput = show; $id('go').onclick = run; $id('again').onclick = () => { $id('done').hidden = true; $id('intro').hidden = false; };
$id('model').value = refineOn ? '1' : '0'; $id('model').onchange = e => { location.search = e.target.value === '1' ? '?refine=1' : ''; };
$id('save').onclick = () => {
  const c = [['Blinky eye-openness test', '2.5'], ['id', $id('who').value.replace(/[^\w\u4e00-\u9fa5-]/g, '')], ['glasses', $id('glass').value], ['refined_model', refineOn ? 'yes' : 'no'], ['actual_natural_blinks', $id('real').value], ['detected_natural', out ? out.natural : ''], ['natural_taken_as_hard', out ? out.naturalAsHard : ''], ['during_movement', out ? out.move : ''], ['hard_found', out ? out.hardHit + ' of ' + out.hardAll : ''], [], ['time_ms', 'phase', 'left', 'right', 'event', 'nose_x', 'nose_y', 'forehead_x', 'forehead_y', 'chin_x', 'chin_y', 'templeA_x', 'templeA_y', 'templeB_x', 'templeB_y', 'face_h']];
  [...rows.map(r => [r.t, r.phase, r.l.toFixed(4), r.r.toFixed(4), '', ...(r.pose || []).map(v => v.toFixed(1))]), ...marks.map(m => [m.t, m.phase, '', '', 'observer_blink']), ...cues.map(q => [q.t, q.phase, '', '', q.name || 'hard_cue'])].sort((a, b) => a[0] - b[0]).forEach(r => { r[0] = Math.round(r[0]); c.push(r); });
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([c.map(r => r.join(',')).join('\n')], { type: 'text/csv' }));
  a.download = `blinky_test_${c[1][1]}_${$id('glass').value === 'yes' ? 'glasses' : 'noglasses'}${refineOn ? '_refined' : ''}.csv`; a.click();
};
// live line, so people can see the signal is working
(function line() { const c = $id('line'), x = c.getContext('2d'); x.clearRect(0, 0, 1200, 240); if (rows.length > 1) { const now = performance.now() - t0; x.strokeStyle = '#00d66e'; x.lineWidth = 4; x.beginPath(); rows.slice(-400).forEach(r => { const p = 1200 - (now - r.t) / 8000 * 1200; if (p > 0) x.lineTo(p, 225 - Math.min(1, (r.l + r.r) / 2 / .45) * 210); }); x.stroke(); } requestAnimationFrame(line); })();
