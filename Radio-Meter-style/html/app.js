(() => {
  'use strict';
  const $ = id => document.getElementById(id);

  function fitScreen() {
    const wrap = document.querySelector('.display-scale-wrap');
    if (wrap) {
      $('nextion-screen').style.setProperty('--screen-scale', String(wrap.getBoundingClientRect().width / 800));
    }
  }
  new ResizeObserver(fitScreen).observe(document.querySelector('.display-scale-wrap'));
  fitScreen();

  const calLabels = [
    'Operating temp',
    'Disinfection temp',
    'Fan setpoint',
    'Maximum temp',
    'Minimum temp'
  ];

  const state = {
    page: 'welcome', // 'welcome' | 'startup' | 'home' | 'menu' | 'network' | 'datetime' | 'calib' | 'info' | 'history' | 'service' | 'disinfect'
    basicTab: 'dt',
    dimPct: 100,
    volPct: 100,
    sleepMin: 0,
    idleSec: 0,
    sleepDimmed: false,
    savedDimPct: 100,
    disRun: 0, disElap: 0, disGoal: 900,
    welTick: 0,
    bootLive: false, bootTarget: 14, bootStep: 0, bootPass: 0x3FFF, bootFail: 0, bootHold: 0, bootUserScroll: false,
    calTab: 'oper',
    svcTab: 'out',
    svcPumps: [false, false, false, false, true],
    svcFan: false, svcDrn: false, svcLedG: false, svcLedR: false,
    svcHMode: 0, svcHDuty: 0, svcHPer: 1000, svcHTon: 500, svcP130M: 0, svcP25A: 0,
    svcPt: ['--', '--', '--', '--'],
    svcSpi: '--', svcDs18: '--', svcWl: '--', svcP130: '--',
    svcEep: '--', svcP25: '--', svcU1: '--', svcU2: '--',
    timers: [0, 0],
    elapsed: [0, 0],
    selectedZone: 1,
    selectedPart: 'min',
    waterTenths: null,
    boardTenths: null,
    zoneATenths: null,
    zoneBTenths: null,
    editTargetTenths: 370, editingTarget: false,
    waterLevel: null,
    sensorMask: null,
    errorCode: '0000',
    fsmCode: '0000',
    // Network & USB
    netLocal: '--', netMask: '--', netServer: '--', netPort: '--',
    netTcp: 0, netCloud: 0, seenNet: false,
    usbNat: 0, usbCh376: 0, seenUsb: false,
    // Calibration W40..W4F
    calibText: Array(16).fill('--'),
    calibRaw: Array(5).fill(null),
    cfgSel: 0, cfgPending: false, cfgWant: null, cfgSentAt: 0, cfgResult: 0,
    cfgEntry: '0.0', cfgFresh: true, cfgDirty: false,
    saveFlashKind: null, saveFlashTimer: null,
    // Barcodes (16 slots + Operator ID + dumb-target routing)
    barcodes: Array(16).fill(''),
    bcOperator: '',
    bcTarget: 0, // 0=none, 1=Zone A, 2=Zone B, 3=Operator
    bcIdx: [0, 0],
    bcOpen: [false, false],
    // Run History (up to 20 records)
    // History / Session Run ('idle' | 'running' | 'paused' | 'done') per zone [A, B]
    runPhase: ['idle', 'idle'],
    hadTimer: [false, false],
    history: [],
    histFilter: 'all',
    // RTC offset (ms added to Date.now(); modified only when user explicitly clicks Save RTC)
    rtcOffsetMs: 0,
    rtcKind: 'time',
    rtcEditVals: [0, 0, 0]
  };

  function encodeTest1Frame(fc, payload) {
    const lenHex = payload.length.toString(16).toUpperCase().padStart(2, '0');
    const fcHex = fc.toString(16).toUpperCase().padStart(2, '0');
    let sum = 0x57 + fc + payload.length;
    for (let i = 0; i < payload.length; i++) sum += payload.charCodeAt(i);
    const lrc = ((-sum) & 0xff).toString(16).toUpperCase().padStart(2, '0');
    return `:W${fcHex}${lenHex}${payload}${lrc}`;
  }

  function formatRtcTimestamp14() {
    const d = new Date(Date.now() + state.rtcOffsetMs);
    const p2 = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
  }

  function sendBatchTimestamp(fc) {
    const frame = encodeTest1Frame(fc, formatRtcTimestamp14());
    $('uart-log').textContent = `TX -> LPC: ${frame}\\r\\n (${fc === 0x17 ? 'W17 Batch Start' : 'W18 Batch Done'})`;
  }

  function decodeAndVerifyFrame(raw) {
    const line = raw.replace(/\r?\n$/, '');
    if (!line.startsWith(':W') || line.length < 8) return { ok: false, reason: 'Sai header :W' };
    if (!/^:W[0-9A-Fa-f]{4}/.test(line)) return { ok: false, reason: 'Sai mã hex FC/LEN' };
    const fc = parseInt(line.slice(2, 4), 16);
    const len = parseInt(line.slice(4, 6), 16);
    if (!Number.isFinite(fc) || !Number.isFinite(len) || len > 32 || line.length !== 8 + len) {
      return { ok: false, reason: 'Sai độ dài khung (LEN <= 32)' };
    }
    const payload = line.slice(6, 6 + len);
    if (/[^\x20-\x7e]/.test(payload)) return { ok: false, reason: 'Payload chứa byte ngoài ASCII 0x20..0x7E' };
    if (!/^[0-9A-Fa-f]{2}$/.test(line.slice(6 + len, 8 + len))) return { ok: false, reason: 'Sai hex LRC' };
    const rxLrc = parseInt(line.slice(6 + len, 8 + len), 16);
    let sum = 0x57 + fc + len;
    for (let i = 0; i < payload.length; i++) sum += payload.charCodeAt(i);
    if (((sum + rxLrc) & 0xff) !== 0) {
      return { ok: false, reason: `Sai LRC (cần ${((-sum) & 0xff).toString(16).toUpperCase().padStart(2, '0')})` };
    }
    return { ok: true, fc, payload };
  }

  const isValidInt32 = p => p.length <= 11 && /^-?\d{1,10}$/.test(p) && Math.abs(Number(p)) <= 2147483647;
  const isValidIpv4 = p => /^\d{1,3}(\.\d{1,3}){3}$/.test(p) && p.split('.').every(v => Number(v) <= 255);

  function tempColorClass(tenths) {
    if (tenths === null) return '';
    if (tenths < 350) return 'temp-blue';
    if (tenths < 370) return 'temp-green';
    if (tenths <= 400) return 'temp-yellow';
    return 'temp-red';
  }

  function showPage(name) {
    const pages = ['welcome', 'startup', 'home', 'menu', 'network', 'datetime', 'calib', 'info', 'history', 'service', 'disinfect'];
    if (!pages.includes(name)) return;
    const prevPage = state.page;
    state.page = name;
    state.idleSec = 0;
    if (name === 'service' && prevPage !== 'service') {
      sendServiceCmd(0x60, '0001', 'Enter Service Mode (STANDBY freeze & takeover)');
    } else if (prevPage === 'service' && name !== 'service') {
      state.svcPumps.fill(false);
      state.svcFan = false; state.svcDrn = false; state.svcLedG = false; state.svcLedR = false;
      state.svcHMode = 0; state.svcHDuty = 0;
      sendServiceCmd(0x60, '0000', 'Exit Service Mode (STOP ALL, stay STANDBY)');
    }
    $('nextion-screen').classList.toggle('is-startup', name === 'welcome' || name === 'startup');
    pages.forEach(p => { $(`page-${p}`).hidden = p !== name; });
    document.querySelectorAll('.studio-tab').forEach(tab => {
      tab.classList.toggle('is-active', tab.dataset.goto === name);
    });
    if (name === 'welcome') {
      state.welTick = 0;
    } else if (name === 'startup') {
      state.bootStep = 0;
      state.bootHold = 0;
      state.bootUserScroll = false;
      renderStartup();
    }
    const opBtn = $('btn-footer-op');
    if (opBtn) opBtn.hidden = name !== 'home';
    if (name !== 'home') state.bcTarget = 0;
    const logsBtn = $('btn-data-logs');
    if (logsBtn) logsBtn.classList.toggle('is-active', name === 'history');
    const primBtn = $('btn-footer-primary');
    const primIcon = $('footer-primary-icon');
    const primLabel = $('footer-primary-label');
    const secBtn = $('btn-footer-secondary');
    const secIcon = $('footer-secondary-icon');
    const secLabel = $('footer-secondary-label');
    if (name === 'home') {
      primBtn.dataset.goto = 'menu'; primIcon.textContent = '▶'; primLabel.textContent = 'Menu';
      secBtn.hidden = true;
    } else if (name === 'info' || name === 'history' || name === 'service' || name === 'disinfect') {
      primBtn.dataset.goto = 'home'; primIcon.textContent = '◀'; primLabel.textContent = 'Home';
      secBtn.hidden = false;
      secBtn.dataset.goto = 'menu'; secIcon.textContent = '▶'; secLabel.textContent = 'Menu';
    } else {
      primBtn.dataset.goto = 'home'; primIcon.textContent = '◀'; primLabel.textContent = 'Home';
      secBtn.hidden = true;
    }
  }

  function renderTimers() {
    const fmt = s => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    state.timers.forEach((goal, idx) => {
      const phase = state.runPhase[idx];
      const elap = state.elapsed[idx];
      const shown = phase === 'idle' ? goal : elap;
      const el = $(`timer-${idx}`);
      el.querySelector('.t-min').textContent = String(Math.floor(shown / 60)).padStart(2, '0');
      el.querySelector('.t-sec').textContent = String(shown % 60).padStart(2, '0');
      const isSel = idx === state.selectedZone;
      el.classList.toggle('is-selected', isSel);
      el.querySelector('.t-min').classList.toggle('is-part-active', isSel && state.selectedPart === 'min');
      el.querySelector('.t-sec').classList.toggle('is-part-active', isSel && state.selectedPart === 'sec');

      const capEl = $(`time-cap-${idx}`);
      if (capEl) {
        capEl.textContent = phase === 'idle' ? 'TIME' : (goal > 0 ? `TARGET ${fmt(goal)}` : 'ELAPSED');
      }
    });
  }

  function renderHeaderIcons(waterFresh, levelFresh, netFresh, usbFresh) {
    // 1. Water Level SVG beaker (W1E only, blue fill)
    const known = levelFresh && state.waterLevel >= 0;
    const lvl = known ? state.waterLevel : 0;
    const tone = known ? 'blue' : 'neutral';
    const pal = {
      neutral: ['#718D9F', '#A4B7C2', '#819DAE'],
      blue:    ['#279EFA', '#8CD8FF', '#54BAFF']
    }[tone];
    const stroke = known ? '#BDF7FF' : '#7E98AE';
    let wlSvg = '';
    if (lvl > 0) {
      const top = 35 - lvl * 8;
      wlSvg += `<rect x="12" y="${top}" width="28" height="${35 - top}" fill="${pal[0]}"/>`;
      wlSvg += `<rect x="12" y="${top}" width="28" height="2" fill="${pal[1]}"/>`;
      wlSvg += `<rect x="12" y="${top + 2}" width="3" height="${33 - top}" fill="${pal[2]}"/>`;
    }
    wlSvg += `<path d="M9 5 V35 L12 38 H40 L43 35 V5 M7 5 H12 M40 5 H45" fill="none" stroke="${stroke}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`;
    wlSvg += `<path d="M37 11 H42 M37 19 H42 M37 27 H42" stroke="${stroke}" stroke-width="1.8" stroke-linecap="round"/>`;
    if (!known) wlSvg += `<line x1="21" y1="22" x2="31" y2="22" stroke="#A4B7C2" stroke-width="2.6" stroke-linecap="round"/>`;
    else if (lvl === 0) wlSvg += `<line x1="15" y1="33" x2="37" y2="33" stroke="#F3B563" stroke-width="2.6" stroke-linecap="round"/>`;
    $('icon-wl').innerHTML = wlSvg;

    // 2. USB 1 & USB 2 SVGs
    const drawUsb = (id, kind) => {
      if (!usbFresh) {
        $(id).innerHTML = `<rect x="4" y="7" width="26" height="14" rx="2.5" fill="none" stroke="#738EAD" stroke-width="1.8"/><rect x="9" y="11" width="16" height="6" fill="none" stroke="#738EAD" stroke-width="1.6"/><text x="27" y="10" fill="#F2C14E" font-size="11" font-weight="800">?</text>`;
      } else if (kind === 0) {
        $(id).innerHTML = `<rect x="4" y="7" width="26" height="14" rx="2.5" fill="none" stroke="#9AB7D8" stroke-width="1.8"/><rect x="9" y="11" width="16" height="6" fill="none" stroke="#9AB7D8" stroke-width="1.6"/>`;
      } else if (kind === 1) {
        $(id).innerHTML = `<rect x="10" y="2" width="14" height="7.5" fill="none" stroke="#4CC3FF" stroke-width="1.8" stroke-linejoin="round"/><rect x="13" y="4.3" width="2.5" height="2.5" fill="none" stroke="#4CC3FF" stroke-width="1.5"/><rect x="18.5" y="4.3" width="2.5" height="2.5" fill="none" stroke="#4CC3FF" stroke-width="1.5"/><rect x="7" y="9.5" width="20" height="14.5" rx="5" fill="none" stroke="#4CC3FF" stroke-width="1.8"/><ellipse cx="17" cy="16.8" rx="5.5" ry="4.2" fill="none" stroke="#4CC3FF" stroke-width="1.6"/>`;
      } else {
        $(id).innerHTML = `<g transform="translate(3,1) scale(1.1667,1)" fill="none" stroke="#4CC3FF" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><polygon points="3.2,5.2 6.5,4 19.8,4.2 21.4,5.6 19.6,11.4 13.8,11.4 12.2,12.2 11.6,14.2 10,14.4 8.2,20.6 5.8,21.4 3.8,20.2 5.8,12 2.8,9.6 2.4,6.8"/><line x1="4.4" y1="7.2" x2="18.6" y2="7.2"/><path d="M10.6 11.5 A1.6 1.6 0 0 1 11.8 14.3"/></g>`;
      }
    };
    drawUsb('icon-usba', state.usbNat);
    drawUsb('icon-usbb', state.usbCh376);

    // 3. Wi-Fi SVG (fuller concentric 100° arcs matching Nextion sprite)
    const wState = netFresh ? state.netCloud : 0;
    const wCol = ['#7C93B0', '#F4F8FF', '#FF8A65', '#56EA8A'][wState] || '#7C93B0';
    let wSvg = `<path d="M3.74 11.22 A16 16 0 0 1 28.26 11.22 M7.57 14.43 A11 11 0 0 1 24.43 14.43 M11.25 17.51 A6.2 6.2 0 0 1 20.75 17.51" fill="none" stroke="${wCol}" stroke-width="2.7" stroke-linecap="round"/><circle cx="16" cy="21.5" r="2.7" fill="${wCol}"/>`;
    if (wState === 0) wSvg += `<line x1="5" y1="22" x2="27" y2="3" stroke="#FF6B7B" stroke-width="2.2" stroke-linecap="round"/>`;
    else if (wState === 2) wSvg += `<text x="24" y="10" fill="#FFD166" font-size="11" font-weight="800">!</text>`;
    $('icon-wifi').innerHTML = wSvg;
  }

  function clearSaveFlash(skipRender = false) {
    if (state.saveFlashTimer) {
      clearTimeout(state.saveFlashTimer);
      state.saveFlashTimer = null;
    }
    state.saveFlashKind = null;
    if (!skipRender) renderAll();
  }

  function triggerSaveFlash(kind, skipRender = false) {
    if (state.saveFlashTimer) {
      clearTimeout(state.saveFlashTimer);
      state.saveFlashTimer = null;
    }
    state.saveFlashKind = kind;
    state.saveFlashTimer = setTimeout(() => {
      state.saveFlashTimer = null;
      state.saveFlashKind = null;
      renderAll();
    }, 2000);
    if (!skipRender) renderAll();
  }

  function renderAll() {
    const now = Date.now();
    const waterFresh = state.waterTenths !== null;
    const boardFresh = state.boardTenths !== null;
    const zoneAFresh = state.zoneATenths !== null;
    const zoneBFresh = state.zoneBTenths !== null;
    const levelFresh = state.waterLevel !== null;
    const netFresh = state.seenNet;
    const usbFresh = state.seenUsb;

    // 3s LPC write confirmation timeout
    if (state.cfgPending && (now - state.cfgSentAt) >= 3000) {
      const wasHomeW40 = state.cfgSel === 0;
      state.cfgPending = false;
      state.cfgResult = 2;
      if (wasHomeW40) triggerSaveFlash('err', true);
    }

    const cntA = state.barcodes.slice(0, 8).filter(Boolean).length;
    const cntB = state.barcodes.slice(8, 16).filter(Boolean).length;
    $('bags-a').textContent = `${cntA}/8`;
    $('bags-b').textContent = `${cntB}/8`;

    // 1. Bath Temp (W12 — strictly read-only)
    const shownBath = waterFresh ? state.waterTenths : null;
    $('bath-temp').textContent = shownBath === null ? '--' : (shownBath / 10).toFixed(1);
    const box = $('temp-box');
    box.classList.remove('temp-blue', 'temp-green', 'temp-yellow', 'temp-red');
    if (shownBath !== null) box.classList.add(tempColorClass(shownBath));

    // 2. Dedicated Setpoint (W40)
    const shownSp = state.editingTarget ? state.editTargetTenths : state.calibRaw[0];
    $('sp-val').textContent = shownSp === null ? '--' : (shownSp / 10).toFixed(1);
    $('sp-box').classList.toggle('is-editing', state.editingTarget);

    // 3. Zone A / Zone B Temps (W14 / W15 cached in state; kept for subpages/logging)

    let statusMsg = 'Ready';
    let calMsg = 'Tap tile to edit';
    if (state.editingTarget) statusMsg = 'Tap Save';
    if (state.cfgPending) { statusMsg = 'Waiting LPC...'; calMsg = 'Waiting LPC readback...'; }
    else if (state.cfgResult === 1) { statusMsg = 'Confirmed'; calMsg = 'Confirmed by LPC'; }
    else if (state.cfgResult === 2) { statusMsg = 'No confirm'; calMsg = 'No confirmation. Retry.'; }
    else if (state.cfgResult === 3) { statusMsg = 'Out of range'; calMsg = 'Range: -99.9 to 999.9'; }
    else if (state.cfgResult === 4) { statusMsg = 'Adjust SP first'; calMsg = 'Enter a value first'; }
    $('save-notice').textContent = statusMsg;
    const saveBtn = $('btn-save');
    if (saveBtn) {
      const isWait = state.cfgPending && state.cfgSel === 0;
      saveBtn.classList.toggle('is-wait', isWait);
      saveBtn.classList.toggle('is-flash-ok', !isWait && state.saveFlashKind === 'ok');
      saveBtn.classList.toggle('is-flash-err', !isWait && state.saveFlashKind === 'err');
      saveBtn.textContent = isWait ? '...' : state.saveFlashKind === 'ok' ? '✓' : state.saveFlashKind === 'err' ? '✕' : 'Save';
    }
    $('cal-oper-status').textContent = calMsg;
    if (!$('cal-modal').hidden) {
      $('cal-modal-conf').textContent = state.calibText[state.cfgSel];
      $('cal-modal-notice').textContent = calMsg;
    }

    // 4. Independent Zone A / Zone B Play / Stop / Pause (Done + Blue Continue) / Done medallions
    const tempOk = state.waterTenths === null || state.waterTenths > 350;
    ['a', 'b'].forEach((tag, idx) => {
      const btn = $(`btn-play-${tag}`);
      const pauseStack = $(`pause-stack-${tag}`);
      const doneBtn = $(`btn-done-${tag}`);
      const contBtn = $(`btn-cont-${tag}`);
      const phase = state.runPhase[idx];
      btn.classList.remove('is-running', 'is-done', 'is-locked');
      if (phase === 'paused') {
        const allowCont = (state.fsmCode === '0000' || state.fsmCode === '0002' || state.fsmCode === '0006') && tempOk;
        btn.hidden = true;
        if (pauseStack) pauseStack.hidden = false;
        if (doneBtn) doneBtn.disabled = false;
        if (contBtn) {
          contBtn.disabled = !allowCont;
          contBtn.classList.toggle('is-locked', !allowCont);
        }
      } else {
        if (pauseStack) pauseStack.hidden = true;
        btn.hidden = false;
        if (phase === 'running') {
          btn.disabled = false;
          btn.classList.add('is-running');
        } else if (phase === 'done') {
          btn.disabled = false;
          btn.classList.add('is-done');
        } else if ((state.fsmCode === '0000' || state.fsmCode === '0002' || state.fsmCode === '0006') && tempOk) {
          btn.disabled = false;
        } else {
          btn.disabled = true;
          btn.classList.add('is-locked');
        }
      }
    });

    // Header, Icons & Footer
    renderHeaderIcons(waterFresh, levelFresh, netFresh, usbFresh);
    const homeStopBtn = $('btn-home-stop-all');
    if (homeStopBtn) {
      const isStby = state.fsmCode === '0004';
      homeStopBtn.textContent = isStby ? 'WAKE UP' : 'STOP ALL';
      homeStopBtn.classList.toggle('is-wake', isStby);
      homeStopBtn.classList.toggle('is-stop', !isStby);
    }
    const alertBadge = $('logs-alert-badge');
    const errRaw = parseInt(state.errorCode, 16) || 0;
    if (alertBadge) {
      alertBadge.hidden = !(state.fsmCode === '0003' || state.fsmCode === '0006' || (errRaw & 0x7FFF) !== 0);
    }

    $('info-board-temp').textContent = boardFresh ? `${(state.boardTenths / 10).toFixed(1)} C` : '--';

    const netLabels = ['Cloud: Offline', 'Cloud: Wi-Fi', 'Cloud: Error', 'Cloud: Online'];
    const netText = netFresh ? (netLabels[state.netCloud] || 'Cloud: Offline') : 'Cloud: Waiting';
    $('net-badge-text').textContent = netText;
    $('net-badge').classList.toggle('is-online', netFresh && state.netCloud === 3);
    $('net-badge').classList.toggle('is-warn', netFresh && state.netCloud === 1);

    // Network page (strictly "Waiting" when W20 unseen)
    $('net-local-ip').textContent = state.netLocal;
    $('net-subnet-mask').textContent = state.netMask;
    $('net-server-ip').textContent = state.netServer;
    $('net-server-port').textContent = state.netPort;
    if (!netFresh) {
      $('net-wifi-pill').textContent = 'Waiting';
      $('net-wifi-pill').className = 'status-pill is-wait';
      $('net-tcp-pill').textContent = 'Waiting';
      $('net-tcp-pill').className = 'status-pill is-wait';
      $('net-cloud-pill').textContent = 'Waiting';
      $('net-cloud-pill').className = 'status-pill is-wait';
      $('net-cloud-desc').textContent = 'Waiting for network data.';
    } else {
      const wifiOk = state.netCloud > 0;
      const tcpOk = state.netTcp === 1;
      $('net-wifi-pill').textContent = wifiOk ? 'Connected' : 'Offline';
      $('net-wifi-pill').className = 'status-pill ' + (wifiOk ? 'is-ok' : 'is-bad');
      $('net-tcp-pill').textContent = tcpOk ? 'Connected' : 'Offline';
      $('net-tcp-pill').className = 'status-pill ' + (tcpOk ? 'is-ok' : 'is-bad');
      const cldMeta = [
        ['Offline', 'is-bad', 'Wi-Fi is not connected.'],
        ['Wi-Fi', 'is-warn', 'Wi-Fi linked; waiting for cloud confirmation.'],
        ['Error', 'is-bad', 'Cloud connection error.'],
        ['Online', 'is-ok', 'Two-way cloud connection confirmed.']
      ][state.netCloud] || ['Offline', 'is-bad', 'Wi-Fi is not connected.'];
      $('net-cloud-pill').textContent = cldMeta[0];
      $('net-cloud-pill').className = 'status-pill ' + cldMeta[1];
      $('net-cloud-desc').textContent = cldMeta[2];
    }

    // Calibration tabs
    [0, 1, 2, 3, 4].forEach(i => { $(`cal-v${i}`).textContent = state.calibText[i]; });
    for (let s = 1; s <= 4; s++) {
      $(`sens-off-${s}`).textContent = state.calibText[5 + (s - 1) * 2];
      $(`sens-r-${s}`).textContent = state.calibText[6 + (s - 1) * 2];
    }
    $('pid-kp').textContent = state.calibText[13];
    $('pid-ti').textContent = state.calibText[14];
    $('pid-td').textContent = state.calibText[15];

    // Inline Barcodes, History, Disinfection, Display/Sound & Service Mode
    renderZoneBarcodeOverlays();
    renderHistory();
    renderDisinfect();
    renderBasicAv();
    renderService();
  }

  function renderService() {
    for (let i = 0; i < 5; i++) {
      const btn = $(`svc-p${i + 1}`);
      if (!btn) continue;
      btn.textContent = `P${i + 1}: ${state.svcPumps[i] ? 'ON' : 'OFF'}`;
      btn.classList.toggle('is-on', state.svcPumps[i]);
    }
    const aux = [
      ['svc-fan', 'Fan P1.29', state.svcFan, 'is-on'],
      ['svc-drn', 'Drain P1.10', state.svcDrn, 'is-on'],
      ['svc-ledg', 'Run LED', state.svcLedG, 'is-on'],
      ['svc-ledr', 'Fault LED', state.svcLedR, 'is-fault-on']
    ];
    aux.forEach(([id, lbl, on, cls]) => {
      const el = $(id);
      if (!el) return;
      el.textContent = `${lbl}: ${on ? 'ON' : 'OFF'}`;
      el.classList.toggle(cls, on);
    });
    const modeLabel = state.svcHMode === 1 ? `Direct PWM | Duty: ${state.svcHDuty}%`
      : (state.svcHMode === 2 ? `Dual | ${state.svcHDuty}% | ${state.svcHPer}/${state.svcHTon}ms` : 'OFF | Duty: 0%');
    $('svc-heat-stat').textContent = `Mode: ${modeLabel}`;
    if (document.activeElement !== $('svc-per-in')) $('svc-per-in').value = String(state.svcHPer);
    if (document.activeElement !== $('svc-ton-in')) $('svc-ton-in').value = String(state.svcHTon);
    document.querySelectorAll('.svc-heat-btn').forEach(b => {
      const pay = b.dataset.svcheat;
      const m = Number(pay[0]);
      const d = Number(pay.slice(1));
      b.classList.toggle('is-primary', m === 2 ? state.svcHMode === 2 : (state.svcHMode === m && state.svcHDuty === d));
    });
    for (let i = 0; i < 4; i++) $(`svc-pt${i}`).textContent = state.svcPt[i];
    $('svc-spi').textContent = state.svcSpi;
    $('svc-ds18').textContent = state.svcDs18;
    $('svc-wl').textContent = state.svcWl;
    $('svc-p130').textContent = state.svcP130;
    $('svc-eep').textContent = state.svcEep;
    $('svc-p25').textContent = state.svcP25;
    if ($('svc-p25-arm')) $('svc-p25-arm').classList.toggle('is-primary', state.svcP25A === 1);
    if ($('svc-p25-dis')) $('svc-p25-dis').classList.toggle('is-primary', state.svcP25A !== 1);
    $('svc-u1').textContent = state.svcU1;
    $('svc-u2').textContent = state.svcU2;
    renderStartup();
  }

  const bootItems = [
    { msg: 'Checking Temperature Sensors...' },
    { msg: 'Checking Board Temp Sensor...' },
    { msg: 'Checking Water Level Sensor...' },
    { msg: 'Checking Current Sensor...' },
    { msg: 'Checking Memory...' },
    { msg: 'Checking Safety Guard...' },
    { msg: 'Checking Cooling Fan...' },
    { msg: 'Checking Pump 1...' },
    { msg: 'Checking Pump 2...' },
    { msg: 'Checking Pump 3...' },
    { msg: 'Checking Pump 4...' },
    { msg: 'Checking Pump 5...' },
    { msg: 'Checking Heater...' },
    { msg: 'Checking Communication Bus...' }
  ];

  function renderStartup() {
    const total = bootItems.length;
    const pct = state.bootStep >= total ? 100 : Math.floor((state.bootStep * 100) / total);
    $('boot-pct').textContent = `${pct}%`;
    const bar = $('boot-bar');
    bar.style.width = `${pct}%`;
    bar.classList.toggle('is-pass', state.bootStep >= total && state.bootFail === 0);
    bar.classList.toggle('is-warn', state.bootStep >= total && state.bootFail > 0);
    if (state.bootStep < total) {
      $('boot-msg').textContent = bootItems[state.bootStep].msg;
    } else if (state.bootFail === 0) {
      $('boot-msg').textContent = `All ${total} hardware checks PASSED`;
    } else {
      const badPumps = [];
      for (let p = 0; p < 5; p++) {
        if ((state.bootFail >> (7 + p)) & 1) badPumps.push(`P${p + 1}`);
      }
      $('boot-msg').textContent = badPumps.length
        ? `Pump FAULT: ${badPumps.join(' ')}`
        : 'Hardware fault detected (check list)';
    }

    const listEl = $('startup-list');
    if (listEl && !state.bootUserScroll) {
      const topIdx = Math.max(0, Math.min(7, state.bootStep - 5));
      listEl.scrollTop = topIdx * 35;
      const rangeEl = $('boot-range');
      if (rangeEl) rangeEl.textContent = `Items ${topIdx + 1}-${topIdx + 7} / ${total}`;
    }

    for (let idx = 0; idx < total; idx++) {
      const stEl = $(`boot-st-${idx}`);
      const spEl = $(`boot-sp-${idx}`);
      if (!stEl) continue;
      stEl.className = 'st-ico';
      stEl.textContent = '';
      if (spEl) {
        spEl.className = 'st-spec';
        spEl.textContent = 'WAITING';
      }
      if (idx < state.bootStep) {
        const isFail = ((state.bootFail >> idx) & 1) === 1;
        const isPass = ((state.bootPass >> idx) & 1) === 1;
        if (isFail) {
          stEl.textContent = '✕';
          stEl.classList.add('is-fail');
          if (spEl) {
            spEl.classList.add('is-fail');
            spEl.textContent = 'FAIL';
          }
        } else if (isPass) {
          stEl.textContent = '✓';
          stEl.classList.add('is-pass');
          if (spEl) {
            spEl.classList.add('is-pass');
            spEl.textContent = 'PASS';
          }
        } else {
          stEl.textContent = '!';
          stEl.classList.add('is-warn');
          if (spEl) {
            spEl.classList.add('is-warn');
            spEl.textContent = 'WARN';
          }
        }
      } else if (idx === state.bootStep) {
        stEl.classList.add('is-check');
        if (spEl) {
          spEl.classList.add('is-check');
          spEl.textContent = 'CHECKING...';
        }
      } else {
        stEl.classList.add('is-wait');
      }
    }
  }

  function renderBasicAv() {
    const dimSl = $('dim-slider');
    const volSl = $('vol-slider');
    const muteBtn = $('btn-vol-mute');
    const scr = $('nextion-screen');
    if (dimSl) {
      dimSl.value = String(state.dimPct);
      dimSl.style.setProperty('--pct', `${Math.max(0, Math.min(100, ((state.dimPct - 10) / 90) * 100))}%`);
      dimSl.style.setProperty('--thumb-dot', '#0b5ed7');
    }
    if (volSl) {
      volSl.value = String(state.volPct);
      volSl.style.setProperty('--pct', `${state.volPct}%`);
      volSl.style.setProperty('--thumb-dot', state.volPct === 0 ? '#7c92ad' : '#0b5ed7');
    }
    if (muteBtn) {
      muteBtn.classList.toggle('is-muted', state.volPct === 0);
      muteBtn.textContent = state.volPct === 0 ? 'Muted' : 'Mute';
    }
    if (scr) scr.style.filter = `brightness(${0.22 + 0.78 * (state.dimPct / 100)})`;
    const slpOv = $('sleep-overlay');
    if (slpOv) slpOv.hidden = !state.sleepDimmed;
    const slpEl = $('slp-val');
    if (slpEl) slpEl.textContent = state.sleepMin === 0 ? 'OFF' : `${state.sleepMin} min`;
  }

  function restoreSleepDim(updateBasic = true) {
    if (state.sleepDimmed) {
      state.dimPct = state.savedDimPct;
      state.sleepDimmed = false;
      const slpOv = $('sleep-overlay');
      if (slpOv) slpOv.hidden = true;
      if (updateBasic) renderBasicAv();
    }
    state.idleSec = 0;
  }

  function renderDisinfect() {
    const bath = $('dis-bath-temp');
    const sp = $('dis-sp-temp');
    const phase = $('dis-phase');
    const clk = $('dis-clock');
    const fill = $('dis-prog-fill');
    const water = $('dis-water-text');
    const hold = $('dis-hold-val');
    const act = $('btn-dis-action');
    if (!bath) return;
    bath.textContent = state.waterTenths === null ? '--' : (state.waterTenths / 10).toFixed(1);
    sp.textContent = state.calibRaw[1] === null ? '65.0' : (state.calibRaw[1] / 10).toFixed(1);
    water.textContent = state.waterLevel === null
      ? 'Water Level: Waiting'
      : `Water Level: ${state.waterLevel}/3 (${state.waterLevel >= 2 ? 'Ready' : 'Too Low'})`;
    hold.textContent = `${Math.round(state.disGoal / 60)} min`;
    clk.textContent = `${String(Math.floor(state.disElap / 60)).padStart(2, '0')}:${String(state.disElap % 60).padStart(2, '0')}`;
    const pct = state.disGoal > 0 ? Math.min(100, (state.disElap / state.disGoal) * 100) : 0;
    fill.style.width = `${pct}%`;
    fill.classList.toggle('is-done', state.disRun === 2);
    act.className = 'dis-action-btn';
    if (state.disRun === 1) {
      phase.textContent = 'DISINFECTING...';
      act.textContent = 'Stop Disinfection';
      act.classList.add('is-stop');
    } else if (state.disRun === 2) {
      phase.textContent = 'CYCLE COMPLETE';
      act.textContent = 'Reset Cycle';
      act.classList.add('is-done');
    } else {
      phase.textContent = 'IDLE - READY';
      act.textContent = 'Start Disinfection';
    }
  }

  function decodeErrorMask(hexStr) {
    const raw = (parseInt(hexStr || '0', 16) || 0) & 0xFFFF;
    const isError = ((raw & 0x4C00) !== 0)
      || ((raw & 0x0180) === 0x0180)
      || ((raw & 0x0060) === 0x0060)
      || ((raw & 0x0003) === 0x0003);
    const isWarning = !isError && ((raw & 0x7FFF) !== 0);
    const tags = [];
    if (raw & 0x0400) tags.push('WL (Low water)');
    if (raw & 0x0800) tags.push('Trip (P2.5/Overtemp)');
    if (raw & 0x4000) tags.push('ADC (P1.30)');
    const tPair = raw & 0x0003;
    if (tPair === 3) tags.push('T1+T2 (Bath sensors)');
    else if (tPair === 1) tags.push('T1 (Bath main)');
    else if (tPair === 2) tags.push('T2 (Bath ref)');
    const pA = (raw >> 5) & 0x03;
    if (pA === 3) tags.push('P1+P2 (Zone A pumps)');
    else if (pA === 1) tags.push('P1 (Zone A)');
    else if (pA === 2) tags.push('P2 (Zone A)');
    const pB = (raw >> 7) & 0x03;
    if (pB === 3) tags.push('P3+P4 (Zone B pumps)');
    else if (pB === 1) tags.push('P3 (Zone B)');
    else if (pB === 2) tags.push('P4 (Zone B)');
    if (raw & 0x0200) tags.push('P5 (Circ pump)');
    if (raw & 0x0004) tags.push('T3 (Zone A sensor)');
    if (raw & 0x0008) tags.push('T4 (Zone B sensor)');
    if (raw & 0x0010) tags.push('T5 (DS18B20 board)');
    if (raw & 0x1000) tags.push('Eeprom (24C256)');
    if (raw & 0x2000) tags.push('ESP32 (UART2)');
    return {
      raw,
      hex: raw.toString(16).toUpperCase().padStart(4, '0'),
      severity: isError ? 'error' : (isWarning ? 'warning' : 'normal'),
      tags
    };
  }

  function renderHistory() {
    const head = $('hist-head');
    const note = $('hist-foot-note');
    const wrap = $('hist-rows');
    wrap.innerHTML = '';
    if (state.histFilter === 'error') {
      if (head) {
        head.classList.add('is-err');
        head.innerHTML = '<span>TIME</span><span>CODE</span><span>DESCRIPTION</span>';
      }
      if (note) note.textContent = 'System error & warning bitmask log (W32 16-bit live view).';
      const dec = decodeErrorMask(state.errorCode);
      const isFsmErr = state.fsmCode === '0003';
      const isFsmWarn = state.fsmCode === '0006';
      const active = isFsmErr || isFsmWarn || dec.severity !== 'normal';
      if (!active) {
        $('hist-count').textContent = '0 faults';
        wrap.innerHTML = '<div class="hist-empty">No errors or warnings recorded.</div>';
        return;
      }
      const isErr = isFsmErr || dec.severity === 'error';
      const d = new Date(Date.now() + state.rtcOffsetMs);
      const pad = n => String(n).padStart(2, '0');
      const time = `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
      const code = dec.raw !== 0 ? dec.hex : (isErr ? 'ERR' : 'WARN');
      const desc = dec.tags.length > 0 ? dec.tags.join(', ') : (isErr ? 'System error state' : 'System warning state');
      $('hist-count').textContent = isErr ? 'ERROR' : 'WARNING';
      const row = document.createElement('div');
      row.className = 'hist-row is-err';
      row.innerHTML = `<span>${time}</span><span class="${isErr ? 'res-err' : 'res-warn'}">${code}</span><span>${desc}</span>`;
      wrap.appendChild(row);
      return;
    }
    if (head) {
      head.classList.remove('is-err');
      head.innerHTML = '<span>DATE / TIME</span><span>BATH TEMP</span><span>BAGS</span><span>RESULT</span>';
    }
    if (note) note.textContent = 'Tự động ghi log khi hoàn thành hoặc dừng.';
    const list = state.history.filter(r => state.histFilter === 'all' || r.kind === state.histFilter);
    $('hist-count').textContent = `${list.length} records`;
    if (!list.length) {
      wrap.innerHTML = '<div class="hist-empty">No runs recorded yet. Completed or stopped runs appear here.</div>';
      return;
    }
    list.forEach(r => {
      const row = document.createElement('div');
      row.className = 'hist-row';
      row.innerHTML = `<span>${r.time}</span><span>${r.temp}</span><span>${r.bags}</span><span class="${r.kind === 'completed' ? 'res-ok' : 'res-stop'}">${r.result}</span>`;
      wrap.appendChild(row);
    });
  }

  function renderZoneBarcodeOverlays() {
    const opBtn = $('btn-footer-op');
    const opTxt = $('footer-op-text');
    if (opBtn && opTxt) {
      const armed = state.bcTarget === 3;
      opBtn.classList.toggle('is-armed', armed);
      opBtn.classList.toggle('has-op', Boolean(state.bcOperator) && !armed);
      opTxt.textContent = armed
        ? 'SCAN OPERATOR...'
        : (state.bcOperator ? `OP: ${state.bcOperator}` : 'Operator: --');
    }
    [0, 1].forEach(idx => {
      const tag = idx === 0 ? 'a' : 'b';
      const open = Boolean(state.bcOpen[idx]);
      const armed = state.bcTarget === idx + 1;
      const ov = $(`bc-overlay-${tag}`);
      const btn = $(`bar-${tag}`);
      if (btn) btn.classList.toggle('is-active', open);
      if (!ov) return;
      ov.hidden = !open;
      if (!open) return;
      const hdr = $(`bc-hdr-${tag}`);
      hdr.classList.toggle('is-armed', armed);
      hdr.textContent = armed ? `ZONE ${tag.toUpperCase()} · SCAN READY` : `ZONE ${tag.toUpperCase()} · BAGS`;
      const wrap = $(`bc-rows-${tag}`);
      wrap.innerHTML = '';
      for (let i = 0; i < 8; i++) {
        const slot = idx * 8 + i;
        const val = state.barcodes[slot];
        const row = document.createElement('div');
        row.className = 'zone-bc-row' + (val ? '' : ' is-empty');
        row.textContent = `${String(slot + 1).padStart(2, '0')}: ${val || '--'}`;
        wrap.appendChild(row);
      }
    });
  }

  function applyFsm(code) {
    if (state.fsmCode === '0002' && code !== '0002') {
      const d = new Date(Date.now() + state.rtcOffsetMs);
      const pad = n => String(n).padStart(2, '0');
      const time = `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
      const temp = state.waterTenths === null ? '--' : `${(state.waterTenths / 10).toFixed(1)} °C`;
      const cntA = state.barcodes.slice(0, 8).filter(Boolean).length;
      const cntB = state.barcodes.slice(8, 16).filter(Boolean).length;
      const completed = code === '0000' || code === '0006';
      state.history.unshift({
        time, temp, bags: `A:${cntA} / B:${cntB}`,
        kind: completed ? 'completed' : 'stopped',
        result: completed ? 'Completed' : 'Stopped'
      });
      if (state.history.length > 20) state.history.length = 20;
      if (completed) {
        if (state.runPhase[0] === 'running') { if (state.timers[0] > 0) state.elapsed[0] = state.timers[0]; state.runPhase[0] = 'done'; state.hadTimer[0] = false; }
        if (state.runPhase[1] === 'running') { if (state.timers[1] > 0) state.elapsed[1] = state.timers[1]; state.runPhase[1] = 'done'; state.hadTimer[1] = false; }
        renderTimers();
      }
    }
    if (code === '0002' && state.runPhase[0] === 'idle' && state.runPhase[1] === 'idle') {
      state.elapsed[0] = 0;
      state.runPhase[0] = 'running';
      renderTimers();
    }
    if (code === '0003' || code === '0004') {
      state.runPhase = ['idle', 'idle'];
      state.elapsed = [0, 0];
      state.hadTimer = [false, false];
      renderTimers();
    }
    if ((state.fsmCode === '0004' && code !== '0004') || code === '0003') {
      restoreSleepDim(true);
    }
    state.fsmCode = code;
    const map = {
      '0000': ['ready', 'READY'],
      '0001': ['warming', 'INITIALIZING'],
      '0002': ['ready', 'RUNNING'],
      '0003': ['error', 'ERROR'],
      '0004': ['idle', 'STANDBY'],
      '0005': ['warming', 'WARM UP'],
      '0006': ['warming', 'WARNING']
    };
    const [st, label] = map[code] || ['error', 'ERROR'];
    $('status-led').dataset.state = st;
    $('status-text').textContent = label;
  }

  function processRxFrame(raw) {
    const res = decodeAndVerifyFrame(raw);
    if (!res.ok) {
      $('uart-log').textContent = `Bỏ khung lỗi: ${res.reason}`;
      return;
    }
    const { fc, payload } = res;
    if (fc === 0x11 && isValidInt32(payload)) {
      state.boardTenths = parseInt(payload, 10);
      $('uart-log').textContent = `RX W11: Nhiệt độ bo mạch = ${(state.boardTenths / 10).toFixed(1)}°C`;
    } else if (fc === 0x12 && isValidInt32(payload)) {
      state.waterTenths = parseInt(payload, 10);
      $('uart-log').textContent = `RX W12: Bể chính = ${(state.waterTenths / 10).toFixed(1)}°C`;
    } else if (fc === 0x14 && isValidInt32(payload)) {
      state.zoneATenths = parseInt(payload, 10);
      $('uart-log').textContent = `RX W14: Mẻ trên (Zone A) = ${(state.zoneATenths / 10).toFixed(1)}°C`;
    } else if (fc === 0x15 && isValidInt32(payload)) {
      state.zoneBTenths = parseInt(payload, 10);
      $('uart-log').textContent = `RX W15: Mẻ dưới (Zone B) = ${(state.zoneBTenths / 10).toFixed(1)}°C`;
    } else if (fc === 0x1A && isValidIpv4(payload)) {
      state.netLocal = payload; $('uart-log').textContent = `RX W1A: Local IP = ${payload}`;
    } else if (fc === 0x1B && isValidIpv4(payload)) {
      state.netMask = payload; $('uart-log').textContent = `RX W1B: Subnet Mask = ${payload}`;
    } else if (fc === 0x1C && isValidIpv4(payload)) {
      state.netServer = payload; $('uart-log').textContent = `RX W1C: Server IP = ${payload}`;
    } else if (fc === 0x1D && /^\d{1,5}$/.test(payload) && Number(payload) <= 65535) {
      state.netPort = String(Number(payload)); $('uart-log').textContent = `RX W1D: TCP Port = ${state.netPort}`;
    } else if (fc === 0x1E && /^0[0-3]$/.test(payload)) {
      state.waterLevel = Number(payload);
      $('uart-log').textContent = `RX W1E: Mức nước = Lv ${state.waterLevel}`;
    } else if (fc === 0x20 && /^[01][0-3]$/.test(payload)) {
      state.netTcp = Number(payload[0]); state.netCloud = Number(payload[1]); state.seenNet = true;
      $('uart-log').textContent = `RX W20: TCP=${state.netTcp}, Cloud=${state.netCloud}`;
    } else if (fc === 0x30 && /^[0-2]{2}$/.test(payload)) {
      state.usbNat = Number(payload[0]); state.usbCh376 = Number(payload[1]); state.seenUsb = true;
      $('uart-log').textContent = `RX W30: USB Native=${state.usbNat}, CH376=${state.usbCh376}`;
    } else if (fc === 0x31 && /^000[0-6]$/.test(payload)) {
      applyFsm(payload); $('uart-log').textContent = `RX W31: FSM = ${payload}`;
    } else if (fc === 0x32 && /^[0-9A-Fa-f]{4}$/.test(payload)) {
      state.errorCode = payload.toUpperCase();
      $('uart-log').textContent = `RX W32: Mã lỗi phần cứng = ${state.errorCode}`;
    } else if (fc === 0x33 && /^[0-3]$/.test(payload)) {
      state.sensorMask = Number(payload); $('uart-log').textContent = `RX W33: Sensor mask = ${state.sensorMask}`;
    } else if (fc >= 0x40 && fc <= 0x4F && /^(?:\d{4}|-\d{3})$/.test(payload)) {
      const idx = fc - 0x40;
      const val = parseInt(payload, 10);
      state.calibText[idx] = (val / 10).toFixed(1);
      if (idx < 5) {
        state.calibRaw[idx] = val;
        if (idx === 0 && !state.editingTarget) state.editTargetTenths = val;
        if (state.cfgPending && state.cfgSel === idx && state.cfgWant === val) {
          state.cfgPending = false; state.cfgResult = 1;
          if (idx === 0) triggerSaveFlash('ok', true);
        }
      }
      $('uart-log').textContent = `RX W${fc.toString(16).toUpperCase()}: ${(val / 10).toFixed(1)}`;
    } else if (((fc >= 0x01 && fc <= 0x10) || fc === 0x16) && payload.length === 32) {
      const text = payload.replace(/ +$/, '');
      const fcHex = fc.toString(16).toUpperCase().padStart(2, '0');
      if (state.bcTarget === 3) {
        state.bcOperator = text;
        state.bcTarget = 0;
        $('uart-log').textContent = `RX FC${fcHex} -> OPERATOR: "${text || '(Cleared)'}"`;
      } else if (state.bcTarget === 1) {
        const slot = state.bcIdx[0];
        state.barcodes[slot] = text;
        state.bcIdx[0] = (slot + 1) % 8;
        $('uart-log').textContent = `RX FC${fcHex} -> ZONE A [${String(slot + 1).padStart(2, '0')}]: "${text || '(Cleared)'}"`;
      } else if (state.bcTarget === 2) {
        const slot = state.bcIdx[1];
        state.barcodes[8 + slot] = text;
        state.bcIdx[1] = (slot + 1) % 8;
        $('uart-log').textContent = `RX FC${fcHex} -> ZONE B [${String(9 + slot).padStart(2, '0')}]: "${text || '(Cleared)'}"`;
      } else if (fc === 0x16) {
        state.bcOperator = text;
        $('uart-log').textContent = `RX FC16 -> OPERATOR: "${text || '(Cleared)'}"`;
      } else {
        state.barcodes[fc - 1] = text;
        const z = fc <= 8 ? 0 : 1;
        state.bcIdx[z] = ((fc - 1) % 8 + 1) % 8;
        $('uart-log').textContent = `RX FC${fcHex}: "${text || '(Cleared)'}"`;
      }
    } else if (fc === 0x50 && /^[01]{9}[0-2]\d{3}[01]{2}$/.test(payload)) {
      for (let i = 0; i < 5; i++) state.svcPumps[i] = payload[i] === '1';
      state.svcFan = payload[5] === '1';
      state.svcDrn = payload[6] === '1';
      state.svcLedG = payload[7] === '1';
      state.svcLedR = payload[8] === '1';
      state.svcHMode = Number(payload[9]);
      state.svcHDuty = Math.min(100, Number(payload.slice(10, 13)));
      state.svcP130M = Number(payload[13]);
      state.svcP25A = Number(payload[14]);
      $('uart-log').textContent = `RX W50: Pumps=${payload.slice(0, 5)} Heat=M${state.svcHMode}/${state.svcHDuty}%`;
    } else if (fc >= 0x51 && fc <= 0x5C) {
      const text = formatServiceCsv(fc, payload);
      if (fc >= 0x51 && fc <= 0x54) state.svcPt[fc - 0x51] = text;
      else if (fc === 0x55) state.svcSpi = text;
      else if (fc === 0x56) state.svcDs18 = text;
      else if (fc === 0x57) state.svcWl = text;
      else if (fc === 0x58) state.svcP130 = text;
      else if (fc === 0x59) state.svcEep = text;
      else if (fc === 0x5A) state.svcP25 = text;
      else if (fc === 0x5B) state.svcU1 = text;
      else if (fc === 0x5C) state.svcU2 = text;
      $('uart-log').textContent = `RX W${fc.toString(16).toUpperCase()}: ${text}`;
    } else if (fc === 0x5D && /^\d{10}$/.test(payload)) {
      const per = Math.max(20, Math.min(60000, Number(payload.slice(0, 5))));
      const ton = Math.max(0, Math.min(per, Number(payload.slice(5, 10))));
      state.svcHPer = per;
      state.svcHTon = ton;
      $('uart-log').textContent = `RX W5D: Heater Dual T=${per}ms Ton=${ton}ms`;
    } else if (fc === 0x5E && /^\d+,\d+,\d+,\d+$/.test(payload)) {
      const [step, pct, passMask, failMask] = payload.split(',').map(Number);
      if (step >= 0 && step <= 14) {
        state.bootLive = true;
        state.bootTarget = step;
        state.bootPass = passMask & 0x3FFF;
        state.bootFail = failMask & 0x3FFF;
        state.bootStep = 0;
        state.bootHold = 0;
        state.bootUserScroll = false;
        showPage('startup');
        $('uart-log').textContent = `RX W5E: Boot POST step=${step}/14 (${pct}%) pass=0x${state.bootPass.toString(16).toUpperCase()} fail=0x${state.bootFail.toString(16).toUpperCase()}`;
      }
    }
    renderAll();
  }

  function formatServiceCsv(fc, payload) {
    if (!/^-?\d+(?:,-?\d+)*$/.test(payload)) return payload || '--';
    const v = payload.split(',').map(Number);
    const hex2 = n => (n & 0xFF).toString(16).toUpperCase().padStart(2, '0');
    const t1 = n => `${n < 0 ? '-' : ''}${Math.trunc(Math.abs(n) / 10)}.${Math.abs(n) % 10}`;
    if (fc >= 0x51 && fc <= 0x54 && v.length === 4) {
      return v[0] === 1 ? `${t1(v[1])} C | ${t1(v[2])} R | OK` : `--.- C | ${t1(v[2])} R | F${hex2(v[3])}`;
    }
    if (fc === 0x55 && v.length === 5) {
      return `SPI:${v[0] === 1 ? 'OK' : 'ER'}(${hex2(v[1])}/${hex2(v[2])}) DRDY:${v[3] === 1 ? 'TO' : 'OK'} ${v[4]}ms`;
    }
    if (fc === 0x56 && v.length === 4) {
      if (v[0] === 2) return `${t1(v[1])} C | ${v[2]}bit | CRC:OK`;
      if (v[0] === 1) return `Pres:1 | SP:ERR | Idle:${v[3]}`;
      return `No sensor (Idle:${v[3]})`;
    }
    if (fc === 0x57 && v.length === 4) return `Lv ${v[0]} [P2.7:${v[1]} P2.8:${v[2]} P2.9:${v[3]}]`;
    if (fc === 0x58 && v.length === 2) {
      const vw = Math.trunc(v[1] / 1000);
      const vf = String(Math.trunc((v[1] % 1000) / 10)).padStart(2, '0');
      return `ADC:${v[0]} (${v[1]}mV / ${vw}.${vf}V)`;
    }
    if (fc === 0x59 && v.length === 6) {
      if (v[0] === 1) {
        const rw = v[4] === 1 ? 'RW:PASS' : v[4] === 2 ? 'RW:FAIL' : 'RW:WAIT';
        return `0x${hex2(v[1])} ACK | Bus:${v[2]}/${v[3]} | ${rw}`;
      }
      return `NO ACK | Bus:${v[2]}/${v[3]} | St:${hex2(v[5])}`;
    }
    if (fc === 0x5A && v.length === 6) {
      const pull = v[1] === 0 ? 'Up' : v[1] === 1 ? 'No' : 'Dn';
      return `${v[0] === 1 ? 'ARM' : 'DIS'} ${pull} L:${v[2]}/${v[3]} IRQ:${v[5]} ${v[4] === 1 ? 'FLT' : 'OK'}`;
    }
    if ((fc === 0x5B || fc === 0x5C) && v.length === 4) {
      return `TX:${v[0]} RX:${v[1]} ERR:${v[2]} ${v[3] === 1 ? 'OK' : 'DN'}`;
    }
    return payload || '--';
  }

  function sendServiceCmd(fc, payload, desc) {
    const frame = encodeTest1Frame(fc, payload);
    $('uart-log').textContent = `TX -> LPC (Service): ${frame}\\r\\n (${desc})`;
    renderService();
  }

  function sendDualHeaterCmd() {
    const ddd = String(Math.max(1, Math.min(100, state.svcHDuty || 50))).padStart(3, '0');
    const ppp = String(state.svcHPer).padStart(5, '0');
    const ttt = String(state.svcHTon).padStart(5, '0');
    sendServiceCmd(0x62, `2${ddd}${ppp}${ttt}`, `Heater Dual ${Number(ddd)}% T=${state.svcHPer}ms Ton=${state.svcHTon}ms`);
  }

  function sendCalibWrite(idx, tenths) {
    const val = Math.max(-999, Math.min(9999, Math.trunc(tenths)));
    const payload = val < 0 ? '-' + String(Math.abs(val)).padStart(3, '0') : String(val).padStart(4, '0');
    const frame = encodeTest1Frame(0x40 + idx, payload);
    state.cfgSel = idx;
    state.cfgPending = true;
    state.cfgWant = val;
    state.cfgSentAt = Date.now();
    state.cfgResult = 0;
    if (idx === 0) clearSaveFlash(true);
    renderAll();
    $('uart-log').textContent = `TX -> LPC: ${frame}\\r\\n (chờ readback W${(0x40 + idx).toString(16).toUpperCase()} trong 3s)`;
  }

  // Navigation & Calibration tabs
  document.addEventListener('click', e => {
    const gotoEl = e.target.closest('[data-goto]');
    if (gotoEl) { showPage(gotoEl.dataset.goto); return; }

    const tabEl = e.target.closest('[data-caltab]');
    if (tabEl) {
      state.calTab = tabEl.dataset.caltab;
      document.querySelectorAll('.cal-tab').forEach(b => b.classList.toggle('is-active', b === tabEl));
      ['oper', 'sens', 'pid'].forEach(t => { $(`cal-panel-${t}`).hidden = t !== state.calTab; });
      return;
    }

    const svcTabEl = e.target.closest('[data-svctab]');
    if (svcTabEl) {
      state.svcTab = svcTabEl.dataset.svctab;
      document.querySelectorAll('.svc-tab').forEach(b => b.classList.toggle('is-active', b === svcTabEl));
      ['out', 'sens', 'bus'].forEach(t => { $(`svc-panel-${t}`).hidden = t !== state.svcTab; });
      return;
    }

    const svcOutEl = e.target.closest('[data-svcout]');
    if (svcOutEl) {
      const id = svcOutEl.dataset.svcout;
      let on = false;
      if (id >= '1' && id <= '5') {
        const idx = Number(id) - 1;
        state.svcPumps[idx] = !state.svcPumps[idx];
        on = state.svcPumps[idx];
      } else if (id === '7') { state.svcFan = !state.svcFan; on = state.svcFan; }
      else if (id === '8') { state.svcDrn = !state.svcDrn; on = state.svcDrn; }
      else if (id === '9') { state.svcLedG = !state.svcLedG; on = state.svcLedG; }
      else if (id === 'A') { state.svcLedR = !state.svcLedR; on = state.svcLedR; }
      sendServiceCmd(0x61, `${id}${on ? '1' : '0'}`, `Output ${id} -> ${on ? 'ON' : 'OFF'}`);
      return;
    }

    const svcHeatEl = e.target.closest('[data-svcheat]');
    if (svcHeatEl) {
      const pay = svcHeatEl.dataset.svcheat;
      const mode = Number(pay[0]);
      if (mode === 2) {
        if (state.svcHDuty === 0) state.svcHDuty = 50;
        state.svcHMode = 2;
        sendDualHeaterCmd();
      } else {
        state.svcHMode = mode;
        state.svcHDuty = Number(pay.slice(1));
        sendServiceCmd(0x62, pay, `Heater M${state.svcHMode} ${state.svcHDuty}%`);
      }
      return;
    }

    const svcP25El = e.target.closest('[data-svcp25]');
    if (svcP25El) {
      const act = svcP25El.dataset.svcp25;
      if (act === '1') state.svcP25A = 1;
      if (act === '0') state.svcP25A = 0;
      sendServiceCmd(0x65, act, `P2.5 EINT3 cmd ${act}`);
      return;
    }

    const svcUartEl = e.target.closest('[data-svcuart]');
    if (svcUartEl) {
      const cmd = svcUartEl.dataset.svcuart;
      sendServiceCmd(0x66, cmd, cmd === '1' ? 'Ping ESP32 (:R31)' : 'Reset UART stats');
      return;
    }

    const hfltEl = e.target.closest('[data-hflt]');
    if (hfltEl) {
      state.histFilter = hfltEl.dataset.hflt;
      document.querySelectorAll('.hist-flt').forEach(b => b.classList.toggle('is-active', b === hfltEl));
      renderHistory();
      return;
    }

    const tileEl = e.target.closest('[data-calidx]');
    if (tileEl) {
      if (state.cfgPending) return;
      const idx = Number(tileEl.dataset.calidx);
      state.cfgSel = idx;
      state.cfgEntry = state.calibRaw[idx] !== null ? (state.calibRaw[idx] / 10).toFixed(1) : '0.0';
      state.cfgFresh = true; state.cfgDirty = false; state.cfgResult = 0;
      $('cal-modal-title').textContent = calLabels[idx];
      $('cal-modal-entry').textContent = state.cfgEntry;
      $('cal-modal').hidden = false;
      renderAll();
    }
  });

  // Home Timers & Center Target
  [0, 1].forEach(i => {
    $(`timer-${i}`).addEventListener('click', () => {
      if (state.selectedZone === i) state.selectedPart = state.selectedPart === 'min' ? 'sec' : 'min';
      else state.selectedZone = i;
      renderTimers();
    });
  });

  document.querySelectorAll('.circle-chevron[data-ch]').forEach(btn => {
    btn.addEventListener('click', () => {
      const ch = Number(btn.dataset.ch), dir = Number(btn.dataset.dir);
      if (state.runPhase[ch] === 'done') return;
      state.selectedZone = ch;
      const step = state.selectedPart === 'min' ? 60 : 1;
      if (state.runPhase[ch] === 'idle') {
        state.timers[ch] = Math.max(0, Math.min(5999, state.timers[ch] + dir * step));
      } else if (dir > 0) {
        if (state.timers[ch] <= state.elapsed[ch]) {
          state.timers[ch] = state.selectedPart === 'min'
            ? Math.min(5940, (Math.floor(state.elapsed[ch] / 60) + 1) * 60)
            : Math.min(5999, state.elapsed[ch] + 1);
        } else {
          state.timers[ch] = Math.min(5999, state.timers[ch] + step);
        }
      } else if (state.timers[ch] > 0) {
        const next = state.timers[ch] - step;
        if (next > state.elapsed[ch]) state.timers[ch] = next;
      }
      renderTimers();
    });
  });

  function adjustTarget(delta) {
    if (state.cfgPending) return;
    if (!state.editingTarget && state.calibRaw[0] !== null) state.editTargetTenths = state.calibRaw[0];
    state.editingTarget = true;
    state.cfgResult = 0;
    clearSaveFlash(true);
    state.editTargetTenths = Math.max(-999, Math.min(9999, state.editTargetTenths + delta));
    renderAll();
  }
  $('temp-up').addEventListener('click', () => adjustTarget(1));
  $('temp-down').addEventListener('click', () => adjustTarget(-1));
  $('btn-save').addEventListener('click', () => {
    if (state.cfgPending) return;
    if (!state.editingTarget) {
      state.cfgResult = 4;
      triggerSaveFlash('err');
      return;
    }
    state.editingTarget = false;
    sendCalibWrite(0, state.editTargetTenths);
  });

  function canStartZone() {
    return (state.fsmCode === '0000' || state.fsmCode === '0002') &&
      (state.waterTenths === null || state.waterTenths > 350);
  }

  function syncZonePumpsAndFsm() {
    state.svcPumps[0] = state.runPhase[0] === 'running';
    state.svcPumps[1] = state.runPhase[0] === 'running';
    state.svcPumps[2] = state.runPhase[1] === 'running';
    state.svcPumps[3] = state.runPhase[1] === 'running';
    state.svcPumps[4] = true;
    if (state.runPhase[0] === 'running' || state.runPhase[1] === 'running') {
      if (state.fsmCode !== '0002') applyFsm('0002');
    } else if (state.fsmCode === '0002') {
      applyFsm(state.waterTenths !== null && state.waterTenths <= 350 ? '0005' : '0000');
    }
    renderService();
  }

  ['a', 'b'].forEach((tag, idx) => {
    const other = 1 - idx;
    const zid = tag.toUpperCase();
    $(`btn-play-${tag}`).addEventListener('click', () => {
      if (state.runPhase[idx] === 'running') {
        state.runPhase[idx] = 'paused';
        state.hadTimer[idx] = false;
        syncZonePumpsAndFsm();
        sendServiceCmd(0x67, `${zid}0`, `Zone ${zid} Pause (Pumps ${idx === 0 ? '1+2' : '3+4'} OFF, P5 ON)`);
        renderTimers();
      } else if (state.runPhase[idx] === 'done') {
        state.runPhase[idx] = 'idle';
        state.timers[idx] = 0;
        state.elapsed[idx] = 0;
        state.hadTimer[idx] = false;
        syncZonePumpsAndFsm();
        if (state.runPhase[other] !== 'running' && state.runPhase[other] !== 'paused') sendBatchTimestamp(0x18);
        else $('uart-log').textContent = `Zone ${zid} Done (Zone ${other === 0 ? 'A' : 'B'} vẫn đang chạy/tạm dừng).`;
        renderTimers();
      } else if (canStartZone()) {
        state.runPhase[idx] = 'running';
        state.elapsed[idx] = 0;
        state.hadTimer[idx] = state.timers[idx] > 0;
        syncZonePumpsAndFsm();
        sendServiceCmd(0x67, `${zid}1`, `Zone ${zid} Start (Pumps ${idx === 0 ? '1+2' : '3+4'}+5 ON)`);
        sendBatchTimestamp(0x17);
        renderTimers();
      }
      renderAll();
    });

    $(`btn-done-${tag}`).addEventListener('click', () => {
      if (state.runPhase[idx] !== 'paused') return;
      state.runPhase[idx] = 'idle';
      state.timers[idx] = 0;
      state.elapsed[idx] = 0;
      state.hadTimer[idx] = false;
      syncZonePumpsAndFsm();
      if (state.runPhase[other] !== 'running' && state.runPhase[other] !== 'paused') sendBatchTimestamp(0x18);
      else $('uart-log').textContent = `Zone ${zid} Done & Reset 00:00 (Zone ${other === 0 ? 'A' : 'B'} vẫn đang chạy/tạm dừng).`;
      renderTimers();
      renderAll();
    });

    $(`btn-cont-${tag}`).addEventListener('click', () => {
      if (state.runPhase[idx] !== 'paused' || !canStartZone()) return;
      state.runPhase[idx] = 'running';
      state.hadTimer[idx] = state.timers[idx] > 0;
      syncZonePumpsAndFsm();
      sendServiceCmd(0x67, `${zid}1`, `Zone ${zid} Continue (Pumps ${idx === 0 ? '1+2' : '3+4'}+5 ON)`);
      renderTimers();
      renderAll();
    });
  });

  // Calibration Keypad Modal
  const keypadKeys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '+/-', '0', '.', 'Clear', 'Backspace'];
  keypadKeys.forEach(k => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'med-btn' + (k === 'Clear' ? ' span2' : '');
    btn.textContent = k;
    btn.addEventListener('click', () => {
      if (state.cfgPending) return;
      if (k === 'Clear') {
        state.cfgEntry = '0'; state.cfgFresh = false; state.cfgDirty = true;
      } else if (k === 'Backspace') {
        state.cfgFresh = false; state.cfgDirty = true;
        state.cfgEntry = state.cfgEntry.length <= 1 ? '0' : state.cfgEntry.slice(0, -1);
        if (state.cfgEntry === '-') state.cfgEntry = '0';
      } else if (k === '+/-') {
        state.cfgFresh = false; state.cfgDirty = true;
        state.cfgEntry = state.cfgEntry.startsWith('-') ? state.cfgEntry.slice(1) : '-' + state.cfgEntry;
      } else if (k === '.') {
        if (state.cfgFresh) { state.cfgEntry = '0.'; state.cfgFresh = false; }
        else if (!state.cfgEntry.includes('.')) state.cfgEntry += '.';
        state.cfgDirty = true;
      } else {
        if (state.cfgFresh) { state.cfgEntry = k; state.cfgFresh = false; }
        else if (state.cfgEntry === '0') state.cfgEntry = k;
        else if (state.cfgEntry === '-0') state.cfgEntry = '-' + k;
        else if (state.cfgEntry.includes('.')) {
          if (state.cfgEntry.split('.')[1].length < 1) state.cfgEntry += k;
        } else if (state.cfgEntry.replace('-', '').length < 3) {
          state.cfgEntry += k;
        }
        state.cfgDirty = true;
      }
      $('cal-modal-entry').textContent = state.cfgEntry;
    });
    $('cal-keypad').appendChild(btn);
  });

  $('btn-cal-cancel').addEventListener('click', () => { $('cal-modal').hidden = true; });
  $('btn-cal-save').addEventListener('click', () => {
    if (state.cfgPending) return;
    if (!state.cfgDirty) { state.cfgResult = 4; $('cal-modal-notice').textContent = 'Enter a value first'; return; }
    const tenths = Math.round(Number(state.cfgEntry) * 10);
    if (!Number.isFinite(tenths) || tenths < -999 || tenths > 9999) {
      state.cfgResult = 3; $('cal-modal-notice').textContent = 'Range: -99.9 to 999.9'; return;
    }
    sendCalibWrite(state.cfgSel, tenths);
  });

  // RTC Modal (Time / Date explicit Save only)
  function openRtcModal(kind) {
    state.rtcKind = kind;
    const d = new Date(Date.now() + state.rtcOffsetMs);
    state.rtcEditVals = kind === 'time'
      ? [d.getHours(), d.getMinutes(), d.getSeconds()]
      : [d.getFullYear(), d.getMonth() + 1, d.getDate()];
    $('rtc-modal-title').textContent = kind === 'time' ? 'Edit Time' : 'Edit Date';
    $('rtc-err').textContent = '';
    const labels = kind === 'time' ? ['Hour', 'Minute', 'Second'] : ['Year', 'Month', 'Day'];
    const bounds = kind === 'time' ? [[0, 23], [0, 59], [0, 59]] : [[2000, 2099], [1, 12], [1, 31]];
    const rtcMaxDay = (y, m) => m === 2 ? (y % 4 === 0 ? 29 : 28) : ([4, 6, 9, 11].includes(m) ? 30 : 31);
    const inputs = [];
    $('rtc-cols').innerHTML = '';
    labels.forEach((lbl, idx) => {
      const col = document.createElement('div');
      col.className = 'rtc-col';
      col.innerHTML = `<span>${lbl}</span><button type="button" class="med-btn" data-rtc-step="1">+</button><input type="number" min="${bounds[idx][0]}" max="${bounds[idx][1]}" value="${state.rtcEditVals[idx]}"><button type="button" class="med-btn" data-rtc-step="-1">-</button>`;
      const inp = col.querySelector('input');
      inputs[idx] = inp;
      inp.addEventListener('input', () => { state.rtcEditVals[idx] = Number(inp.value); });
      col.querySelectorAll('[data-rtc-step]').forEach(btn => {
        btn.addEventListener('click', () => {
          const step = Number(btn.dataset.rtcStep);
          const [min, max] = (kind === 'date' && idx === 2)
            ? [1, rtcMaxDay(state.rtcEditVals[0], state.rtcEditVals[1])]
            : bounds[idx];
          let next = state.rtcEditVals[idx] + step;
          if (next > max) next = min;
          else if (next < min) next = max;
          state.rtcEditVals[idx] = next;
          inp.value = String(next);
          if (kind === 'date' && idx < 2) {
            const md = rtcMaxDay(state.rtcEditVals[0], state.rtcEditVals[1]);
            inputs[2].max = String(md);
            if (state.rtcEditVals[2] > md) {
              state.rtcEditVals[2] = md;
              inputs[2].value = String(md);
            }
          }
          $('rtc-err').textContent = '';
        });
      });
      $('rtc-cols').appendChild(col);
    });
    $('rtc-modal').hidden = false;
  }

  $('btn-open-rtc-time').addEventListener('click', () => openRtcModal('time'));
  $('btn-open-rtc-date').addEventListener('click', () => openRtcModal('date'));
  $('btn-rtc-cancel').addEventListener('click', () => { $('rtc-modal').hidden = true; });
  $('btn-rtc-close').addEventListener('click', () => { $('rtc-modal').hidden = true; });
  $('btn-rtc-save').addEventListener('click', () => {
    const [a, b, c] = state.rtcEditVals.map(v => Math.trunc(v));
    const base = new Date(Date.now() + state.rtcOffsetMs);
    if (state.rtcKind === 'time') {
      if (a < 0 || a > 23 || b < 0 || b > 59 || c < 0 || c > 59) {
        $('rtc-err').textContent = 'Invalid time: use 00:00:00 to 23:59:59'; return;
      }
      base.setHours(a, b, c);
    } else {
      const maxDay = b === 2 ? (a % 4 === 0 ? 29 : 28) : ([4, 6, 9, 11].includes(b) ? 30 : 31);
      if (a < 2000 || a > 2099 || b < 1 || b > 12 || c < 1 || c > maxDay) {
        $('rtc-err').textContent = 'Invalid date. Check month length / leap year.'; return;
      }
      base.setFullYear(a, b - 1, c);
    }
    state.rtcOffsetMs = base.getTime() - Date.now();
    $('rtc-modal').hidden = true;
    updateClock();
    $('uart-log').textContent = 'RTC updated via explicit Save (rtc0–rtc5).';
  });

  // Zone A & Zone B toggleable inline barcode overlay buttons
  ['a', 'b'].forEach((tag, idx) => {
    $(`bar-${tag}`).addEventListener('click', () => {
      const opening = !state.bcOpen[idx];
      state.bcOpen[idx] = opening;
      if (opening) state.bcTarget = idx + 1;
      else if (state.bcTarget === idx + 1) state.bcTarget = 0;
      renderZoneBarcodeOverlays();
    });
  });

  const opFooterBtn = $('btn-footer-op');
  if (opFooterBtn) {
    opFooterBtn.addEventListener('click', () => {
      state.bcTarget = state.bcTarget === 3 ? 0 : 3;
      renderZoneBarcodeOverlays();
    });
  }
  $('btn-hist-clear').addEventListener('click', () => {
    if (state.histFilter !== 'error') state.history = [];
    renderHistory();
  });

  // Basic Settings Tabs (Date & Time | Display & Sound)
  document.querySelectorAll('.basic-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      state.basicTab = btn.dataset.basictab;
      document.querySelectorAll('.basic-tab').forEach(b => b.classList.toggle('is-primary', b === btn));
      $('basic-panel-dt').hidden = state.basicTab !== 'dt';
      $('basic-panel-av').hidden = state.basicTab !== 'av';
    });
  });
  $('btn-dim-dn').addEventListener('click', () => { state.sleepDimmed = false; state.dimPct = Math.max(10, state.dimPct - 10); renderBasicAv(); });
  $('btn-dim-up').addEventListener('click', () => { state.sleepDimmed = false; state.dimPct = Math.min(100, state.dimPct + 10); renderBasicAv(); });
  if ($('dim-slider')) $('dim-slider').addEventListener('input', e => { state.sleepDimmed = false; state.dimPct = Number(e.target.value); renderBasicAv(); });
  $('btn-vol-mute').addEventListener('click', () => { state.volPct = state.volPct > 0 ? 0 : 100; renderBasicAv(); });
  $('btn-vol-dn').addEventListener('click', () => { state.volPct = Math.max(0, state.volPct - 10); renderBasicAv(); });
  $('btn-vol-up').addEventListener('click', () => { state.volPct = Math.min(100, state.volPct + 10); renderBasicAv(); });
  if ($('vol-slider')) $('vol-slider').addEventListener('input', e => { state.volPct = Number(e.target.value); renderBasicAv(); });
  $('btn-vol-test').addEventListener('click', () => { $('uart-log').textContent = `Speaker test chime at volume ${state.volPct}%.`; });
  if ($('btn-slp-dn')) $('btn-slp-dn').addEventListener('click', () => {
    state.sleepMin = Math.max(0, state.sleepMin - 5);
    restoreSleepDim(true);
    $('uart-log').textContent = `Auto-Sleep STANDBY (T1) = ${state.sleepMin === 0 ? 'OFF' : `${state.sleepMin} min`}`;
  });
  if ($('btn-slp-up')) $('btn-slp-up').addEventListener('click', () => {
    state.sleepMin = Math.min(120, state.sleepMin + 5);
    restoreSleepDim(true);
    $('uart-log').textContent = `Auto-Sleep STANDBY (T1) = ${state.sleepMin} min`;
  });
  if ($('sleep-overlay')) {
    $('sleep-overlay').addEventListener('click', () => {
      restoreSleepDim(true);
      sendServiceCmd(0x60, '0002', 'WAKE UP (tap sleep screen)');
      showPage('home');
      renderAll();
    });
  }

  if ($('btn-home-stop-all')) {
    $('btn-home-stop-all').addEventListener('click', () => {
      restoreSleepDim(true);
      if (state.fsmCode === '0004') {
        sendServiceCmd(0x60, '0002', 'WAKE UP (exit STANDBY)');
      } else {
        state.runPhase = ['idle', 'idle'];
        state.hadTimer = [false, false];
        sendServiceCmd(0x60, '0000', 'STOP ALL (enter STANDBY)');
      }
      renderAll();
    });
  }

  // Disinfection Mode controls
  $('btn-dis-dn').addEventListener('click', () => { if (state.disRun === 0 && state.disGoal > 300) { state.disGoal -= 300; renderDisinfect(); } });
  $('btn-dis-up').addEventListener('click', () => { if (state.disRun === 0 && state.disGoal < 3600) { state.disGoal += 300; renderDisinfect(); } });
  $('btn-dis-action').addEventListener('click', () => {
    if (state.disRun === 0) { state.disRun = 1; state.disElap = 0; }
    else { state.disRun = 0; state.disElap = 0; }
    renderDisinfect();
  });
  $('btn-svc-stop').addEventListener('click', () => {
    state.svcPumps.fill(false);
    state.svcFan = false; state.svcDrn = false; state.svcLedG = false; state.svcLedR = false;
    state.svcHMode = 0; state.svcHDuty = 0;
    sendServiceCmd(0x60, '0000', 'STOP ALL actuators');
  });
  $('svc-pumps-on').addEventListener('click', () => {
    state.svcPumps.fill(true);
    sendServiceCmd(0x61, '61', 'All 5 Pumps ON');
  });
  $('svc-pumps-off').addEventListener('click', () => {
    state.svcPumps.fill(false);
    sendServiceCmd(0x61, '60', 'All 5 Pumps OFF');
  });
  $('svc-eep-run').addEventListener('click', () => {
    sendServiceCmd(0x64, '1', 'EEPROM 24C256 non-destructive R/W test');
  });
  function updateDualTiming(nextPer, nextTon) {
    state.svcHPer = Math.max(20, Math.min(60000, Math.trunc(nextPer)));
    state.svcHTon = Math.max(0, Math.min(state.svcHPer, Math.trunc(nextTon)));
    if (state.svcHMode === 2) sendDualHeaterCmd();
    else renderService();
  }
  $('svc-per-dn').addEventListener('click', () => updateDualTiming(state.svcHPer - 100, state.svcHTon));
  $('svc-per-up').addEventListener('click', () => updateDualTiming(state.svcHPer + 100, state.svcHTon));
  $('svc-ton-dn').addEventListener('click', () => updateDualTiming(state.svcHPer, state.svcHTon - 100));
  $('svc-ton-up').addEventListener('click', () => updateDualTiming(state.svcHPer, state.svcHTon + 100));
  $('svc-per-in').addEventListener('change', () => {
    const v = Number($('svc-per-in').value);
    if (Number.isFinite(v)) updateDualTiming(v, state.svcHTon);
  });
  $('svc-ton-in').addEventListener('change', () => {
    const v = Number($('svc-ton-in').value);
    if (Number.isFinite(v)) updateDualTiming(state.svcHPer, v);
  });

  // UART Test Deck
  document.querySelectorAll('.preset-btn').forEach(b => {
    b.addEventListener('click', () => processRxFrame(b.dataset.rx));
  });
  $('btn-send-rx').addEventListener('click', () => processRxFrame($('uart-rx-input').value));

  function updateClock() {
    const d = new Date(Date.now() + state.rtcOffsetMs);
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    $('footer-clock').textContent = `${dd}/${mm}/${d.getFullYear()}  ${hh}:${min}`;
    $('dt-time').textContent = `${hh} : ${min} : ${ss}`;
    $('dt-date').textContent = `${d.getFullYear()} - ${mm} - ${dd}`;
  }

  setInterval(() => {
    for (let idx = 0; idx < 2; idx++) {
      if (state.runPhase[idx] === 'running') {
        if (state.elapsed[idx] < 5999) state.elapsed[idx]++;
        if (state.timers[idx] > 0 && state.elapsed[idx] >= state.timers[idx]) {
          state.elapsed[idx] = state.timers[idx];
          state.runPhase[idx] = 'done';
          state.hadTimer[idx] = false;
          syncZonePumpsAndFsm();
          sendServiceCmd(0x67, `${idx === 0 ? 'A' : 'B'}0`, `Zone ${idx === 0 ? 'A' : 'B'} Target Reached Stop`);
        }
      }
    }
    if (state.disRun === 1) {
      state.disElap++;
      if (state.disElap >= state.disGoal) { state.disElap = state.disGoal; state.disRun = 2; }
    }
    const isIdleReady = (state.fsmCode === '0000' || state.fsmCode === '0006')
      && state.runPhase[0] === 'idle' && state.runPhase[1] === 'idle';
    if (state.sleepMin > 0 && !state.sleepDimmed && isIdleReady) {
      state.idleSec++;
      if (state.idleSec >= state.sleepMin * 60) {
        state.savedDimPct = state.dimPct;
        state.dimPct = 15;
        state.sleepDimmed = true;
        state.idleSec = 0;
        renderBasicAv();
        sendServiceCmd(0x60, '0000', `Auto-Sleep T1 (${state.sleepMin} min) -> STANDBY + dim 15%`);
      }
    } else if (!state.sleepDimmed) {
      state.idleSec = 0;
    }
    renderTimers();
    updateClock();
    renderAll();
  }, 1000);

  const startupListEl = $('startup-list');
  if (startupListEl) {
    startupListEl.addEventListener('wheel', () => { state.bootUserScroll = true; }, { passive: true });
    startupListEl.addEventListener('pointerdown', () => { state.bootUserScroll = true; });
    startupListEl.addEventListener('scroll', () => {
      const rangeEl = $('boot-range');
      if (rangeEl) {
        const topIdx = Math.max(0, Math.min(7, Math.round(startupListEl.scrollTop / 35)));
        rangeEl.textContent = `Items ${topIdx + 1}-${topIdx + 7} / ${bootItems.length}`;
      }
    });
  }
  $('btn-boot-enter').addEventListener('click', () => showPage('home'));

  setInterval(() => {
    if (state.page === 'welcome') {
      state.welTick++;
      if (state.welTick >= 10) showPage('startup');
      return;
    }
    if (state.page !== 'startup') return;
    if (state.bootStep < state.bootTarget) {
      state.bootStep++;
      renderStartup();
    } else if (state.bootStep >= 14 && !state.bootUserScroll) {
      state.bootHold++;
      const holdTicks = state.bootFail > 0 ? 16 : 6;
      if (state.bootHold >= holdTicks) showPage('home');
    }
  }, 200);

  applyFsm('0000');
  updateClock();
  renderTimers();
  renderAll();
  showPage('welcome');
})();
