// ================================================================
// content.js  —  Blinky 网页注入层
// 负责：1. 注入悬浮窗  2. 注入检测 iframe  3. 视觉干预
// ================================================================


// 更新插件后，没刷新的旧网页已经和插件断开：安静停下，不报错
function tell(msg, cb) {
  try { if (!chrome.runtime?.id) return; const p = cb ? chrome.runtime.sendMessage(msg, r => { if (!chrome.runtime.lastError) cb(r); }) : chrome.runtime.sendMessage(msg); p?.catch?.(() => {}); } catch (e) {}
}

function initBlinky() {
  if (!document.body) { setTimeout(initBlinky, 100); return; }

  const detectorFrame = document.createElement('iframe');
  detectorFrame.src = chrome.runtime.getURL('detector.html');
  detectorFrame.style.cssText = `
    position:fixed;top:0;left:0;width:1px;height:1px;opacity:0.01;
    border:none;z-index:2147483646;pointer-events:none;
  `;
  detectorFrame.allow = "camera";

  const overlay = document.createElement('div');
  overlay.id = 'blinky-overlay';
  overlay.style.cssText = `
    position:fixed;top:0;left:0;width:100vw;height:100vh;
    pointer-events:none;z-index:2147483640;
  `;

  const centralPrompt = document.createElement('div');
  centralPrompt.id = 'xinliu-central-prompt';
  centralPrompt.style.cssText = `
    position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);
    z-index:2147483642;pointer-events:none;
    font:400 20px/1 'Blinky Nico',Arial,sans-serif;color:#fff;text-align:center;white-space:nowrap;
    background:rgba(13,13,13,.86);padding:15px 24px;border-radius:20px;
    border:1px solid rgba(255,255,255,.4);opacity:0;
  `;

  const PANEL_W_COLLAPSED = 134, PANEL_W_ALERT = 206, PANEL_W_EXPANDED = 347;   // 收起 / 收起且有提醒 / 展开
  const PANEL_H_TITLEBAR  = 48,  PANEL_H_CONTENT  = 587;
  const PANEL_H_COLLAPSED = 40;
  const PANEL_H_EXPANDED  = PANEL_H_TITLEBAR + PANEL_H_CONTENT;
  let isExpanded = false;

  const container = document.createElement('div');
  container.id = 'xinliu-container';
  container.style.cssText = `
    position:fixed;top:12px;right:12px;
    width:${PANEL_W_COLLAPSED}px;height:${PANEL_H_COLLAPSED}px;
    z-index:2147483647;border-radius:20px;overflow:hidden;
    box-shadow:0 18px 50px rgba(0,0,0,.28);
    transition:height 0.3s cubic-bezier(0.25,0.8,0.25,1),
               width  0.3s cubic-bezier(0.25,0.8,0.25,1),
               right  0.3s cubic-bezier(0.25,0.8,0.25,1),
               top    0.3s cubic-bezier(0.25,0.8,0.25,1);
  `;

  const titleBar = document.createElement('div');
  titleBar.style.cssText = `
    width:100%;height:${PANEL_H_TITLEBAR}px;
    background:transparent;
    display:flex;align-items:center;justify-content:flex-end;gap:7px;
    padding:0 15px;box-sizing:border-box;cursor:grab;user-select:none;
  `;
  titleBar.innerHTML = `
    <span id="blinky-title-label">Blinky</span>
    <button id="xinliu-toggle" title="Collapse or expand">−</button>
  `;
  const toggleBtn = titleBar.querySelector('#xinliu-toggle');
  titleBar.querySelector('#blinky-title-label').style.cssText =
    "color:rgba(255,255,255,.85);font:400 18px/1 'Blinky Nico','Courier New',monospace;letter-spacing:0;white-space:nowrap;transition:color .3s;";
  toggleBtn.style.cssText = `all:unset;box-sizing:border-box;width:27px;height:19px;border:1px solid #fff;border-radius:20px;
    color:#fff;cursor:pointer;font:16px/16px Arial,sans-serif;text-align:center;transition:background .2s;`;
  toggleBtn.addEventListener('mouseenter', () => { toggleBtn.style.background = 'rgba(0,214,110,.45)'; });
  toggleBtn.addEventListener('mouseleave', () => { toggleBtn.style.background = 'none'; });

  const panelIframe = document.createElement('iframe');
  panelIframe.src = chrome.runtime.getURL('panel.html');
  panelIframe.style.cssText = `
    width:100%;height:0px;border:none;display:block;
    background:transparent;color-scheme:light;visibility:hidden;pointer-events:none;
  `;
  panelIframe.allow = "camera";

  // 玻璃是独立底层：内容叠在它上面，不会被一起模糊
  const glassLayer = document.createElement('div');
  glassLayer.style.cssText = 'position:absolute;inset:0;border-radius:inherit;pointer-events:none;background:rgba(255,255,255,.12);';
  glassLayer.style.backdropFilter = glassBackdrop();
  titleBar.style.position = panelIframe.style.position = 'relative';
  container.appendChild(glassLayer);
  container.appendChild(titleBar);
  container.appendChild(panelIframe);
  container.appendChild(glassRim());
  installGlass([['blinky-lens-open', PANEL_W_EXPANDED, PANEL_H_EXPANDED], ['blinky-lens-shut', PANEL_W_COLLAPSED, PANEL_H_COLLAPSED], ['blinky-lens-alert', PANEL_W_ALERT, PANEL_H_COLLAPSED]]);
  document.body.appendChild(detectorFrame);
  document.body.appendChild(overlay);
  document.body.appendChild(centralPrompt);
  document.body.appendChild(container);

  // 位置一律记“离右边多远”：收起、展开时右上角不动，展开后也不会跑出屏幕
  let alertOn = false, wantRight = 12, wantTop = 12, lensTimer = null;
  const viewW = () => document.documentElement.clientWidth || window.innerWidth;
  const size = () => isExpanded ? [PANEL_W_EXPANDED, PANEL_H_EXPANDED] : [alertOn ? PANEL_W_ALERT : PANEL_W_COLLAPSED, PANEL_H_COLLAPSED];
  function place() {
    const [w, h] = size();
    container.style.left = 'auto';
    container.style.right = Math.max(0, Math.min(wantRight, viewW() - w)) + 'px';
    container.style.top = Math.max(0, Math.min(wantTop, window.innerHeight - h)) + 'px';
  }
  function readPosition(state) {
    const l = state.panelLeft, t = parseInt(state.panelTop);
    if (typeof l === 'string' && l.startsWith('r:')) wantRight = parseInt(l.slice(2)) || 0;
    else if (!isNaN(parseInt(l))) wantRight = Math.max(0, viewW() - parseInt(l) - size()[0]);   // 旧版记录
    if (!isNaN(t)) wantTop = t;
  }
  function refit() {
    // 折射贴图按尺寸生成：伸缩过程中只用磨砂，停稳后再加边缘折射
    glassLayer.style.backdropFilter = glassBackdrop();
    clearTimeout(lensTimer);
    lensTimer = setTimeout(() => { glassLayer.style.backdropFilter = glassBackdrop(isExpanded ? 'blinky-lens-open' : alertOn ? 'blinky-lens-alert' : 'blinky-lens-shut'); }, 340);
    container.style.width = size()[0] + 'px'; container.style.height = size()[1] + 'px';
    place();
  }
  window.addEventListener('resize', place);

  function applyExpanded(expand) {
    isExpanded = expand;
    refit();
    titleBar.style.height = (expand ? PANEL_H_TITLEBAR : PANEL_H_COLLAPSED) + 'px';
    if (expand) {
      panelIframe.style.visibility = 'visible';
      panelIframe.style.height = PANEL_H_CONTENT + 'px';
      panelIframe.style.pointerEvents = 'auto';
      toggleBtn.textContent = '−';
    } else {
      panelIframe.style.visibility = 'hidden';
      panelIframe.style.height = '0px';
      panelIframe.style.pointerEvents = 'none';
      toggleBtn.textContent = '+';
    }
  }

  toggleBtn.addEventListener('click', () => {
    applyExpanded(!isExpanded);
    tell({ type:"UI_STATE_CHANGE", isExpanded });
  });

  tell({ type:"REQUEST_GLOBAL_STATE" }, (state) => {
    if (!state) return;
    seen.reward = state.rewardSeq || 0; seen.preview = state.previewSeq || 0;
    readPosition(state);
    applyExpanded(state.isExpanded || false);
  });

  const seen = { reward: null, preview: null };
  const CONTAINER_MOTION = container.style.transition;
  let isDragging = false, dOffX = 0, dOffY = 0;
  titleBar.addEventListener('mousedown', (e) => {
    if (e.target.id === 'xinliu-toggle') return;
    isDragging = true;
    container.style.transition = 'none';
    dOffX = e.clientX - container.getBoundingClientRect().left;
    dOffY = e.clientY - container.getBoundingClientRect().top;
    titleBar.style.cursor = 'grabbing';
  });
  document.addEventListener('mousemove', (e) => {
    if (!isDragging) return;
    const nl = Math.max(0, Math.min(e.clientX - dOffX, viewW() - container.offsetWidth));
    const nt = Math.max(0, Math.min(e.clientY - dOffY, window.innerHeight - container.offsetHeight));
    wantRight = viewW() - nl - container.offsetWidth; wantTop = nt;
    place();
  });
  document.addEventListener('mouseup', () => {
    if (!isDragging) return;
    isDragging = false; titleBar.style.cursor = 'grab';
    container.style.transition = CONTAINER_MOTION;
    tell({ type:"UI_STATE_CHANGE", panelLeft: 'r:' + Math.round(wantRight), panelTop: Math.round(wantTop) });
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type !== "GLOBAL_STATE_SYNC" || !msg.state) return;
    const state = msg.state;
    if (!isDragging) { readPosition(state); place(); }
    if (state.isExpanded !== undefined && state.isExpanded !== isExpanded) {
      applyExpanded(state.isExpanded);
    }
    if (document.hidden) return;
    applyCue(state, overlay, centralPrompt);
    // 奖励和预览：序号变大才播放，刚打开网页时不补播
    const from = () => { const b = container.getBoundingClientRect(); return [b.left + (isExpanded ? 40 : b.width / 2), b.top + 24]; };
    if (seen.reward !== null && state.rewardSeq > seen.reward) BlinkyFX.play(state.rewardKind, from());
    if (seen.preview !== null && state.previewSeq > seen.preview) {
      if (state.previewKind === 'vignette' || state.previewKind === 'blur') previewCue(overlay, centralPrompt, state.previewKind);
      else BlinkyFX.play(state.previewKind, from());
    }
    seen.reward = state.rewardSeq || 0; seen.preview = state.previewSeq || 0;
    updateTitleAlert(state);  // 故事B：折叠态 titleBar 提醒
    if (alertOn !== !!state.debtHigh) { alertOn = !!state.debtHigh; if (!isExpanded) refit(); }   // 提醒时小条变长，放得下文字
  });

  document.addEventListener('visibilitychange', () => {
    paintCue(overlay, centralPrompt, 'vignette', 100);
    cue.now = cue.want = 100; cue.preview = 0;
  });
}

// ================================================================
// Part 2：提醒（盖住整个网页，2 秒后自动恢复）。奖励在 effects.js
// ================================================================
const cue = { want: 100, now: 100, raf: 0, preview: 0, style: 'vignette' };

function paintCue(overlay, prompt, style, sat) {
  const k = (100 - sat) / 100;   // 0 = 正常，0.8 = 最强
  overlay.style.background     = style === 'blur' || k < .01 ? 'none' : `radial-gradient(circle,transparent 35%,rgba(0,0,0,${k * 0.88}) 88%)`;
  overlay.style.backdropFilter = style === 'blur' && k >= .01 ? `blur(${k * 12}px)` : 'none';
  prompt.textContent = 'Blink hard once';
  prompt.style.display = k < .01 ? 'none' : 'block';
  prompt.style.opacity = Math.min(1, k / 0.5);
}

// 后台每秒只发约 12 次状态，这里补成逐帧，明暗变化才顺
function applyCue(state, overlay, prompt) {
  cue.style = state.interventionStyle === 'blur' ? 'blur' : 'vignette';
  cue.want = state.saturation != null ? state.saturation : 100;
  if (cue.raf || cue.preview || (cue.want >= 99.5 && cue.now >= 99.5)) return;
  const step = () => {
    cue.raf = 0; if (cue.preview) return;
    cue.now += (cue.want - cue.now) * 0.25; if (Math.abs(cue.want - cue.now) < 0.3) cue.now = cue.want;
    paintCue(overlay, prompt, cue.style, cue.now);
    if (cue.now < 100) cue.raf = requestAnimationFrame(step);
  };
  cue.raf = requestAnimationFrame(step);
}

// 点卡片时的预览，节奏与真实提醒相同：0.5 秒出现，1 秒停留，0.5 秒恢复
function previewCue(overlay, prompt, style) {
  const id = cue.preview = performance.now();
  const step = () => {
    if (cue.preview !== id) return;
    const p = (performance.now() - id) / 1000, d = p < .5 ? p / .5 : p < 1.5 ? 1 : p < 2 ? (2 - p) / .5 : 0;
    paintCue(overlay, prompt, style, 100 - 80 * d);
    if (p < 2) requestAnimationFrame(step); else { cue.preview = 0; cue.now = 100; }
  };
  requestAnimationFrame(step);
}

// 故事B：折叠态 titleBar 提醒 —— debt 高于阈值时显示 "Blink hard 💧"，白色闪动
// 注意：只改 titleBar 文字与颜色，不动任何布局/尺寸
function updateTitleAlert(state) {
  const label = document.getElementById('blinky-title-label');
  if (!label) return;

  // 注入闪动动画（只注入一次）
  if (!document.getElementById('blinky-title-css')) {
    const s = document.createElement('style');
    s.id = 'blinky-title-css';
    s.textContent = `
      @keyframes blinky-title-pulse {
        0%,100% { opacity:1; text-shadow:0 0 10px rgba(255,255,255,.75); }
        50%     { opacity:.25; text-shadow:none; }
      }
      .blinky-title-alert {
        animation: blinky-title-pulse 1s ease-in-out infinite;
      }
    `;
    document.head.appendChild(s);
  }

  if (state.debtHigh) {
    // 债务高 → 提示用力眨眼（不改布局，只换文字 + 白色闪动）
    if (label.textContent.trim() !== 'Blink hard 💧') {
      label.textContent = 'Blink hard 💧';
    }
    label.classList.add('blinky-title-alert');
    label.style.color = '#fff';
  } else {
    // 恢复正常
    if (label.textContent.trim() !== 'Blinky') {
      label.textContent = 'Blinky';
    }
    label.classList.remove('blinky-title-alert');
    label.style.color = 'rgba(255,255,255,.85)';
  }
}

initBlinky();
