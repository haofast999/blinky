// ================================================================
// effects.js  -  rewards that cover the whole page (Blinky 2.8)
// play(kind, from): kind = 'confetti' | 'ring' | 'egg', from = [x, y] of Blinky
// The canvas exists only while something is playing and never catches the mouse.
// ================================================================
const BlinkyFX = (() => {
  const still = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const COLORS = ['#00f080', '#ffffff', '#ffb03d', '#b06bff', '#4d95ff', '#ff5c8a'];
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), rnd = (a, b) => a + Math.random() * (b - a);
  let cv = null, x = null, bits = [], raf = 0, box = null;

  function spark(r) { x.beginPath(); x.moveTo(0, -r); for (const [a, b] of [[r, 0], [0, r], [-r, 0], [0, -r]]) x.quadraticCurveTo(0, 0, a, b); x.fill(); }
  function open(host) {
    if (cv) return;
    box = host || null; cv = document.createElement('canvas');
    cv.style.cssText = `position:${box ? 'absolute' : 'fixed'};left:0;top:0;width:100%;height:100%;margin:0;border:0;pointer-events:none;z-index:${box ? 1 : 2147483643};`;
    (box || document.body).appendChild(cv); x = cv.getContext('2d');
  }
  const size = () => box ? [box.clientWidth, box.clientHeight] : [window.innerWidth, window.innerHeight];

  function play(kind, from, host) {
    open(host); const [w, h] = size(), t = performance.now(), [fx, fy] = from || [w - 80, 32];
    if (still) { for (let i = 0; i < 14; i++) bits.push({ k: 'star', t, x: rnd(0, w), y: rnd(0, h), r: rnd(8, 18), c: i % 2 ? '#fff' : '#00f080', ms: 1400 }); }
    else if (kind === 'confetti') {
      // thrown from Blinky far enough to reach every side of the page
      for (let i = 0; i < 130; i++) {
        const tx = rnd(-0.02, 1.02) * w, ty = rnd(-0.05, 0.75) * h, up = rnd(0.45, 0.8);
        bits.push({ k: i % 3 ? 'paper' : 'spin', t: t + rnd(0, 260), x: fx, y: fy, tx, ty, up, fall: rnd(0.35, 0.6) * h, sway: rnd(12, 42), ph: rnd(0, 6), r: i % 3 ? rnd(4, 8) : rnd(9, 19), c: COLORS[i % 6], sp: rnd(-9, 9), sq: i % 2, ms: rnd(2300, 3300) });
      }
    }
    else if (kind === 'ring') {
      // one clean wave: a faint haze settles, then is washed away from Blinky outwards
      const far = Math.max(...[[0, 0], [w, 0], [0, h], [w, h]].map(([a, b]) => Math.hypot(a - fx, b - fy))) + 140;
      bits.push({ k: 'wave', t, x: fx, y: fy, r: far, ms: 2100 });
      for (let i = 0; i < 34; i++) { const a = rnd(0, 6.283), q = rnd(0.08, 0.95), X = fx + Math.cos(a) * far * q, Y = fy + Math.sin(a) * far * q; if (X < 0 || Y < 0 || X > w || Y > h) continue;
        bits.push({ k: 'star', t: t + 160 + 1750 * (1 - Math.pow(1 - q, 1 / 2.1)), x: X, y: Y, r: rnd(6, 15), c: ['#00f080', '#5dffb4', '#fff'][i % 3], ms: rnd(420, 760) }); }
    }
    else if (kind === 'egg') {
      for (let i = 0; i < 90; i++) bits.push({ k: 'star', t: t + rnd(0, 2100), x: rnd(0, w), y: rnd(0, h), r: Math.random() < .12 ? rnd(30, 48) : rnd(8, 22), c: ['#00f080', '#5dffb4', '#fff'][i % 3], ms: rnd(700, 1400) });
    }
    if (!raf) raf = requestAnimationFrame(frame);
  }

  function wave(p, q, w, h) {
    const e = 1 - Math.pow(1 - q, 2.1), R = 10 + p.r * e, veil = clamp(q / 0.07) * 0.30, soft = 150;
    x.save(); let g = x.createRadialGradient(p.x, p.y, Math.max(0, R - soft), p.x, p.y, R);
    g.addColorStop(0, 'rgba(6,24,17,0)'); g.addColorStop(1, `rgba(6,24,17,${veil})`); x.fillStyle = g; x.fillRect(0, 0, w, h);
    const a = clamp((1 - q) * 1.5) * clamp(q / 0.05);
    g = x.createRadialGradient(p.x, p.y, Math.max(0, R - soft), p.x, p.y, R + 26);
    g.addColorStop(0, 'rgba(0,240,128,0)'); g.addColorStop(.62, `rgba(0,240,128,${.20 * a})`); g.addColorStop(.83, `rgba(190,255,224,${.75 * a})`); g.addColorStop(.87, `rgba(255,255,255,${.95 * a})`); g.addColorStop(.91, `rgba(0,240,128,${.55 * a})`); g.addColorStop(1, 'rgba(0,240,128,0)');
    x.fillStyle = g; x.fillRect(0, 0, w, h);
    const R2 = R * .72; if (R2 > 30) { x.strokeStyle = `rgba(0,240,128,${.45 * a})`; x.lineWidth = 2; x.beginPath(); x.arc(p.x, p.y, R2, 0, 7); x.stroke(); }
    x.restore();
  }
  function frame() {
    const [w, h] = size(), D = Math.min(1.5, devicePixelRatio || 1), now = performance.now();
    if (cv.width !== Math.round(w * D) || cv.height !== Math.round(h * D)) { cv.width = Math.round(w * D); cv.height = Math.round(h * D); }
    x.setTransform(D, 0, 0, D, 0, 0); x.clearRect(0, 0, w, h); bits = bits.filter(p => now - p.t < p.ms);
    for (const p of bits) {
      const q = (now - p.t) / p.ms; if (q < 0) continue;
      if (p.k === 'wave') { wave(p, q, w, h); continue; }
      x.save(); x.fillStyle = p.c;
      if (p.k === 'star') { const k = Math.sin(q * Math.PI); x.translate(p.x, p.y); x.globalAlpha = k; x.shadowColor = '#00d66e'; x.shadowBlur = p.c === '#fff' ? 20 : 12; spark(p.r * (still ? 1 : .35 + .65 * k)); }
      else { const o = 1 - Math.pow(1 - clamp(q / .45), 3), f = clamp((q - .3) / .7);      // fly out, then drift down
        x.translate(p.x + (p.tx - p.x) * o + Math.sin(q * 7 + p.ph) * p.sway * f, p.y + (p.ty - p.y) * o - Math.sin(clamp(q / .45) * Math.PI) * 70 * p.up + p.fall * f * f);
        x.globalAlpha = q < .72 ? 1 : (1 - q) / .28; x.rotate(q * p.sp + p.ph);
        if (p.k === 'spin') spark(p.r); else { x.scale(1, Math.cos(q * p.sp * 1.6 + p.ph)); if (p.sq) x.fillRect(-p.r, -p.r * .6, p.r * 2, p.r * 1.2); else { x.beginPath(); x.arc(0, 0, p.r * .8, 0, 7); x.fill(); } } }
      x.restore();
    }
    if (bits.length) raf = requestAnimationFrame(frame); else { raf = 0; cv.remove(); cv = null; }
  }
  return { play };
})();
