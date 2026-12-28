// ================================================================
// detector.js: Blinky background detection engine
// Tunable parameters are grouped at the top
// ================================================================
// Debt model parameters (grouped at the top for testing and demos)
// Debt rate: Accumulate mode reaches 100 in about 8 minutes (D_MAX / (8*60) = about 0.208/s)
const K_OUT_ACCUMULATE = 100 / (8 * 60);  // Real mode rate (full in about 8 minutes)
const K_OUT_INSTANT    = 100 / 30;        // Demo mode rate (full in about 30 seconds)

// Repayment: a normal blink repays very little (a safety net so debt cannot get stuck if hard blinks are missed),
//        a hard blink does most of the repaying.
//        Note: K_IN_NORMAL is safe up to about 0.3. Above that, debt cannot build up and reminders never show (checked in simulation).
const K_IN_NORMAL = 0.2;   // Normal blink repayment (tiny, so debt can still build up)
const REPAY_PER_DEEP_BLINK = 40;  // Repayment per hard blink (2 to 3 clear a full debt)
const RW_DEEP_THRESHOLD = 0.55;   // Hard blink threshold (set from real recordings: hard blinks measured rw of about 0.55 to 0.82)

// Reminder pulse: while debt stays above the threshold, show the reminder every PULSE_INTERVAL seconds
const DEBT_ALERT_THRESHOLD = 80;  // Reminders start above this debt
const PULSE_INTERVAL = 15;        // Time between reminders (seconds)
const PULSE_DURATION = 2;         // Length of one pulse (seconds): 0.5 in + 1 hold + 0.5 out

const T_GRACE    = 60;           // Grace period (seconds) with no reminders
const D_MAX      = 100;          // Maximum debt

// Set to true when testing to skip the grace period and use the demo rate
const DEV_INSTANT_MODE = false;  // true = skip the grace period and build debt fast, for debugging

// Selected mode ("accumulation" = real, "instant" = demo); it sets the debt rate

// Calibration thresholds (loaded from storage)
let customThreshold  = 0.25;
let avgBlinkInterval = 6.0;
let alertThreshold   = 8.0;
let openEAR   = 0.35;
let closedEAR = 0.15;
let squeezeEAR = 0.10;
let selectedMode = "accumulation";
let isCalibrated = false;
let blinkCal = null, tracker = null;   // 2.2: personal calibration and frame tracking (defined in blink-core.js)
let faceSeq = 0, usedSeq = 0;           // Use only new camera frames, so fast screens do not count one frame many times

// Runtime state
let video, faceMesh, faces = [];
let earHistory = [], smoothedEAR = 0;
let timeWithoutBlinking = 0;
let isBlinking = false;
let debtD = 0, totalBlinkCount = 0, squeezeLeft = 0;
let modeStartTime = 0;
let cameraStarted = false;

// Debt model runtime state
let lastPulseTime = -999;      // When the last pulse started (seconds), for the 15 second interval
let pulseActive = false;       // Whether a pulse is playing
let pulseStartTime = 0;        // When the current pulse started
let deepBlinkCount = 0;        // Total hard blinks (for CSV)
let normalBlinkCount = 0;      // Total normal blinks (for CSV)
let lastEventLog = [];         // Reminder and blink events (CSV sections 2 and 3)
let eventSendCursor = 0;       // Position of the last event sent to the panel (sends only new ones)
let pendingAlertTime = -1;     // When the latest reminder appeared, used for response delay

// ================================================================
// p5.js entry point
// ================================================================
function preload() {
  ml5.setBackend("webgl");
  faceMesh = ml5.faceMesh({ maxFaces: 1, refineLandmarks: BlinkCore.P.REFINE_EYES });
}

function setup() {
  createCanvas(1, 1);
  tryLoadCalibration();

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === "CALIBRATION_DONE") {
      if (!msg.blinkCal) return;
      useCalibration(msg);
      resetSession();
      modeStartTime = millis();
      startDetectorCamera();
    }

    // Restart: clears the timer, debt and blink counts together
    else if (msg.type === "RESTART_SESSION") {
      resetSession();
      modeStartTime = millis();
    }

    else if (msg.type === "RESET_CALIBRATION") {
      isCalibrated = false; cameraStarted = false;
      if (faceMesh && faceMesh.detectStop) faceMesh.detectStop();
      if (video) { video.remove(); video = null; }
      timeWithoutBlinking = 0; debtD = 0;
      squeezeLeft = 0; totalBlinkCount = 0;
      deepBlinkCount = 0; normalBlinkCount = 0;
      lastEventLog = []; eventSendCursor = 0;
      lastPulseTime = -999; pulseActive = false; pendingAlertTime = -1;
      earHistory = [];
    }

    else if (msg.type === "GLOBAL_STATE_SYNC" && msg.state) {
      // Sync a mode change
      if (msg.state.selectedMode && msg.state.selectedMode !== selectedMode) {
        selectedMode = msg.state.selectedMode;
        modeStartTime = millis() - ((msg.state.modeTime || 0) * 1000);
        debtD = msg.state.debt || debtD;
        timeWithoutBlinking = msg.state.timeWithoutBlinking || 0;
      }
    }

    else if (msg.type === "DEBUG_FAST_FORWARD") {
      debtD = Math.min(D_MAX, debtD + 30);
      timeWithoutBlinking += 5.0;
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (faceMesh && faceMesh.detectStop) faceMesh.detectStop();
    } else {
      chrome.runtime.sendMessage({ type: "REQUEST_GLOBAL_STATE" }, (state) => {
        if (state && isCalibrated) {
          debtD = state.debt || 0;
          timeWithoutBlinking = 0;
          earHistory = [];
          if (state.modeTime) modeStartTime = millis() - state.modeTime * 1000;
          if (video && faceMesh) {
            faceMesh.detectStart(video, gotFaces);
          }
          // Restore full color right away
          chrome.runtime.sendMessage({
            type: "FILTER_UPDATE",
            saturation: 100, brightness: 100,
            currentEAR: smoothedEAR, debt: debtD,
            timeWithoutBlinking: 0,
            modeTime: (millis() - modeStartTime) / 1000,
            squeezeLeft, blinkCount: totalBlinkCount
          });
        }
      });
    }
  });
}

function gotFaces(r) { faces = r || []; faceSeq++; }

function useCalibration(d) {
  blinkCal = d.blinkCal;
  customThreshold  = blinkCal.threshold;
  openEAR    = blinkCal.openEAR;
  closedEAR  = blinkCal.closedEAR;
  squeezeEAR = blinkCal.squeezeEAR;   // Personal hard blink value; no longer overwritten by the default 0.10
  avgBlinkInterval = d.avgBlinkInterval;
  alertThreshold   = d.alertThreshold;
  selectedMode = d.selectedMode || "accumulation";
  tracker = new BlinkCore.Tracker(blinkCal);
  isCalibrated = true;
}

function resetSession() {
  timeWithoutBlinking = 0; debtD = 0;
  squeezeLeft = 0; totalBlinkCount = 0;
  deepBlinkCount = 0; normalBlinkCount = 0;
  lastEventLog = []; eventSendCursor = 0;
  lastPulseTime = -999; pulseActive = false; pendingAlertTime = -1;
}

function startDetectorCamera() {
  if (cameraStarted) return;
  cameraStarted = true;
  video = createCapture(VIDEO);
  video.size(320, 240);
  video.hide();
  faceMesh.detectStart(video, gotFaces);
}

// ================================================================
// Main loop
// ================================================================
function draw() {
  if (document.hidden || !cameraStarted || !isCalibrated) return;
  const safeDelta = Math.min(deltaTime, 100);

  // Debt rate for the selected mode (accumulation = real, instant = demo)
  const isInstantMode = DEV_INSTANT_MODE || selectedMode === "instant";
  const K_OUT = isInstantMode ? K_OUT_INSTANT : K_OUT_ACCUMULATE;

  // Set a blink task when debt is high (3 hard blinks to clear)
  if (debtD >= DEBT_ALERT_THRESHOLD && squeezeLeft === 0 && !isBlinking) {
    squeezeLeft = 3;
  }

  // EAR detection and repayment (only hard blinks repay a lot)
  if (faces && faces.length > 0 && faces[0] && faces[0].keypoints) {
    const kp = faces[0].keypoints;

    // Update once per new frame; blinks are defined in blink-core.js
    let blink = null;
    if (usedSeq !== faceSeq) {
      usedSeq = faceSeq;
      const e = BlinkCore.eyes(kp);
      blink = tracker.feed(e.l, e.r, millis(), e.pose);
      isBlinking = tracker.closed;
      earHistory.push(tracker.moving && !isBlinking ? openEAR : tracker.ear);   // Readings are unreliable while the head moves, so the drawn eye stays open
      if (earHistory.length > 3) earHistory.shift();
      smoothedEAR = earHistory.reduce((a, b) => a + b, 0) / earHistory.length;
    }

    if (blink) {
      totalBlinkCount++;
      timeWithoutBlinking = 0;
      const rw = blink.rw, debtBefore = debtD;
      if (rw > RW_DEEP_THRESHOLD) {
        // Hard blink: large repayment
        deepBlinkCount++;
        debtD = Math.max(0, debtD - REPAY_PER_DEEP_BLINK);
        if (squeezeLeft > 0) squeezeLeft--;
        logEvent("deep_blink", totalModeTimeNow(), rw, debtBefore, debtD);
      } else {
        // Normal or shallow blink: token repayment
        normalBlinkCount++;
        debtD = Math.max(0, debtD - K_IN_NORMAL);
        logEvent("normal_blink", totalModeTimeNow(), rw, debtBefore, debtD);
      }
      if (debtD < DEBT_ALERT_THRESHOLD) squeezeLeft = 0;
    } else if (isBlinking) {
      timeWithoutBlinking = 0;
    } else if (tracker.moving) {
      // Head is moving and the eyes cannot be read: pause the timer and debt, as when the face is away, so the user is not penalized
    } else {
      // Eyes open: debt builds up over time (rate set by the mode)
      timeWithoutBlinking += safeDelta / 1000;
      debtD = Math.min(D_MAX, debtD + K_OUT * safeDelta / 1000);
    }

  } else {
    // Face is away: reduce the timer slowly (no debt added)
    if (timeWithoutBlinking > 0) {
      timeWithoutBlinking -= safeDelta / 1000;
    }
  }

  // Reminder pulse (debt does not drive the screen directly; it triggers short pulses)
  const totalModeTime = (millis() - modeStartTime) / 1000;
  const graceOver = isInstantMode || (totalModeTime >= T_GRACE);

  // Extra trigger in instant mode: also fires when the blink rate is below average, for quick demos
  let instantTrigger = false;
  if (isInstantMode && graceOver) {
    const curRate = totalModeTime > 5 ? totalBlinkCount / (totalModeTime / 60) : 99;
    const baseRate = 60 / Math.max(avgBlinkInterval, 0.1);
    instantTrigger = curRate < baseRate;
  }

  // Start a new pulse if debt is above the threshold (or instant fires), the grace period is over, the interval has passed and no pulse is playing
  const debtHigh = debtD >= DEBT_ALERT_THRESHOLD;
  if (graceOver && !pulseActive &&
      (debtHigh || instantTrigger) &&
      (totalModeTime - lastPulseTime >= PULSE_INTERVAL)) {
    pulseActive = true;
    pulseStartTime = totalModeTime;
    lastPulseTime = totalModeTime;
    pendingAlertTime = totalModeTime;
    logEvent("alert_pulse", totalModeTime, 0, debtD, debtD);
  }

  // Effect strength during a pulse (0.5 s in, 1 s hold, 0.5 s out)
  let saturation = 100, brightness = 100;
  if (pulseActive) {
    const p = totalModeTime - pulseStartTime;  // Time since the pulse started
    let depth = 0; // 0 = normal, 1 = strongest
    if (p < 0.5)              depth = p / 0.5;                    // Fade in
    else if (p < 1.5)         depth = 1;                          // Hold
    else if (p < PULSE_DURATION) depth = (PULSE_DURATION - p) / 0.5; // Fade out
    else { pulseActive = false; depth = 0; }                     // End

    saturation = constrain(map(depth, 0, 1, 100, 20), 20, 100);
    brightness = constrain(map(depth, 0, 1, 100, 75), 75, 100);
  }
  // When debt is high but no pulse is playing, the screen stays normal, so people do not slowly get used to it

  // Send a message every 5 frames
  if (frameCount % 5 === 0) {
    // Send only events since the last message, to avoid lag from passing a large array
    const newEvents = lastEventLog.slice(eventSendCursor);
    eventSendCursor = lastEventLog.length;
    chrome.runtime.sendMessage({
      type: "FILTER_UPDATE",
      saturation, brightness,
      currentEAR: smoothedEAR,
      debt: debtD,
      timeWithoutBlinking,
      modeTime: totalModeTime,
      squeezeLeft,
      blinkCount: totalBlinkCount,
      // Debt model fields
      debtHigh: debtHigh,              // For the title bar: whether to show "Blink hard 💧"
      deepBlinkCount: deepBlinkCount,  // For CSV
      normalBlinkCount: normalBlinkCount,
      eventLogDelta: newEvents,        // For CSV: only new blink and reminder events
      activeMode: selectedMode
    });
  }
}

// Seconds since the current session started
function totalModeTimeNow() {
  return (millis() - modeStartTime) / 1000;
}

// Record an event (blink or reminder) for CSV export
function logEvent(type, t, rw, debtBefore, debtAfter) {
  lastEventLog.push({
    t: t,
    type: type,
    rw: rw,
    debtBefore: debtBefore,
    debtAfter: debtAfter,
    // If this is a hard blink and a reminder was waiting, work out the response delay
    responseLatency: (type === "deep_blink" && pendingAlertTime >= 0)
      ? (t - pendingAlertTime) : -1
  });
  if (type === "deep_blink") pendingAlertTime = -1; // Clear after the response
  if (lastEventLog.length > 2000) lastEventLog.shift();
}

function tryLoadCalibration() {
  chrome.storage.local.get(
    ['isCalibrated','customThreshold','avgBlinkInterval','alertThreshold',
     'openEAR','closedEAR','squeezeEAR','selectedMode','blinkCal'],
    (data) => {
      if (data.isCalibrated && data.blinkCal && data.blinkCal.v === BlinkCore.P.CAL_VERSION) {
        useCalibration(data);

        chrome.runtime.sendMessage({ type: "REQUEST_GLOBAL_STATE" }, (state) => {
          if (state) {
            debtD = state.debt || 0;
            timeWithoutBlinking = state.timeWithoutBlinking || 0;
            squeezeLeft = state.squeezeLeft || 0;
            totalBlinkCount = state.blinkCount || 0;
            modeStartTime = (state.modeTime && state.modeTime > 0)
              ? millis() - state.modeTime * 1000
              : millis();
          }
          startDetectorCamera();
        });
      } else {
        setTimeout(tryLoadCalibration, 2000);
      }
    }
  );
}
