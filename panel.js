// ================================================================
// panel.js  —  Blinky Panel  (p5 calibration + HTML running view)
// ================================================================

// ── Calibration state ──────────────────────────────────────────
let video, faceMesh, faces = [];
let appState = "intro";
let blinkCal = null, calTracker = null;      // See blink-core.js
let openSamples = [], hardEvents = [], softEvents = [];
let faceSeq = 0, usedSeq = 0, liveEye = 0;
let squeezeEAR = 0, openEAR = 0, closedEAR = 0;
let customThreshold = 0.25;
let blinkTimestamps = [], blinkCount = 0;
let avgBlinkInterval = 6.0, alertThreshold = 15.0;
let stateStartTime = 0;
const DURATION_RECORD    = 3000;
const COUNTDOWN_MS       = 3000;   // Count down first, so getting ready is not recorded
const LIGHT_CUES         = 5;      // Number of light blinks, one per beep
const LIGHT_GAP          = 2300;
const HARD_TARGET        = 3;      // Number of hard blinks
const HARD_TIMEOUT       = 20000;
const DURATION_BLINKRATE = 30000;

// ── Live data ──────────────────────────────────────────────────
let liveEAR = 0.25, liveDebt = 0, liveTWB = 0, liveModeTime = 0;
let liveSqueezeLeft = 0, liveBlinkCount = 0, liveSat = 100;
let selectedMode  = "accumulation";
let selectedStyle = "vignette";      // Reminder
let selectedReward = "confetti";     // Reward, "none" = off
let maxDebtSeen   = 0;
let userBlinkRateSamples = [];
let lastSampleTime = 0, lastSampleBlinkCount = 0;

// ── Experimental Data (CSV) ────────────────────────────────────
let rawBlinkLog = [];
let lastRawBlinkCount = 0;

// CSV data collection
let liveDeepBlinks = 0, liveNormalBlinks = 0;
let liveEventLog = [];           // Blink and reminder events from the detector
let liveActiveMode = "accumulation";
let timeSeriesLog = [];          // Section 1: real debt/saturation history, once per second
let lastTimeSeriesSec = -1;
let panelStartWallClock = 0;     // Panel wall clock start (ms), the time base for the CSV

// ── Chart state & Scroll Track Variables ───────────────────────
let chartAnimId = null;
let springEAR = 0.25;     // Spring position (follows liveEAR, gives the eyelid its bounce)
let springVel = 0;        // Spring velocity
let twinklePhase = 0;     // Star twinkle phase

let chartScrollOffset = 0;  // In minutes: 0 = follow the latest, negative = scroll back
let isScrollLocked    = true; // true = follow automatically, false = the user stopped at an earlier point
let isScrollDragging  = false;
let scrollDragStartX  = 0;
let scrollDragStartOffset = 0;

// ================================================================
// p5.js  —  Calibration flow
// ================================================================
function preload() {
  ml5.setBackend("webgl");
  faceMesh = ml5.faceMesh({ maxFaces: 1, refineLandmarks: BlinkCore.P.REFINE_EYES });
}

function setup() {
  noCanvas();   // Calibration pages are HTML now (cal-ui.js); p5 only handles timing and the camera

  chrome.storage.local.get(
    ['isCalibrated','customThreshold','avgBlinkInterval','alertThreshold',
     'openEAR','closedEAR','squeezeEAR','selectedMode','calibProgress','blinkCal'],
    (data) => {
      const sameVersion = c => c && c.v === BlinkCore.P.CAL_VERSION;
      if (data.isCalibrated && sameVersion(data.blinkCal)) {
        blinkCal = data.blinkCal;
        customThreshold  = data.customThreshold;
        avgBlinkInterval = data.avgBlinkInterval;
        alertThreshold   = data.alertThreshold;
        openEAR    = data.openEAR;
        closedEAR  = data.closedEAR;
        squeezeEAR = data.squeezeEAR || 0.10;
        selectedMode = data.selectedMode || "accumulation";
        transitionToRunning();
      } else if (data.calibProgress && sameVersion(data.calibProgress.blinkCal)) {
        const p = data.calibProgress;
        blinkCal = p.blinkCal;
        squeezeEAR = p.squeezeEAR || 0;
        openEAR = p.openEAR || 0;
        closedEAR = p.closedEAR || 0;
        customThreshold  = p.customThreshold  || 0.25;
        avgBlinkInterval = p.avgBlinkInterval || 6.0;
        alertThreshold   = p.alertThreshold   || 15.0;
        const old = { open_result:"light_ready", light_result:"hard_ready", hard_result:"blink_ready", blink_result:"calibrated" };
        appState = old[p.step] || p.step || "intro";
        startPanelCamera();
      } else {
        startPanelCamera();
      }
    }
  );

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === "GLOBAL_STATE_SYNC" && msg.state) {
      const s = msg.state;
      liveEAR  = s.currentEAR || liveEAR;
      liveDebt = s.debt       || 0;
      liveTWB  = s.timeWithoutBlinking || 0;
      liveModeTime = s.modeTime || 0;
      liveSqueezeLeft = s.squeezeLeft || 0;
      liveBlinkCount  = s.blinkCount  || 0;
      liveSat = s.saturation || 100;
      if (s.selectedMode)      selectedMode  = s.selectedMode;
      if (s.interventionStyle) selectedStyle = s.interventionStyle;
      if (s.rewardStyle) selectedReward = s.rewardStyle;
      // Debt model fields
      if (s.deepBlinkCount   !== undefined) liveDeepBlinks   = s.deepBlinkCount;
      if (s.normalBlinkCount !== undefined) liveNormalBlinks = s.normalBlinkCount;
      // New events: add to the local list, dropping repeats by t+type+debtBefore
      if (s.eventLogDelta && s.eventLogDelta.length) {
        s.eventLogDelta.forEach(ev => {
          const last = liveEventLog[liveEventLog.length-1];
          const dup = last && last.t === ev.t && last.type === ev.type &&
                      last.debtBefore === ev.debtBefore;
          if (!dup) liveEventLog.push(ev);
        });
        if (liveEventLog.length > 8000) liveEventLog = liveEventLog.slice(-8000);
      }
      if (s.activeMode)                     liveActiveMode   = s.activeMode;
      
      if (s.blinkRateSamples !== undefined) {
        if (s.blinkRateSamples.length === 0 && userBlinkRateSamples.length > 0) {
          userBlinkRateSamples = [];
          rawBlinkLog = [];
          lastRawBlinkCount = 0;
          lastSampleTime = 0; 
          lastSampleBlinkCount = 0;
          chartScrollOffset = 0;
          isScrollLocked = true;
        } else {
          userBlinkRateSamples = s.blinkRateSamples;
        }
      }
      
      if (liveDebt > maxDebtSeen) maxDebtSeen = liveDebt;
      if (appState === "running") updateRunningView();
    }
  });

  chrome.runtime.sendMessage({ type:"REQUEST_GLOBAL_STATE" }, (state) => {
    if (!state) return;
    if (state.blinkRateSamples && state.blinkRateSamples.length > 0) {
      userBlinkRateSamples = state.blinkRateSamples;
    }
    if (state.interventionStyle) selectedStyle = state.interventionStyle;
    if (state.rewardStyle) selectedReward = state.rewardStyle;
    if (state.selectedMode)      selectedMode  = state.selectedMode;
  });
}

function startPanelCamera() {
  if (video) return;
  video = createCapture(VIDEO);
  video.size(340, 260);
  video.hide();
  faceMesh.detectStart(video, gotFaces);
}

function draw() {
  if (appState === "running") return;

  // Read both eyes once per new frame
  let eye = null;
  if (faces.length > 0 && faces[0]?.keypoints && usedSeq !== faceSeq) {
    usedSeq = faceSeq;
    eye = BlinkCore.eyes(faces[0].keypoints);
    liveEye = (eye.l + eye.r) / 2;
  }

  switch (appState) {
    case "open":      stepOpen(eye);    break;
    case "light":     stepLight(eye);   break;
    case "hard":      stepHard(eye);    break;
    case "blinkrate": stepNatural(eye); break;
    default:          CalUI.show(appState, { issue, done: stepDone });
  }
}

// Each step: recording happens here, drawing in cal-ui.js
// A good recording moves straight to the next step; only a signal problem stops to ask the user
let issue = null, stepDone = "", lastTick = 0;

// Returns true while counting down. stateStartTime is when recording really starts
function countingDown(title) {
  const left = stateStartTime - millis();
  if (left <= 0) return false;
  const n = Math.ceil(left / 1000);
  if (n !== lastTick) { lastTick = n; beep(520, 0.07); }
  CalUI.show(appState, { title, sub: "Get ready", ring: 0, big: n, small: "starting", trace: [], within: 0 });
  calTracker = null;
  return true;
}
function beginStep(state) { lastTick = 0; issue = null; stepDone = ""; stateStartTime = millis() + COUNTDOWN_MS; appState = state; }
function nextStep(state, done) { beep(880, 0.25); issue = null; stepDone = done; appState = state; saveProgress(state); }
function askUser(kind) { beep(300, 0.3); issue = kind; appState = "issue"; }

// Beep, so the user knows it is done without looking at the screen
let audioCtx = null;
function beep(freq, sec) {
  try {
    audioCtx = audioCtx || new AudioContext();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain(), t = audioCtx.currentTime;
    o.frequency.value = freq; g.gain.setValueAtTime(0.08, t); g.gain.exponentialRampToValueAtTime(0.0001, t + sec);
    o.connect(g); g.connect(audioCtx.destination); o.start(t); o.stop(t + sec);
  } catch (e) {}
}

let trace = [];
function pushTrace(v) { trace.push({ t: millis(), v }); if (trace.length > 400) trace.shift(); }

function stepOpen(eye) {
  if (countingDown("Eyes open")) { openSamples = []; trace = []; return; }
  if (eye) { openSamples.push(eye); pushTrace(liveEye / (BlinkCore.median(openSamples.slice(0, 20).map(e => (e.l + e.r) / 2)) || 1)); }
  const elapsed = millis() - stateStartTime, p = elapsed / DURATION_RECORD;
  CalUI.show("open", { title: "Eyes open", sub: "Look at the screen. Blinking is fine.", ring: p, big: Math.max(1, Math.ceil((DURATION_RECORD - elapsed) / 1000)), small: elapsed > DURATION_RECORD - 1000 ? "second left" : "seconds left", trace, face: faces.length > 0, within: p });
  if (elapsed < DURATION_RECORD) return;
  if (openSamples.length < 15) { askUser("noface_open"); return; }
  blinkCal = BlinkCore.fromOpen(openSamples); openEAR = blinkCal.openEAR;
  if (blinkCal.noise > 0.05) { saveProgress("light_ready"); askUser("shaky"); }
  else nextStep("light_ready", "Eyes open captured");
}

// Light blinks: following the beeps tells the program how far this person's light blink drops the reading
function stepLight(eye) {
  if (countingDown("Blink lightly")) { trace = []; return; }
  if (!calTracker) calTracker = new BlinkCore.LightCollector(blinkCal);
  const elapsed = millis() - stateStartTime, n = calTracker.cues.length;
  if (eye) { calTracker.feed(eye.l, eye.r, millis()); const b = calTracker.b[calTracker.b.length - 1]; pushTrace((b.a + b.b) / 2); }
  if (n < LIGHT_CUES && elapsed >= 600 + n * LIGHT_GAP) { calTracker.cue(millis()); beep(700, 0.12); }
  const k = calTracker.cues.length, now = k > 0 && millis() - calTracker.cues[k - 1] < 800, total = 600 + LIGHT_CUES * LIGHT_GAP;
  CalUI.show("light", { title: "Blink lightly", sub: "Once at each beep. No force.", ring: k / LIGHT_CUES, big: now ? "Blink" : "Wait", on: now, small: "", count: [k, `of ${LIGHT_CUES} beeps`], trace, face: faces.length > 0, within: elapsed / total });
  if (elapsed < total) return;
  const m = calTracker.result();
  if (!(m.light > 0)) { askUser("noface_light"); return; }
  blinkCal = BlinkCore.addLight(blinkCal, m); applyCal(); squeezeEAR = 0;
  if (m.light > Math.max(0.045, 1.6 * m.noiseDip)) nextStep("hard_ready", "Light blink captured");
  else { saveProgress("hard_ready"); askUser("weak_light"); }
}

function stepHard(eye) {
  if (countingDown("Blink hard")) { hardEvents = []; trace = []; return; }
  if (!calTracker) calTracker = new BlinkCore.HardCollector(blinkCal);
  if (eye) {
    calTracker.feed(eye.l, eye.r, millis(), eye.pose); pushTrace(calTracker.level);
    const got = calTracker.events;
    if (got.length > hardEvents.length) beep(660 + got.length * 110, 0.12);
    hardEvents = got;
  }
  const elapsed = millis() - stateStartTime, k = Math.min(hardEvents.length, HARD_TARGET);
  CalUI.show("hard", { title: "Blink hard", sub: elapsed > 8000 && !k ? "No drop yet. Move closer or add light." : "Close tight, then open wide.", warn: elapsed > 8000 && !k, ring: k / HARD_TARGET, big: `${k}/${HARD_TARGET}`, small: "", count: [k, k === 1 ? "hard blink" : "hard blinks"], trace, face: faces.length > 0, within: k / HARD_TARGET });
  if (hardEvents.length < HARD_TARGET && elapsed < HARD_TIMEOUT) return;
  if (hardEvents.length < 2) { askUser("weak_hard"); return; }
  blinkCal = BlinkCore.addHard(blinkCal, hardEvents); applyCal();
  nextStep("blink_ready", "Hard blink captured");
}

// Copy blinkCal to the older variable names the interface still uses
function applyCal() {
  openEAR = blinkCal.openEAR; closedEAR = blinkCal.closedEAR;
  squeezeEAR = blinkCal.squeezeEAR; customThreshold = blinkCal.threshold;
}

let pausedMs = 0;
function stepNatural(eye) {
  if (countingDown("Measuring blink rate")) { pausedMs = 0; trace = []; blinkCount = 0; blinkTimestamps = []; softEvents = []; return; }
  if (!calTracker) calTracker = new BlinkCore.Tracker(blinkCal);
  if (eye) {
    const ev = calTracker.feed(eye.l, eye.r, millis(), eye.pose);
    pushTrace(calTracker.ear / openEAR);
    if (ev && !calTracker.moving) { blinkCount++; blinkTimestamps.push(millis() - stateStartTime); softEvents.push(ev); }
  }
  // Eyes cannot be read while the head moves: pause the count and the countdown together (up to 30 s extra), so the average interval is not stretched
  if (calTracker.moving && pausedMs < 30000) { const dt = Math.min(deltaTime, 200); pausedMs += dt; stateStartTime += dt; }
  const elapsed = millis() - stateStartTime, p = elapsed / DURATION_BLINKRATE, slow = 1000 / calTracker.dt < 12;
  CalUI.show("blinkrate", { title: "Measuring blink rate", sub: calTracker.moving ? "You moved. Counting is paused." : slow ? "Camera is slow. Close other tabs or apps." : "Blink however you normally do.", warn: calTracker.moving || slow,
    ring: p, big: Math.max(0, Math.ceil((DURATION_BLINKRATE - elapsed) / 1000)), small: DURATION_BLINKRATE - elapsed <= 1000 ? "second left" : "seconds left", count: [blinkCount, blinkCount === 1 ? "blink detected" : "blinks detected"], trace, cut: blinkCal.cut, face: faces.length > 0, within: p });
  if (elapsed < DURATION_BLINKRATE) return;
  blinkCal = BlinkCore.addSoft(blinkCal, softEvents); applyCal(); calcBlinkStats();
  if (avgBlinkInterval === -1) { avgBlinkInterval = 6; askUser("noblink"); } else nextStep("calibrated", "");
}

function calcBlinkStats() {
  if (blinkCount === 0) { avgBlinkInterval = -1; return; }   // Nothing detected: measure again instead of passing off a default as the baseline
  if (blinkTimestamps.length < 2) { avgBlinkInterval = 5; alertThreshold = constrain(6,4,25); return; }
  const ints = []; for (let i=1;i<blinkTimestamps.length;i++) ints.push((blinkTimestamps[i]-blinkTimestamps[i-1])/1000);
  avgBlinkInterval = constrain(ints.reduce((a,b)=>a+b)/ints.length,2,20);
  alertThreshold = constrain(avgBlinkInterval*1.2,4,25);
}

function saveProgress(step) {
  chrome.storage.local.set({ calibProgress: { step, blinkCal, squeezeEAR, openEAR, closedEAR, customThreshold, avgBlinkInterval, alertThreshold } });
}

// Where every calibration button leads (the buttons are in cal-ui.js)
const STEP_OF = { open:"open_ready", light:"light_ready", hard:"hard_ready", blinkrate:"blink_ready" };
const BACK_TO = { open_ready:"intro", light_ready:"open_ready", hard_ready:"light_ready", blink_ready:"hard_ready" };
const RUN_OF  = { open_ready:"open", light_ready:"light", hard_ready:"hard", blink_ready:"blinkrate" };
const ISSUE_RETRY = { noface_open:"open_ready", shaky:"open_ready", noface_light:"light_ready", weak_light:"light_ready", weak_hard:"hard_ready", noblink:"blink_ready" };
const ISSUE_NEXT  = { shaky:"light_ready", weak_light:"hard_ready", weak_hard:"blink_ready" };

function calAction(a) {
  if (appState === "running") return;
  if (a === "startover") doReset();
  else if (a === "begin") appState = "open_ready";
  else if (a === "back")  { stepDone = ""; appState = BACK_TO[appState] || appState; }
  else if (a === "start" && RUN_OF[appState]) {
    if (appState === "hard_ready") { squeezeEAR = 0; hardEvents = []; }
    beginStep(RUN_OF[appState]);
  }
  else if (a === "cancel" && STEP_OF[appState]) { stepDone = ""; appState = STEP_OF[appState]; }
  else if (a === "redo" && STEP_OF[appState]) beginStep(appState);
  else if (a === "retry") appState = ISSUE_RETRY[issue];
  else if (a === "continue" && ISSUE_NEXT[issue]) {
    if (issue === "weak_hard") applyCal();          // Hard blinks skipped: estimate from light blinks
    appState = ISSUE_NEXT[issue]; saveProgress(appState);
  }
  else if (a === "launch" && appState === "calibrated") {
    chrome.storage.local.set({
      isCalibrated:true, customThreshold, avgBlinkInterval,
      alertThreshold, openEAR, closedEAR, squeezeEAR, selectedMode, blinkCal
    }, () => {
      chrome.storage.local.remove('calibProgress');
      if (video) { if (faceMesh?.detectStop) faceMesh.detectStop(); video.remove(); video=null; }
      chrome.runtime.sendMessage({ type:"CALIBRATION_DONE", customThreshold, avgBlinkInterval, alertThreshold, openEAR, closedEAR, squeezeEAR, selectedMode, blinkCal });
      transitionToRunning();
    });
  }
}

function doReset() {
  chrome.storage.local.clear(() => {
    chrome.runtime.sendMessage({ type:"RESET_CALIBRATION" });
    squeezeEAR=0; openEAR=0; closedEAR=0;
    blinkCal=null; calTracker=null; openSamples=[]; hardEvents=[]; softEvents=[];
    blinkTimestamps=[]; blinkCount=0; issue=null; stepDone='';
    customThreshold=0.25; avgBlinkInterval=6; alertThreshold=15;
    userBlinkRateSamples=[]; rawBlinkLog=[]; lastRawBlinkCount=0;
    chartScrollOffset=0; isScrollLocked=true;
    if (video) { if (faceMesh?.detectStop) faceMesh.detectStop(); video.remove(); video=null; }
    appState="intro"; startPanelCamera();
    document.getElementById('run-view').style.display = 'none';
    document.getElementById('cal-wrap').style.display = 'block'; 
  });
}

function transitionToRunning() {
  appState = "running";
  document.getElementById('cal-wrap').style.display = 'none';
  const runView = document.getElementById('run-view');
  runView.style.display = 'block';
  initTabUI();
  initRunningButtons();
  updateRunningView();
  startChartLoop();
}

const TAB_DEFS = {
  focus:     { left: 1,   width: 93  },
  customize: { left: 95,  width: 138 },
  data:      { left: 233, width: 85  }
};
let activeTab = "focus";

function initTabUI() {
  if (runningButtonsReady) { setActiveTab("focus"); return; }
  const btns = document.querySelectorAll('.t-btn');
  btns.forEach(btn => { btn.addEventListener('click', () => { setActiveTab(btn.dataset.tab); }); });
  setActiveTab("focus");
}

function setActiveTab(tab) {
  activeTab = tab;
  BlinkyUI.tabShown();
  const pill = document.getElementById('t-pill');
  pill.style.left  = TAB_DEFS[tab].left  + 'px';
  pill.style.width = TAB_DEFS[tab].width + 'px';
  document.querySelectorAll('.t-btn').forEach(b => { b.classList.toggle('active', b.dataset.tab === tab); });
  ['focus','customize','data'].forEach(t => { document.getElementById('tab-'+t).style.display = (t === tab) ? 'block' : 'none'; });
}

let runningButtonsReady = false;
function initRunningButtons() {
  if (runningButtonsReady) return;   // Do not bind twice after recalibration
  runningButtonsReady = true;
  // Inline onclick from 2.0 is blocked by the extension CSP, so bind here
  document.getElementById('btn-restart-focus').addEventListener('click', () => chrome.runtime.sendMessage({ type:"RESTART_SESSION" }));
  document.getElementById('m-acc').addEventListener('click', () => selectMode('accumulation'));
  document.getElementById('m-inst').addEventListener('click', () => selectMode('instant'));
  ['vignette','blur'].forEach(eff => document.getElementById('e-'+eff).addEventListener('click', () => selectCue(eff)));
  ['confetti','ring'].forEach(eff => document.getElementById('e-'+eff).addEventListener('click', () => selectReward(selectedReward === eff ? 'none' : eff)));
  document.getElementById('reward-off').addEventListener('click', () => selectReward('none'));
  document.getElementById('exp-btn').addEventListener('click', exportData);
  document.getElementById('btn-clear').addEventListener('click', () => {
    chrome.storage.local.clear(() => {
      chrome.runtime.sendMessage({ type:"RESET_CALIBRATION" });
      userBlinkRateSamples=[]; rawBlinkLog=[]; lastRawBlinkCount=0;
      timeSeriesLog=[]; lastTimeSeriesSec=-1; liveEventLog=[];
      liveDeepBlinks=0; liveNormalBlinks=0;
      chartScrollOffset=0; isScrollLocked=true;
      document.getElementById('run-view').style.display = 'none';
      document.getElementById('cal-wrap').style.display = 'block';
      appState="intro"; startPanelCamera();
    });
  });
  document.getElementById('btn-restart').addEventListener('click', () => { 
    chrome.runtime.sendMessage({ type:"RESTART_SESSION" }); 
  });

  const track = document.getElementById('chart-scroll-track');
  if (track) {
    track.addEventListener('mousedown', (e) => {
      isScrollDragging      = true;
      scrollDragStartX      = e.clientX;
      scrollDragStartOffset = chartScrollOffset;
      e.preventDefault();
    });
    document.addEventListener('mousemove', (e) => {
      if (!isScrollDragging) return;
      const totalMins  = Math.max(5, liveModeTime / 60);
      const trackWidth = track.clientWidth || 319;
      const minsPerPx  = totalMins / trackWidth;
      chartScrollOffset = Math.min(0,
        Math.max(-(totalMins - 5),
          scrollDragStartOffset + (e.clientX - scrollDragStartX) * minsPerPx
        )
      );
      isScrollLocked = chartScrollOffset >= -0.1;
    });
    document.addEventListener('mouseup', () => {
      if (!isScrollDragging) return;
      isScrollDragging = false;
      if (chartScrollOffset >= -0.1) {
        chartScrollOffset = 0;
        isScrollLocked    = true;
      }
    });
    track.addEventListener('dblclick', () => {
      chartScrollOffset = 0;
      isScrollLocked    = true;
    });
  }
}

function selectMode(mode) {
  selectedMode = mode;
  document.getElementById('m-acc').className  = 'mode-btn ' + (mode==='accumulation' ? 'on' : 'off');
  document.getElementById('m-inst').className = 'mode-btn ' + (mode==='instant'      ? 'on' : 'off');
  chrome.runtime.sendMessage({ type:"STYLE_MODE_UPDATE", mode });
}

// One reminder must stay selected; the reward can be off. Selecting plays one preview on the page
function selectCue(eff) {
  selectedStyle = eff; BlinkyUI.syncCards();
  chrome.runtime.sendMessage({ type:"STYLE_UPDATE", style: eff, preview: eff });
}
function selectReward(eff) {
  // The mouse is still on the card right after switching off: hold back the hover color until it leaves
  if (eff === 'none' && selectedReward !== 'none') { const c = document.getElementById('e-' + selectedReward); c.classList.add('cool'); c.addEventListener('pointerleave', () => c.classList.remove('cool'), { once: true }); }
  else if (eff !== 'none') document.getElementById('e-' + eff).classList.remove('cool');
  selectedReward = eff; BlinkyUI.syncCards();
  chrome.runtime.sendMessage({ type:"STYLE_UPDATE", reward: eff, preview: eff === 'none' ? undefined : eff });
}

function exportData() {
  const baselineRate = (60 / Math.max(avgBlinkInterval, 0.1)).toFixed(2);
  let csv = "";

  // Metadata (for matching test records: mode, baseline, export time)
  csv += "Blinky Session Export (Story B: tear-film debt model)\n";
  csv += "Algorithm,2.5 (not comparable with earlier versions)\n";
  csv += `Mode,${liveActiveMode}\n`;
  csv += `Baseline_Blink_Rate_Per_Min,${baselineRate}\n`;
  csv += `Session_Length_Sec,${liveModeTime.toFixed(1)}\n`;
  csv += `Total_Blinks,${liveBlinkCount}  (deep=${liveDeepBlinks}, normal=${liveNormalBlinks})\n`;
  csv += `Export_Time,${new Date().toISOString()}\n`;
  csv += "\n";

  // Section 1: time series (debt, saturation and blink rate, once per second)
  csv += "Section 1: Time Series (per second)\n";
  csv += "Time_Sec,Debt,Saturation,TimeWithoutBlink_Sec,Inst_Blink_Rate,Baseline_Rate\n";
  timeSeriesLog.forEach(r => {
    csv += `${r.t.toFixed(1)},${r.debt.toFixed(1)},${r.sat.toFixed(0)},${r.twb.toFixed(1)},${r.rate.toFixed(1)},${r.base.toFixed(1)}\n`;
  });

  // Section 2: blink events (hard or light, debt before and after)
  csv += "\nSection 2: Blink Events\n";
  csv += "Time_Sec,Blink_Type,RW_Depth,Debt_Before,Debt_After\n";
  (liveEventLog || []).forEach(e => {
    if (e.type === "deep_blink" || e.type === "normal_blink") {
      const type = e.type === "deep_blink" ? "deep" : "normal";
      csv += `${e.t.toFixed(1)},${type},${(e.rw||0).toFixed(2)},${e.debtBefore.toFixed(1)},${e.debtAfter.toFixed(1)}\n`;
    }
  });

  // Section 3: reminder events (pulse and response delay)
  csv += "\nSection 3: Intervention Events\n";
  csv += "Time_Sec,Event,Debt_At_Event,Response_Latency_Sec\n";
  (liveEventLog || []).forEach(e => {
    if (e.type === "alert_pulse") {
      csv += `${e.t.toFixed(1)},alert_pulse,${e.debtBefore.toFixed(1)},-\n`;
    } else if (e.type === "deep_blink" && e.responseLatency >= 0) {
      csv += `${e.t.toFixed(1)},deep_blink_response,${e.debtBefore.toFixed(1)},${e.responseLatency.toFixed(1)}\n`;
    }
  });

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.setAttribute("href", url);
  const dateStr = new Date().toISOString().slice(0,10);
  link.setAttribute("download", `blinky_${liveActiveMode}_${Math.round(liveModeTime)}s_${dateStr}.csv`);
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function updateRunningView() {
  BlinkyUI.syncCards();
  const mm = Math.floor(liveModeTime/60), ss = Math.floor(liveModeTime%60);
  const timerEl = document.getElementById('timer-disp');
  if (timerEl) timerEl.textContent = String(mm).padStart(2,'0') + ':' + String(ss).padStart(2,'0');

  const baseRate = 60 / Math.max(avgBlinkInterval, 0.1);
  const currRate = liveModeTime > 10 ? liveBlinkCount / (liveModeTime/60) : baseRate;
  const pct = Math.max(0, Math.round((1 - currRate/baseRate) * 100));

  let statusCls, statusTxt;
  if      (liveDebt < 30) { statusCls = 'status-good';   statusTxt = 'Good'; }
  else if (liveDebt < 60) { statusCls = 'status-mid';    statusTxt = 'Fair'; }
  else if (liveDebt < 80) { statusCls = 'status-warn';   statusTxt = 'Warning'; }
  else                    { statusCls = 'status-danger'; statusTxt = 'Danger'; }

  const briefEl = document.getElementById('brief-stats');
  if (briefEl) briefEl.innerHTML = `Blink Rate: <span class="${statusCls}">${pct}%</span> below normal<br><span class="${statusCls}">Status: ${statusTxt}</span>`;

  // cam-cvs is drawn every frame by panel-ui.js, and so is brief-cvs

  if (liveBlinkCount > lastRawBlinkCount) {
    const wt = panelStartWallClock ? (Date.now() - panelStartWallClock)/1000 : 0;
    rawBlinkLog.push({ t: liveModeTime, wt: wt, blinkCount: liveBlinkCount });
    lastRawBlinkCount = liveBlinkCount;
  }

  // Record real history once per second (debt/saturation) for CSV section 1.
  // Uses the panel's own wall clock (panelWallClock) as the time base, not the detector's
  // modeTime, which jumps when switching tabs and once cleared the history by mistake. The wall clock only goes up, so history is kept.
  if (panelStartWallClock === 0) panelStartWallClock = Date.now();
  const wallSec = (Date.now() - panelStartWallClock) / 1000;
  const nowSec = Math.floor(wallSec);
  if (nowSec !== lastTimeSeriesSec && wallSec > 0) {
    lastTimeSeriesSec = nowSec;
    const baseRate = 60 / Math.max(avgBlinkInterval, 0.1);
    // Current blink rate: blinks in the last 60 seconds (from rawBlinkLog), not a running average
    let instRate = 0;
    if (rawBlinkLog.length >= 2) {
      const windowStart = Math.max(0, wallSec - 60);
      const inWindow = rawBlinkLog.filter(b => b.wt >= windowStart);
      const span = Math.max(wallSec - windowStart, 1) / 60; // Minutes
      instRate = inWindow.length / span;
      if (instRate > 100) instRate = 0; // Safety check: drop abnormal values
    }
    timeSeriesLog.push({
      t: wallSec,
      debt: liveDebt,
      sat: liveSat,
      twb: liveTWB,
      rate: instRate,
      base: baseRate
    });
    if (timeSeriesLog.length > 5000) timeSeriesLog.shift();
  }

  let currentMins = liveModeTime / 60;

  if (userBlinkRateSamples.length === 0 && liveModeTime > 2) {
    userBlinkRateSamples.push({ t: currentMins, rate: 12, cumulativeBlinks: liveBlinkCount });
    chrome.runtime.sendMessage({ type:"SAVE_BLINK_SAMPLES", blinkRateSamples: userBlinkRateSamples });
    
  } else if (userBlinkRateSamples.length > 0) {
    let lastP = userBlinkRateSamples[userBlinkRateSamples.length - 1];
    let elapsedSeconds = (currentMins - lastP.t) * 60;
    
    if (elapsedSeconds >= 30) {
      let targetMins = currentMins - 1.0; 
      let pastSample = userBlinkRateSamples[0];
      for (let i = userBlinkRateSamples.length - 1; i >= 0; i--) {
        if (userBlinkRateSamples[i].t <= targetMins) {
          pastSample = userBlinkRateSamples[i];
          break;
        }
      }
      
      let pastBlinks = pastSample ? (pastSample.cumulativeBlinks || 0) : 0;
      let windowBlinks = liveBlinkCount - pastBlinks;
      let ratePerMin = windowBlinks;
      
      let timeWindow = currentMins - (pastSample ? pastSample.t : 0);
      if (timeWindow > 0 && timeWindow < 0.9) {
        ratePerMin = windowBlinks / timeWindow;
      }

      userBlinkRateSamples.push({ t: currentMins, rate: ratePerMin, cumulativeBlinks: liveBlinkCount });
      if (userBlinkRateSamples.length > 360) userBlinkRateSamples.shift();
      
      chrome.runtime.sendMessage({ type:"SAVE_BLINK_SAMPLES", blinkRateSamples: userBlinkRateSamples });
    }
  }
}

// ════════════════════════════════════════════════════════════
// Shared: spring physics (drawing is in panel-ui.js)
// ════════════════════════════════════════════════════════════
function updateSpring() {
  springVel  = springVel * 0.65 + (liveEAR - springEAR) * 0.20;
  springEAR += springVel;
  springEAR  = Math.max(0, springEAR);
  twinklePhase += 0.08;
}

function startChartLoop() {
  if (chartAnimId) cancelAnimationFrame(chartAnimId);
  const loop = () => { updateSpring(); BlinkyUI.frame(); chartAnimId = requestAnimationFrame(loop); };
  chartAnimId = requestAnimationFrame(loop);
}

function gotFaces(r) { faces = r || []; faceSeq++; }