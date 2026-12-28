let globalState = {
  selectedMode: "accumulation",
  isExpanded: false,
  panelLeft: "",
  panelTop: "",
  saturation: 100,
  brightness: 100,
  currentEAR: 0.25,
  debt: 0,
  timeWithoutBlinking: 0,
  modeTime: 0,
  squeezeLeft: 0,
  blinkCount: 0,
  squeezeEAR: 0.10,
  blinkRateSamples: [],
  interventionStyle: "vignette",   // Reminder: vignette (Fade) or blur
  rewardStyle: "confetti",         // Reward: confetti, ring or none
  rewardSeq: 0, rewardKind: "",    // Goes up by 1 for each reward; pages play it when they see the change
  previewSeq: 0, previewKind: "",  // Preview when a card is clicked in the panel
  streak: 0, awaiting: 0,          // In-time responses in a row; times the current reminder has shown
  // Debt model fields
  debtHigh: false,
  deepBlinkCount: 0,
  normalBlinkCount: 0,
  eventLogDelta: [],
  activeMode: "accumulation"
};

let saveTimeout = null;

// Reward rule: only a hard blink that answers a reminder earns a reward. Answering the first pulse (within 15 s) counts as in time; 3 in a row unlock the surprise
const EGG_STREAK = 3;
function handOutReward(events) {
  for (const e of events || []) {
    if (e.type === "alert_pulse") { globalState.awaiting = (globalState.awaiting || 0) + 1; if (globalState.awaiting > 1) globalState.streak = 0; }
    else if (e.type === "deep_blink" && globalState.awaiting > 0) {
      const inTime = globalState.awaiting === 1; globalState.awaiting = 0;
      globalState.streak = inTime ? (globalState.streak || 0) + 1 : 0;
      const egg = globalState.streak >= EGG_STREAK; if (egg) globalState.streak = 0;
      if (globalState.rewardStyle !== "none") { globalState.rewardKind = egg ? "egg" : globalState.rewardStyle; globalState.rewardSeq = (globalState.rewardSeq || 0) + 1; }
    }
  }
}

chrome.storage.local.get(['blinkyGlobalState'], (res) => {
  if (res.blinkyGlobalState) {
    globalState = Object.assign(globalState, res.blinkyGlobalState);
    // Up to 2.7 there was one list of four effects: move old confetti / ring settings to the reward
    if (globalState.interventionStyle === "confetti" || globalState.interventionStyle === "ring") {
      globalState.rewardStyle = globalState.interventionStyle; globalState.interventionStyle = "vignette";
    }
  }
});

function broadcastState(highFreqOnly = false) {
  if (highFreqOnly) {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0] && tabs[0].id) {
        chrome.tabs.sendMessage(tabs[0].id, { type: "GLOBAL_STATE_SYNC", state: globalState }, () => { if (chrome.runtime.lastError) {} });
      }
    });
  } else {
    chrome.tabs.query({}, (tabs) => {
      tabs.forEach(tab => {
        if (tab.id) {
          chrome.tabs.sendMessage(tab.id, { type: "GLOBAL_STATE_SYNC", state: globalState }, () => { if (chrome.runtime.lastError) {} });
        }
      });
    });
  }
  chrome.runtime.sendMessage({ type: "GLOBAL_STATE_SYNC", state: globalState }, () => { if (chrome.runtime.lastError) {} });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "FILTER_UPDATE") {
    globalState.saturation = msg.saturation; globalState.brightness = msg.brightness;
    globalState.currentEAR = msg.currentEAR; globalState.debt = msg.debt;
    globalState.timeWithoutBlinking = msg.timeWithoutBlinking; globalState.modeTime = msg.modeTime;
    globalState.squeezeLeft = msg.squeezeLeft; globalState.blinkCount = msg.blinkCount;
    if (msg.blinkRateSamples !== undefined) { globalState.blinkRateSamples = msg.blinkRateSamples; }
    // Forward the debt model fields
    if (msg.debtHigh         !== undefined) globalState.debtHigh         = msg.debtHigh;
    if (msg.deepBlinkCount   !== undefined) globalState.deepBlinkCount   = msg.deepBlinkCount;
    if (msg.normalBlinkCount !== undefined) globalState.normalBlinkCount = msg.normalBlinkCount;
    if (msg.eventLogDelta    !== undefined) globalState.eventLogDelta    = msg.eventLogDelta;
    if (msg.activeMode       !== undefined) globalState.activeMode       = msg.activeMode;
    handOutReward(msg.eventLogDelta);
    broadcastState(true);
    if (!saveTimeout) {
      saveTimeout = setTimeout(() => { chrome.storage.local.set({ blinkyGlobalState: globalState }); saveTimeout = null; }, 500);
    }
  }
  else if (msg.type === "SAVE_BLINK_SAMPLES") {
    globalState.blinkRateSamples = msg.blinkRateSamples; broadcastState(false); 
  }
  else if (msg.type === "STYLE_UPDATE") {
    if (msg.style  !== undefined) globalState.interventionStyle = msg.style;
    if (msg.reward !== undefined) globalState.rewardStyle = msg.reward;
    if (msg.preview) { globalState.previewKind = msg.preview; globalState.previewSeq = (globalState.previewSeq || 0) + 1; }
    broadcastState(false);
  }
  // Style and mode are separate: switching mode does not reset time or debt
  else if (msg.type === "STYLE_MODE_UPDATE") {
    globalState.selectedMode = msg.mode;
    broadcastState(false); 
  }
  else if (msg.type === "MODE_UPDATE") {
    globalState.selectedMode = msg.selectedMode;
    if (msg.squeezeEAR !== undefined) { globalState.squeezeEAR = msg.squeezeEAR; }
    globalState.debt = 0; globalState.timeWithoutBlinking = 0; globalState.modeTime = 0;
    globalState.saturation = 100; globalState.brightness = 100; globalState.squeezeLeft = 0;
    globalState.blinkCount = 0; globalState.blinkRateSamples = [];
    broadcastState(false); 
  }
  else if (msg.type === "UI_STATE_CHANGE") {
    if (msg.panelLeft !== undefined) globalState.panelLeft = msg.panelLeft;
    if (msg.panelTop !== undefined) globalState.panelTop = msg.panelTop;
    if (msg.isExpanded !== undefined) globalState.isExpanded = msg.isExpanded;
    broadcastState(false); 
  }
  else if (msg.type === "REQUEST_GLOBAL_STATE") {
    sendResponse(globalState);
  }
  // Reset the debt of the current session
  else if (msg.type === "RESTART_SESSION") {
    globalState.streak = 0; globalState.awaiting = 0;
    globalState.debt = 0; globalState.timeWithoutBlinking = 0; globalState.modeTime = 0;
    globalState.saturation = 100; globalState.brightness = 100; globalState.squeezeLeft = 0;
    globalState.blinkCount = 0; globalState.blinkRateSamples = [];
    let oldMode = globalState.selectedMode;
    globalState.selectedMode = "force_reset_engine"; broadcastState(false);
    setTimeout(() => { globalState.selectedMode = oldMode; broadcastState(false); }, 100);
  }
  else if (msg.type === "RESET_CALIBRATION") {
    globalState.streak = 0; globalState.awaiting = 0;
    globalState.debt = 0; globalState.timeWithoutBlinking = 0; globalState.modeTime = 0;
    globalState.saturation = 100; globalState.brightness = 100; globalState.squeezeLeft = 0;
    globalState.blinkCount = 0; globalState.blinkRateSamples = [];
    broadcastState(false);
  }
  // 2.7: keep the channel open only for messages that need a reply, otherwise Chrome logs an error on the extensions page
  return msg.type === "REQUEST_GLOBAL_STATE";
});