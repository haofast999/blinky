// ================================================================
// blink-core.js  -  the one definition of "a blink" (Blinky 2.5)
// Used by the calibration page (panel.js), the background detector
// (detector.js) and the test recorder (test.js), so they always agree.
// Works on eye-openness numbers only. No images pass through here.
// ================================================================
const BlinkCore = (() => {
  // ── 可调参数 ──
  const P = {
    REFINE_EYES: false,   // FaceMesh 精细眼部模型：更准但更吃性能，先用测试页比较再决定
    CAL_VERSION: 5,
    LIGHT_SHARE: 0.50,    // 眨眼线画在“个人轻眨幅度”的一半
    CUT_SHARE: 0.40,      // 没学到轻眨时，用用力眨幅度的 40% 代替
    DEFAULT_DEPTH: 0.50,  // 没学到个人幅度时的保守默认值
    MIN_CLOSED_MS: 55,    // 30fps 下约等于 2 个新画面：单帧反光不计
    EYES_DISAGREE: 0.30,  // 两眼读数差超过此比例，视为有一只读错
    LONG_MS: 1500,        // 闭合更久视为低头或闭目，不用时长判断深眨
    REF_MS: 2200,         // “睁眼基准”跟随最近这段时间：换坐姿、低头后自动适应
    REF_MIN: 0.55,        // 基准最低只能降到校准值的 55%，真闭眼不会被当成新基准
    MOVE_SOFT: 0.035,     // 200ms 内头部移动超过脸高的 3.5%：只认明显的眨眼
    FALL_MS: 260,         // 眨眼合得快；合得比这慢是低头或换姿势
    MOVE_HARD: 0.10       // 超过 10%：头在晃，这一下不算
  };
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const median = a => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const spread = a => { const m = median(a); return 1.4826 * median(a.map(v => Math.abs(v - m))); };
  const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  // 每只眼用 5 对上下眼皮点（原来只有 2 对），读数更稳
  const LID = { l: [33, 133, [[160, 144], [158, 153], [159, 145], [161, 163], [157, 154]]], r: [362, 263, [[385, 380], [387, 373], [386, 374], [384, 381], [388, 390]]] };
  function one(k, [a, b, pairs]) {
    const ok = pairs.filter(([u, w]) => k[u] && k[w]);
    return ok.reduce((s, [u, w]) => s + d(k[u], k[w]), 0) / ok.length / (d(k[a], k[b]) + 0.0001);
  }
  // both eyes kept apart, plus where the head is (nose, forehead, chin, temples in pixels, then face height)
  function eyes(kp) {
    const e = { l: one(kp, LID.l), r: one(kp, LID.r) };
    if (kp[1] && kp[10] && kp[152] && kp[234] && kp[454])
      e.pose = [kp[1], kp[10], kp[152], kp[234], kp[454]].flatMap(p => [p.x, p.y]).concat(d(kp[10], kp[152]) || 1);
    return e;
  }

  // 所有阈值都从这个人自己的闭眼幅度推出来。hard = 用力眨时读数剩下的比例
  function learn(c, hard) {
    c.depth = clamp(1 - hard, 0.10, 0.95);
    c.cut = c.light
      ? 1 - clamp(Math.max(P.LIGHT_SHARE * c.light, 1.15 * c.noiseDip), 0.035, 0.38)      // 在轻眨和抖动之间画线
      : clamp(1 - P.CUT_SHARE * c.depth, 0.62, Math.max(0.62, Math.min(0.95, 1 - 3.5 * c.noise)));
    c.reopen = c.cut + 0.45 * (1 - c.cut);
    c.threshold = c.cut * c.openEAR; c.squeezeEAR = (1 - c.depth) * c.openEAR;
    c.closedEAR = (1 - (c.light || 0.75 * c.depth)) * c.openEAR;
  }

  // ── 校准三步 ──
  // 1. 睁眼：用中位数，途中眨眼或闪一下反光不会带偏
  function fromOpen(samples) {
    const L = samples.map(s => s.l), R = samples.map(s => s.r);
    const openL = median(L) || 0.30, openR = median(R) || 0.30;
    const c = { v: P.CAL_VERSION, openL, openR, openEAR: (openL + openR) / 2,
                noiseL: spread(L) / openL, noiseR: spread(R) / openR, rangeL: 1, rangeR: 1 };
    c.noise = Math.min(c.noiseL, c.noiseR);
    learn(c, 1 - P.DEFAULT_DEPTH);
    c.softMs = 110; c.hardMs = 320; c.learned = false;
    return c;
  }
  // 2. 轻眨几次：学这个人平时轻轻一眨，读数会掉多少，以及不眨时会抖多少
  function addLight(c, m) {
    const n = { ...c, light: m.light, noiseDip: m.noiseDip, softMs: m.ms || c.softMs, rangeL: m.L, rangeR: m.R };
    learn(n, 1 - Math.max(P.DEFAULT_DEPTH, m.light));
    return n;
  }
  // 3. 用力眨几次：学这个人的幅度、时长，以及哪只眼的读数真的会动
  function addHard(c, ev) {
    if (!ev.length) return c;
    const n = { ...c, hardMs: median(ev.map(e => e.ms)), rangeL: 1 - median(ev.map(e => e.l)), rangeR: 1 - median(ev.map(e => e.r)), learned: true };
    learn(n, median(ev.map(e => e.ratio)));
    return n;
  }
  // 4. 自然眨眼：学这个人平时眨眼的深度和时长
  function addSoft(c, ev) {
    if (ev.length < 3) return c;
    const n = { ...c, softMs: median(ev.map(e => e.ms)) }, soft = median(ev.map(e => e.trough));
    if (!c.learned && !c.light) learn(n, soft / c.openEAR - 0.10);   // 跳过了用力眨：从平时的眨眼推算
    n.closedEAR = soft;
    return n;
  }

  // ── 深眨权重 rw（0 到 1）：深度与时长按各自的可分辨程度加权 ──
  function weight(c, e) {
    const gap = c.closedEAR - c.squeezeEAR, gapMs = c.hardMs - c.softMs;
    const sD = gap > 0.04 * c.openEAR ? clamp(gap / (3 * c.noise * c.openEAR + 0.10 * c.openEAR)) : 0;
    const sT = gapMs > 0.4 * c.softMs && e.ms <= P.LONG_MS ? clamp(gapMs / c.softMs) : 0;
    if (sD + sT === 0) return 0;
    const rD = sD ? clamp((c.closedEAR - e.trough) / gap) : 0, rT = sT ? clamp((e.ms - c.softMs) / gapMs) : 0;
    return (sD * rD + sT * rT) / (sD + sT);
  }

  // 头部在 200ms 内整体移动了多少（脸高的比例）。
  // 只看整张脸的平移和转动：用力眨时额头往下、下巴往上地皱脸，会互相抵消，不算头动
  class Motion {
    constructor() { this.b = []; }
    feed(pose, t) {
      if (!pose) return 0;
      const b = this.b; b.push({ t, p: pose }); while (b.length > 2 && t - b[1].t > 200) b.shift();
      if (b.length < 4) return 0;
      const n = b.length, H = median(b.map(x => x.p[10])), at = (u, w) => { const q = u.p.map((v, i) => (v + w.p[i]) / 2);
        const x = (q[2] + q[4] + q[6] + q[8]) / 4, y = (q[3] + q[5] + q[7] + q[9]) / 4; return { x, y, yaw: q[0] - (q[6] + q[8]) / 2, pitch: q[1] - (q[7] + q[9]) / 2 }; };
      const A = at(b[0], b[1]), B = at(b[n - 2], b[n - 1]);
      return (Math.hypot(A.x - B.x, A.y - B.y) + Math.abs(A.yaw - B.yaw) + 0.5 * Math.abs(A.pitch - B.pitch)) / H;
    }
  }

  const v0 = (p, c) => p.ear / c.openEAR;

  // ── 逐帧跟踪。每个新的摄像头画面调用一次 feed() ──
  // 眨眼 = 相对“最近的睁眼程度”快速变低、又回到原来的高度。
  // 换坐姿、低头 = 变低以后停在那里，不算眨眼，而是成为新的基准。
  class Tracker {
    constructor(cal) { this.setCal(cal); }
    setCal(c) {
      this.c = c; this.lowL = this.lowR = null; this.closed = false; this.run = []; this.t0 = 0; this.last = 0; this.dt = 33;
      this.ear = c.openEAR; this.moving = false; this.motion = new Motion(); this.moves = [];
      this.hist = { l: [], r: [] }; this.ref = { l: 1, r: 1 }; this.before = 1;
      const w = (n, own, other) => own < other * 0.5 ? 0 : 1 / (n * n + 0.0004);   // 几乎不动的那只眼不参与
      this.wL = w(c.noiseL, c.rangeL, c.rangeR); this.wR = w(c.noiseR, c.rangeR, c.rangeL);
    }
    // 每只眼各自跟随最近的睁眼程度（60 分位：短暂的眨眼不影响它）
    follow(k, v, t) {
      const h = this.hist[k]; h.push({ t, v }); while (t - h[0].t > P.REF_MS) h.shift();
      if (t - h[0].t > P.REF_MS * 0.6) { const s = h.map(x => x.v).sort((a, b) => a - b); const other = this.ref[k === 'l' ? 'r' : 'l'];
        // 只有一只眼变低多半是反光，基准不跟着它掉太多
        this.ref[k] = clamp(s[Math.floor(s.length * 0.6)], Math.max(P.REF_MIN, other * 0.8), 1.6); }
      return v / this.ref[k];
    }
    // 眨眼是两只眼一起动。只有一只变低 = 那片镜片在反光，听另一只的
    fuse(a, b, t) {
      const cut = this.c.cut;
      if (!this.wL) return b; if (!this.wR) return a;
      this.lowL = a < cut ? (this.lowL ?? t) : null; this.lowR = b < cut ? (this.lowR ?? t) : null;
      if (this.lowL !== null && this.lowR !== null && Math.abs(this.lowL - this.lowR) > 200) return this.lowL > this.lowR ? a : b;
      if ((this.lowL === null) !== (this.lowR === null) && Math.abs(a - b) > P.EYES_DISAGREE / 2) return Math.max(a, b);
      if (Math.abs(a - b) > P.EYES_DISAGREE) return Math.max(a, b);
      return (a * this.wL + b * this.wR) / (this.wL + this.wR);
    }
    // returns null, or { trough, ms, l, r, rw } when a blink has just finished
    feed(l, r, t, pose) {
      const c = this.c;
      if (this.last && t - this.last > 700) { this.run = []; this.closed = false; this.hist = { l: [], r: [] }; this.motion = new Motion(); this.moves = []; }  // 画面中断，重新开始
      if (this.last) this.dt += (clamp(t - this.last, 8, 200) - this.dt) * 0.1;
      this.last = t;
      const move = this.motion.feed(pose, t); this.moves.push({ t, move }); while (t - this.moves[0].t > 3000) this.moves.shift();
      this.moving = move > P.MOVE_SOFT;
      const rawL = l / c.openL, rawR = r / c.openR, a = this.follow('l', rawL, t), b = this.follow('r', rawR, t);
      const v = this.fuse(a, b, t), raw = !this.wL ? rawR : !this.wR ? rawL : (rawL + rawR) / 2, ear = v * c.openEAR;
      this.ear = ear;                                    // 已按姿势修正的开合度
      if (this.run.length ? v < c.reopen : v < c.cut) {
        if (!this.run.length) this.t0 = t;
        this.run.push({ ear, l, r, raw });
        if (this.run.length * this.dt >= P.MIN_CLOSED_MS) this.closed = true;
        return null;
      }
      if (!this.run.length) { this.before += (raw - this.before) * 0.3; return null; }
      const run = this.run, ms = t - this.t0, before = this.before;
      const enough = this.closed && (run.length > 1 || run[0].ear < c.openEAR * Math.max(0.45, 1 - (c.light ? 1.2 * c.light : 0.65 * c.depth)));
      this.run = []; this.closed = false; this.before = raw;
      if (!enough) return null;
      const s = [...run].sort((x, y) => x.ear - y.ear);  // 不取单帧最低值
      const pick = s.length >= 4 ? s[1] : s.length > 1 ? { ear: (s[0].ear + s[1].ear) / 2, l: (s[0].l + s[1].l) / 2, r: (s[0].r + s[1].r) / 2, raw: (s[0].raw + s[1].raw) / 2 } : s[0];
      const deepDip = pick.ear < c.openEAR * (1 - 0.6 * c.depth);   // 相对这个人自己的幅度
      // 没有回到原来的高度 = 姿势变了，不是眨眼
      if (raw - pick.raw < 0.5 * (before - pick.raw)) return null;
      // 又慢又浅 = 低头或视线下移；合得太慢 = 换姿势
      if (ms > 700 && !deepDip) return null;
      const low = pick.ear + 0.25 * (c.openEAR - pick.ear), fall = run.findIndex(x => x.ear <= low) * this.dt;
      if (fall > P.FALL_MS) return null;
      // 头在动：小动只认明显的眨眼，大动不认
      const top = Math.max(0, ...this.moves.filter(m => m.t >= t - ms - 150).map(m => m.move));
      // 轻微晃动时，只要跌幅够得上这个人的轻眨，也算
      const likeLight = c.light && top <= 0.07 && 1 - v0(pick, c) >= 0.75 * c.light;
      if (top > P.MOVE_HARD || (top > P.MOVE_SOFT && !deepDip && !likeLight)) return null;
      // 时长只算眼皮过半的部分，途中低头不会把轻眨拉长成深眨
      const half = (pick.ear + c.openEAR) / 2, k = run.map((x, i) => x.ear < half ? i : -1).filter(i => i >= 0);
      const e = { trough: pick.ear, l: pick.l, r: pick.r, ms: Math.min(ms, (k[k.length - 1] - k[0] + 1) * this.dt), span: ms };
      e.rw = weight(c, e);
      return e;
    }
  }

  // ── 轻眨校准：跟着提示音眨，所以程序知道“什么时候该有一次眨眼” ──
  // 有提示的时段量轻眨幅度，没提示的时段量抖动，两者一比就知道够不够清楚
  class LightCollector {
    constructor(cal) { this.c = cal; this.b = []; this.cues = []; }
    cue(t) { this.cues.push(t); }
    feed(l, r, t) { this.b.push({ t, a: l / this.c.openL, b: r / this.c.openR }); }
    dip(from, to, pick) {
      const w = this.b.filter(x => x.t >= from && x.t < to).map(x => ({ t: x.t, v: pick(x) })); if (w.length < 5) return null;
      const s = w.map(x => x.v).sort((x, y) => x - y), base = s[Math.floor(s.length * 0.7)], low = (s[0] + s[1]) / 2, half = (base + low) / 2, u = w.filter(x => x.v < half);
      return { d: Math.max(0, base - low) / base, ms: u.length > 1 ? u[u.length - 1].t - u[0].t + (to - from) / w.length : (to - from) / w.length };
    }
    result() {
      const over = (pick, a, b) => this.cues.map(t => this.dip(t + a, t + b, pick)).filter(Boolean);
      const L = median(over(x => x.a, 100, 1500).map(x => x.d)), R = median(over(x => x.b, 100, 1500).map(x => x.d));
      const pick = L < R * 0.5 ? x => x.b : R < L * 0.5 ? x => x.a : x => (x.a + x.b) / 2;     // 一片镜片看不清时只听另一只
      const on = over(pick, 100, 1500), off = over(pick, 1500, 2300), light = median(on.map(x => x.d)), noiseDip = median(off.map(x => x.d));
      return { light, noiseDip, ms: median(on.map(x => x.ms)), L, R, hits: on.filter(x => x.d > Math.max(0.03, 1.4 * noiseDip)).length, total: this.cues.length, clear: light > Math.max(0.045, 1.6 * noiseDip) };
    }
  }

  // ── 用力眨校准：不预设阈值，直接在录到的曲线里找最明显的下降 ──
  // 默认要求两只眼一起降；7 秒后还找不到，说明一片镜片看不清，改听会动的那只
  class HardCollector {
    constructor(cal) { this.c = cal; this.b = []; this.t0 = null; this.events = []; this.motion = new Motion(); this.level = 1; }
    feed(l, r, t, pose) {
      if (this.t0 === null) this.t0 = t;
      const a = l / this.c.openL, b = r / this.c.openR;
      this.b.push({ t, a, b, move: this.motion.feed(pose, t) });
      this.level = (a + b) / 2;
      let ev = this.find(x => Math.max(x.a, x.b));
      if (!ev.length && t - this.t0 > 7000) ev = this.find(x => Math.min(x.a, x.b));
      this.events = ev;
    }
    find(pick) {
      const v = this.b.map(pick), sorted = [...v].sort((x, y) => x - y), base = sorted[Math.floor(sorted.length * 0.7)];
      const need = Math.max(0.10, 4 * this.c.noise), out = [];                 // 至少降 10%，并明显大于抖动
      for (let i = 0; i < v.length; i++) {
        if (v[i] > base - need) continue;
        let j = i, m = i; while (j < v.length && v[j] <= base - need * 0.6) { if (v[j] < v[m]) m = j; j++; }
        if (j >= v.length) break;                                             // 还没睁开，等下一帧
        const run = this.b.slice(i, j), ms = this.b[j].t - this.b[i].t, vals = v.slice(i, j).sort((x, y) => x - y), low = vals.length > 3 ? vals[1] : (vals[0] + (vals[1] ?? vals[0])) / 2;
        const half = (base + low) / 2, inHalf = run.filter((x, q) => v[i + q] < half);
        if (run.length > 1 && ms >= 120 && ms <= 3000 && !run.some(x => x.move > 0.15))
          out.push({ ratio: low / base, ms: inHalf.length > 1 ? inHalf[inHalf.length - 1].t - inHalf[0].t + ms / run.length : ms, l: this.b[m].a, r: this.b[m].b });
        i = j;
      }
      if (!out.length) return out;
      const best = Math.min(...out.map(e => e.ratio));                        // 夹在中间的自然轻眨不算
      return out.filter(e => 1 - e.ratio >= 0.6 * (1 - best));
    }
  }
  return { P, Motion, LightCollector, HardCollector, addLight, eyes, median, spread, fromOpen, addHard, addSoft, weight, Tracker };
})();
if (typeof module !== 'undefined') module.exports = BlinkCore;
