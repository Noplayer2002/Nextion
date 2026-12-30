'use strict';
/**
 * Nextion HMI Builder for May Ra Dong v2 — 18 Pages (Radiometer Style + Service Mode + Welcome & Startup Self-Test)
 * Target: NX8048P050_011 (800x480 Intelligent)
 *
 * Pages:
 *   0:  home      (Symmetrical Zone A / PV+SP / Zone B + 5s inline 8-barcode overlay)
 *   1:  menu      (System Menu 2x2: Network, Date & Time, Calibration, Service)
 *   2:  network   (Wi-Fi W1A/W1B, TCP Server W1C/W1D, Cloud W20)
 *   3:  datetime  (Live RTC display + tap to edit Time/Date)
 *   4:  cal_oper  (Calibration Tab 1: Operating W40..W44 two-way edit)
 *   5:  cal_sens  (Calibration Tab 2: Sensors 1-4 W45..W4C read-only)
 *   6:  cal_pid   (Calibration Tab 3: PID W4D..W4F read-only)
 *   7:  cal_edit  (Numeric keypad editor for W40..W44 + 3s readback confirm)
 *   8:  rtc_time  (RTC Time editor: Hour / Minute / Second -> explicit Save)
 *   9:  rtc_date  (RTC Date editor: Year / Month / Day + leap year -> explicit Save)
 *   10: rtc_key   (Numeric keypad for RTC Time / Date fields)
 *   11: info      (System Information)
 *   12: history   (Data Logs / Run History via Header Data logs)
 *   13: svc_out   (Service Mode Tab 1: Outputs & Heater PWM W50/W60..W62)
 *   14: svc_sens  (Service Mode Tab 2: Sensors & Analog W51..W58)
 *   15: svc_bus   (Service Mode Tab 3: Bus, IRQ & UART W59..W5C/W64..W66)
 *   16: welcome   (Brand Introduction Splash -> auto-enters Startup Self-Test)
 *   17: startup   (Boot POST Hardware Self-Check + Loading Bar, excl. Drain — W5E)
 */
const fs = require('node:fs');
const path = require('node:path');

const v2Root = path.resolve(__dirname, '../..');
const toolsRef = path.join(v2Root, 'hmi/lib');
const fontsRef = path.join(v2Root, 'hmi/fonts');

const proto = require(path.join(toolsRef, 'protocol.js'));
const crc = require(path.join(toolsRef, 'hmi-crc.cjs'));
const hmiImages = require(path.join(toolsRef, 'hmi-images.cjs'));
const {
  source, entries, blob, apply, event,
  pageRoot, picture, hotspot, text, timer, variable, buildClock, page
} = require(path.join(toolsRef, 'hmi-core.cjs'));

function globalOwner(name) {
  if (name.startsWith('cfg')) return 'cal_oper';
  if (name.startsWith('svc')) return 'svc_out';
  if (name.startsWith('boot')) return 'startup';
  if (name.startsWith('ed')) return 'datetime';
  if (name.startsWith('hist')) return 'history';
  if (name.startsWith('el')) return 'err_log';
  if (name.startsWith('net') || name === 'seenNet' || name.startsWith('usb') || name === 'seenUsb') return 'info';
  if (name.startsWith('rx') && name !== 'rxMask' && name !== 'rxSecond') return 'menu';
  return 'home';
}
const H = n => `${globalOwner(n)}.${n}.val`;
const HT = n => `${globalOwner(n)}.${n}.txt`;
const block = (cond, yes, no) => [`if(${cond})`, '{', ...yes, ...(no ? ['}else', '{', ...no, '}'] : ['}'])];

// RGB565 colors
const COL_DARK = 2245;     // #0C192B
const COL_SUB = 10829;     // #2F496C
const COL_WHITE = 65535;   // #FFFFFF
const COL_BLUE = 2810;     // #0B5ED7
const COL_GREEN = 7210;    // #198754
const COL_YELLOW = 45889;  // #B4690E
const COL_RED = 51525;     // #C92A2A
const COL_MUTED = 35959;   // Muted grey for locked Start button
const COL_WELL_OFF = 54939; // #D2DFEE inactive service output toggle
const COL_PRESS_EDGE = 4359;    // #10233B sunken outer edge
const COL_PRESS_CAVITY = 10829; // #2F496C sunken top/left inset shadow
const COL_PRESS_RING = 19249;   // #48648B inner circle ring shadow
const COL_PRESS_RIM = 59262;    // #E5EEF6 lower/right bevel catchlight
const COL_CARD_BG = 61375;      // #EEF4FA Zone card interior
const COL_ROW_A = 63455;        // #F6FAFF alternating barcode row A
const COL_ROW_B = 59262;        // #E5EEF6 alternating barcode row B
const COL_CAP = 6865;           // #1C5B8C TIME well caption
const COL_OP_IDLE = 6538;       // #1E3352 blends with footer Operator chip
const COL_OP_MUTED = 48764;     // #B8CDE6 muted placeholder label

// Nextion Box Speaker audio (Channel 0 = touch click, Channel 1 = system chimes/alarms)
const AUDIO_TOUCH = 'play 0,0,0';
const AUDIO_READY = 'play 1,1,0';
const AUDIO_ALARM = 'play 1,2,0';
const DEFAULT_VOLUME = 100;

// Font IDs in manifest (after 0.zi, 3.zi, 4.zi): 5->SegoeUI18.. Wait: build order maps IDs 3..8!
// Wait: existing manifest order: 0.zi(0), 3.zi(1), 4.zi(2), 5.zi(3=18px), 6.zi(4=24px), 7.zi(5=32px), 8.zi(6=72px), 9.zi(7=88px), 10.zi(8=48px)
const FONT_18 = 3, FONT_24 = 4, FONT_32 = 5, FONT_48 = 8;

function number(name, value = 0, global = false) {
  return apply(variable(name), { sta: 0, val: value, vscope: global ? 1 : 0 });
}

function strVar(name, initial = '', maxLen = 48, global = false) {
  return apply(variable(name), { sta: 1, txt: initial, txt_maxl: maxLen, vscope: global ? 1 : 0 });
}

function formatTimerLines(globalVarName, textName, prefix = '') {
  return [
    `nMin.val=${H(globalVarName)}/60`,
    `nSec.val=${H(globalVarName)}%60`,
    `${textName}.txt="${prefix}"`,
    `if(nMin.val<10)`, `{`, `${textName}.txt+="0"`, `}`,
    `cov nMin.val,tmpTime.txt,0`,
    `${textName}.txt+=tmpTime.txt`,
    `${textName}.txt+=":"`,
    `if(nSec.val<10)`, `{`, `${textName}.txt+="0"`, `}`,
    `cov nSec.val,tmpTime.txt,0`,
    `${textName}.txt+=tmpTime.txt`
  ];
}

function formatTenthsLines(valExpr, textName, prefix = '', suffix = '') {
  return [
    `${textName}.txt="${prefix}"`,
    `nTmp.val=${valExpr}`,
    `if(nTmp.val<0)`, `{`, `${textName}.txt+="-"`, `nTmp.val=0-nTmp.val`, `}`,
    `nMin.val=nTmp.val/10`,
    `cov nMin.val,tmpTime.txt,0`,
    `${textName}.txt+=tmpTime.txt`,
    `${textName}.txt+="."`,
    `nSec.val=nTmp.val%10`,
    `cov nSec.val,tmpTime.txt,0`,
    `${textName}.txt+=tmpTime.txt`,
    ...(suffix ? [`${textName}.txt+="${suffix}"`] : [])
  ];
}

function applyTempColorLines(globalValName, targetText) {
  return [
    `${targetText}.pco=${COL_BLUE}`,
    `if(${H(globalValName)}>=350&&${H(globalValName)}<370)`, `{`, `${targetText}.pco=${COL_GREEN}`, `}`,
    `if(${H(globalValName)}>=370&&${H(globalValName)}<=400)`, `{`, `${targetText}.pco=${COL_YELLOW}`, `}`,
    `if(${H(globalValName)}>400)`, `{`, `${targetText}.pco=${COL_RED}`, `}`
  ];
}

// Header icon sprite base picture IDs (placed right after 22 screen PNGs at picId 0..21)
const WIFI_BASE = 22; // 22..25: wifi_0..3
const USB_BASE = 26;  // 26..29: usb_unknown, usb_0, usb_1, usb_2
const WL_BASE = 30;         // 30: unknown; 31..34: wl_0..3_blue (5 sprites total)
const LED_BASE = 35;        // 35: dim, 36: green, 37: yellow, 38: red
const CHK_BASE = 39;        // 39: wait, 40: run, 41: ok, 42: err, 43: warn
const PLAY_BASE = 44;       // 44..53: ready/down/locked/stop/done/done_sm/cont_sm
const SAVE_BASE = 54;       // 54..60: up/down/wait/ok/ok_dim/err/err_dim
const LOGS_BASE = 61;       // 61: normal, 62: alert (!), 63: active, 64: active_alert (!)
const AV_BAR_BASE = 65;     // 65..75: av_bar_0..10 (340x36 slider sprites)
const AV_MUTE_BASE = 76;    // 76: av_mute_off, 77: av_mute_on (66x42)
const DL_TAB_BASE = 78;     // 78..83: dl_all/done/stop x off/on
const SVC_OUT_BASE = 84;    // 84..101: svc_p1..5, fan, drn, ledg, ledr x off/on
const SVC_HEAT_BASE = 102;  // 102..113: svc_h_off/25/50/75/100/dual x off/on
const SVC_P25_BASE = 114;   // 114..117: svc_arm/dis x off/on
const HOME_STOP_BASE = 118; // 118: home_stop_all, 119: home_wake (136x38)
const COL_AMBER = 49857;    // #C25A0A thermal sanitization action button

// gSleep = savedDim10 * 10000000 + sleepMin * 10000 + idleSec (0 = Auto-Sleep OFF)
const clearIdleOnlyLines = () => [
  `nTmp.val=${H('gSleep')}/10000`,
  `${H('gSleep')}=nTmp.val*10000`
];

const resetIdleLines = () => [
  `if(${H('gSleep')}>=10000000)`, `{`,
  `nTmp.val=${H('gSleep')}/10000000`,
  `dim=nTmp.val*10`,
  `${H('gSleep')}=${H('gSleep')}%10000000`,
  `}`,
  `nTmp.val=${H('gSleep')}/10000`,
  `${H('gSleep')}=nTmp.val*10000`
];

const txFixed = (fc, pay) => [
  `${HT('cfgTx')}="${proto.encode(fc, pay).slice(0, -2)}"`,
  `prints ${HT('cfgTx')},0`,
  `printh 0D 0A`
];

function pressHotspot(picId, name, x, y, w, h, lines, mode = 'rect') {
  const isSimpleJump = lines.length === 1 && /^page\s+\d+$/.test(lines[0].trim());
  const upLines = isSimpleJump ? lines : [`picq ${x},${y},${w},${h},${picId}`, ...lines];
  const c = hotspot(name, x, y, w, h, upLines);
  let downLines;
  if (mode === 'circle') {
    const cx = Math.round(x + w / 2);
    const cy = Math.round(y + h / 2);
    const r = Math.floor(Math.min(w, h) / 2);
    const m = Math.round(w * 0.16);
    downLines = [
      `xpic ${x + m + 1},${y + m + 1},${w - 2 * m - 1},${h - 2 * m - 1},${x + m - 1},${y + m - 1},${picId}`,
      `cir ${cx},${cy},${r - 1},${COL_PRESS_EDGE}`,
      `cir ${cx},${cy},${r - 2},${COL_PRESS_CAVITY}`,
      `cir ${cx},${cy},${r - 3},${COL_PRESS_RING}`
    ];
  } else if (mode === 'frame') {
    downLines = [
      `fill ${x},${y},${w},3,${COL_PRESS_CAVITY}`,
      `fill ${x},${y},3,${h},${COL_PRESS_CAVITY}`,
      `line ${x + 1},${y + h - 1},${x + w - 1},${y + h - 1},${COL_PRESS_RIM}`,
      `line ${x + w - 1},${y + 1},${x + w - 1},${y + h - 1},${COL_PRESS_RIM}`,
      `draw ${x},${y},${x + w - 1},${y + h - 1},${COL_PRESS_EDGE}`
    ];
  } else {
    downLines = [
      `fill ${x},${y},${w},3,${COL_PRESS_CAVITY}`,
      `fill ${x},${y},3,${h},${COL_PRESS_CAVITY}`,
      `xpic ${x + 3},${y + 3},${w - 4},${h - 4},${x + 1},${y + 1},${picId}`,
      `line ${x + 1},${y + h - 1},${x + w - 1},${y + h - 1},${COL_PRESS_RIM}`,
      `line ${x + w - 1},${y + 1},${x + w - 1},${y + h - 1},${COL_PRESS_RIM}`,
      `draw ${x},${y},${x + w - 1},${y + h - 1},${COL_PRESS_EDGE}`
    ];
  }
  event(c, 'codesdown', [AUDIO_TOUCH, ...downLines]);
  return c;
}

function ledColorPicLines() {
  return [
    `stLed.pic=${LED_BASE + 3}`,
    `if(${H('gState')}==0||${H('gState')}==2)`, `{`, `stLed.pic=${LED_BASE + 1}`, `}`,
    `if(${H('gState')}==4)`, `{`, `stLed.pic=${LED_BASE}`, `}`,
    `if(${H('gState')}==1||${H('gState')}==5)`, `{`, `stLed.pic=${LED_BASE + 2}`, `}`,
    `if(${H('gState')}==6)`, `{`, `stLed.pic=${LED_BASE + 2}`, `}`
  ];
}

function renderHeaderLines(isLogsPage = false) {
  return [
    `stDev.txt="ERROR"`,
    `if(${H('gState')}==0)`, `{`, `stDev.txt="READY"`, `}`,
    `if(${H('gState')}==4)`, `{`, `stDev.txt="STANDBY"`, `}`,
    `if(${H('gState')}==1)`, `{`, `stDev.txt="INITIALIZING"`, `}`,
    `if(${H('gState')}==2)`, `{`, `stDev.txt="RUNNING"`, `}`,
    `if(${H('gState')}==5)`, `{`, `stDev.txt="WARM UP"`, `}`,
    `if(${H('gState')}==6)`, `{`, `stDev.txt="WARNING"`, `}`,
    ...ledColorPicLines(),
    `btnLogs.pic=${isLogsPage ? LOGS_BASE + 2 : LOGS_BASE}`,
    `if(${H('gState')}==3||${H('gState')}==6)`, `{`, `btnLogs.pic=${isLogsPage ? LOGS_BASE + 3 : LOGS_BASE + 1}`, `}`,
    `if(${H('errCode')}>0)`, `{`, `btnLogs.pic=${isLogsPage ? LOGS_BASE + 3 : LOGS_BASE + 1}`, `}`,
    // Wi-Fi sprite & footer Cloud label (W20 persisted once received -> Waiting when unseen)
    `wifi.pic=${WIFI_BASE}`,
    `fNet.txt="Cloud: Waiting"`,
    `if(${H('seenNet')}==1)`, `{`,
    `if(${H('netCloud')}==0)`, `{`, `fNet.txt="Cloud: Offline"`, `}`,
    `if(${H('netCloud')}==1)`, `{`, `wifi.pic=${WIFI_BASE + 1}`, `fNet.txt="Cloud: Wi-Fi"`, `}`,
    `if(${H('netCloud')}==2)`, `{`, `wifi.pic=${WIFI_BASE + 2}`, `fNet.txt="Cloud: Error"`, `}`,
    `if(${H('netCloud')}==3)`, `{`, `wifi.pic=${WIFI_BASE + 3}`, `fNet.txt="Cloud: Online"`, `}`,
    `}`,
    // USB 1 & USB 2 sprites (W30 persisted once received)
    `usba.pic=${USB_BASE}`,
    `usbb.pic=${USB_BASE}`,
    `if(${H('seenUsb')}==1)`, `{`,
    ...[0, 1, 2].flatMap(v => [`if(${H('usbNat')}==${v})`, `{`, `usba.pic=${USB_BASE + 1 + v}`, `}`]),
    ...[0, 1, 2].flatMap(v => [`if(${H('usbCh376')}==${v})`, `{`, `usbb.pic=${USB_BASE + 1 + v}`, `}`]),
    `}`,
    // Water Level beaker sprite (W1E only, blue fill, persisted once received)
    `wl.pic=${WL_BASE}`,
    `if(${H('waterLevel')}>=0)`, `{`,
    ...[0, 1, 2, 3].flatMap(v => [`if(${H('waterLevel')}==${v})`, `{`, `wl.pic=${WL_BASE + 1 + v}`, `}`]),
    `}`
  ];
}

function bagCountLines(startIdx, outText, suffix) {
  const lines = [`nTmp.val=0`];
  for (let i = startIdx; i < startIdx + 8; i++) {
    lines.push(
      `strlen ${HT('bc' + i)},nMin.val`,
      `if(nMin.val>0)`, `{`, `nTmp.val++`, `}`
    );
  }
  lines.push(
    `cov nTmp.val,tmpTime.txt,0`,
    `${outText}.txt=tmpTime.txt`,
    `${outText}.txt+="${suffix}"`
  );
  return lines;
}

function syncGlobalRunLines() {
  return [
    `${H('gRun')}=0`,
    `if(${H('gRunA')}==2||${H('gRunB')}==2)`, `{`, `${H('gRun')}=2`, `}`,
    `if(${H('gRunA')}==3||${H('gRunB')}==3)`, `{`, `${H('gRun')}=3`, `}`,
    `if(${H('gRunA')}==1||${H('gRunB')}==1)`, `{`, `${H('gRun')}=1`, `}`
  ];
}

function renderZonePlayLines(btnName, doneName, contName, runVar) {
  return [
    `if(${H(runVar)}==3)`, `{`,
    `vis ${btnName},0`, `tsw ${btnName},0`,
    `vis ${doneName},1`, `tsw ${doneName},1`, `${doneName}.pic=${PLAY_BASE + 5}`,
    `vis ${contName},1`,
    `nTmp.val=0`,
    `if(${H('gState')}==0||${H('gState')}==2)`, `{`, `nTmp.val=1`, `}`,
    `if(${H('gState')}==6)`, `{`, `nTmp.val=1`, `}`,
    `if(${H('seenWater')}==1&&${H('tempWater')}<=350)`, `{`, `nTmp.val=0`, `}`,
    `if(nTmp.val==1)`, `{`,
    `tsw ${contName},1`,
    `${contName}.pic=${PLAY_BASE + 7}`,
    `}else`, `{`,
    `tsw ${contName},0`,
    `${contName}.pic=${PLAY_BASE + 9}`,
    `}`,
    `}else`, `{`,
    `vis ${doneName},0`, `tsw ${doneName},0`,
    `vis ${contName},0`, `tsw ${contName},0`,
    `vis ${btnName},1`,
    `if(${H(runVar)}==1)`, `{`,
    `tsw ${btnName},1`,
    `${btnName}.pic=${PLAY_BASE + 3}`,
    `}`,
    `if(${H(runVar)}==2)`, `{`,
    `tsw ${btnName},1`,
    `${btnName}.pic=${PLAY_BASE + 4}`,
    `}`,
    `if(${H(runVar)}==0)`, `{`,
    `nTmp.val=0`,
    `if(${H('gState')}==0||${H('gState')}==2)`, `{`, `nTmp.val=1`, `}`,
    `if(${H('gState')}==6)`, `{`, `nTmp.val=1`, `}`,
    `if(${H('seenWater')}==1&&${H('tempWater')}<=350)`, `{`, `nTmp.val=0`, `}`,
    `if(nTmp.val==1)`, `{`,
    `tsw ${btnName},1`,
    `${btnName}.pic=${PLAY_BASE}`,
    `}else`, `{`,
    `tsw ${btnName},0`,
    `${btnName}.pic=${PLAY_BASE + 2}`,
    `}`,
    `}`,
    `}`
  ];
}

function setZoneBarcodeVisibleLines(zoneTag, show) {
  const prefix = zoneTag === 'A' ? 'bcA' : 'bcB';
  const hdr = `${prefix}Hdr`;
  const zoneWidgets = [`btnPlay${zoneTag}`, `btnDone${zoneTag}`, `btnCont${zoneTag}`, `cap${zoneTag}`, `tm${zoneTag}`];
  const overlayWidgets = [hdr, ...Array.from({ length: 8 }, (_, i) => `${prefix}${i}`)];
  if (show) {
    return [
      `tsw dn${zoneTag},0`,
      `tsw up${zoneTag},0`,
      ...zoneWidgets.map(w => `vis ${w},0`),
      ...overlayWidgets.map(w => `vis ${w},1`)
    ];
  }
  return [
    ...overlayWidgets.map(w => `vis ${w},0`),
    `vis btnDone${zoneTag},0`,
    `vis btnCont${zoneTag},0`,
    `tsw dn${zoneTag},1`,
    `tsw up${zoneTag},1`,
    `vis cap${zoneTag},1`,
    `vis tm${zoneTag},1`
  ];
}

function renderOpChipLines() {
  return [
    `if(${H('bcTarget')}==3)`, `{`,
    `opTxt.bco=${COL_BLUE}`,
    `opTxt.pco=${COL_WHITE}`,
    `opTxt.txt="SCAN OPERATOR..."`,
    `}else`, `{`,
    `opTxt.bco=${COL_OP_IDLE}`,
    `strlen ${HT('bcOp')},nTmp.val`,
    `if(nTmp.val>0)`, `{`,
    `opTxt.pco=${COL_WHITE}`,
    `opTxt.txt="OP: "`,
    `opTxt.txt+=${HT('bcOp')}`,
    `}else`, `{`,
    `opTxt.pco=${COL_OP_MUTED}`,
    `opTxt.txt="Operator: --"`,
    `}`,
    `}`
  ];
}

function renderZoneBarcodeOverlayLines(zoneTag, startSlot, hdrName) {
  const prefix = zoneTag === 'A' ? 'bcA' : 'bcB';
  const targetVal = zoneTag === 'A' ? 1 : 2;
  return [
    `if(${H('bcTarget')}==${targetVal})`, `{`,
    `${hdrName}.bco=${COL_BLUE}`,
    `${hdrName}.pco=${COL_WHITE}`,
    `${hdrName}.txt="ZONE ${zoneTag} - SCAN READY"`,
    `}else`, `{`,
    `${hdrName}.bco=${COL_CARD_BG}`,
    `${hdrName}.pco=${COL_BLUE}`,
    `${hdrName}.txt="ZONE ${zoneTag} - BAGS"`,
    `}`,
    ...Array.from({ length: 8 }, (_, i) => {
      const slot = startSlot + i;
      const slotLabel = String(slot + 1).padStart(2, '0');
      const rowName = `${prefix}${i}`;
      return [
        `${rowName}.txt=" ${slotLabel}: "`,
        `strlen ${HT('bc' + slot)},nTmp.val`,
        `if(nTmp.val>0)`, `{`,
        `${rowName}.txt+=${HT('bc' + slot)}`,
        `${rowName}.pco=${COL_DARK}`,
        `}else`, `{`,
        `${rowName}.txt+="--"`,
        `${rowName}.pco=${COL_SUB}`,
        `}`
      ];
    }).flat()
  ];
}

function renderHomeSaveBtnLines() {
  return [
    `btnSave.pic=${SAVE_BASE}`,
    `if(${H('cfgPending')}==1&&${H('cfgSel')}==0)`, `{`, `btnSave.pic=${SAVE_BASE + 2}`, `}`,
    `if(${H('saveFlashSec')}>0&&${H('saveFlashKind')}==1)`, `{`,
    `btnSave.pic=${SAVE_BASE + 3}`,
    `if(${H('saveFlashBlk')}==1)`, `{`, `btnSave.pic=${SAVE_BASE + 4}`, `}`,
    `}`,
    `if(${H('saveFlashSec')}>0&&${H('saveFlashKind')}==2)`, `{`,
    `btnSave.pic=${SAVE_BASE + 5}`,
    `if(${H('saveFlashBlk')}==1)`, `{`, `btnSave.pic=${SAVE_BASE + 6}`, `}`,
    `}`
  ];
}

function renderZoneTimeWellLines(runVar, goalVar, elapVar, textName, capName) {
  return [
    `if(${H(runVar)}==0)`, `{`,
    `${capName}.txt="TIME"`,
    ...formatTimerLines(goalVar, textName),
    `}else`, `{`,
    `${capName}.txt="ELAPSED"`,
    `if(${H(goalVar)}>0)`, `{`,
    ...formatTimerLines(goalVar, capName, 'TARGET '),
    `}`,
    ...formatTimerLines(elapVar, textName),
    `}`
  ];
}

function renderHomeDisplaysLines() {
  return [
    ...renderHeaderLines(),
    ...bagCountLines(0, 'bagsA', '/8'),
    ...bagCountLines(8, 'bagsB', '/8'),
    // 1. Center PV / Bath Temp (W12 — strictly read-only)
    `tempMain.txt="--"`,
    `tempMain.pco=${COL_DARK}`,
    `if(${H('seenWater')}==1)`, `{`,
    ...formatTenthsLines(H('tempWater'), 'tempMain'),
    ...applyTempColorLines('tempWater', 'tempMain'),
    `}`,
    // 2. Center SP / Setpoint (W40 — dedicated editable well)
    `if(${H('gEditing')}==1)`, `{`,
    ...formatTenthsLines(H('gTarget'), 'spVal'),
    `spVal.pco=${COL_BLUE}`,
    `}else`, `{`,
    `spVal.txt="--"`,
    `spVal.pco=${COL_DARK}`,
    `if(${H('cfgKnown0')}==1)`, `{`,
    ...formatTenthsLines(H('cfgRaw0'), 'spVal'),
    `}`,
    `}`,
    // 3. Save notice
    `saveNotice.txt="Ready"`,
    `if(${H('gEditing')}==1)`, `{`, `saveNotice.txt="Tap Save"`, `}`,
    `if(${H('cfgPending')}==1)`, `{`, `saveNotice.txt="Waiting LPC..."`, `}`,
    `if(${H('cfgResult')}==1)`, `{`, `saveNotice.txt="Confirmed"`, `}`,
    `if(${H('cfgResult')}==2)`, `{`, `saveNotice.txt="No confirm"`, `}`,
    `if(${H('cfgResult')}==3)`, `{`, `saveNotice.txt="Out of range"`, `}`,
    `if(${H('cfgResult')}==4)`, `{`, `saveNotice.txt="Adjust SP first"`, `}`,
    ...renderHomeSaveBtnLines(),
    `btnStopAll.pic=${HOME_STOP_BASE}`,
    `if(${H('gState')}==4)`, `{`, `btnStopAll.pic=${HOME_STOP_BASE + 1}`, `}`,
    ...renderOpChipLines(),
    // 4. Zone A & Zone B (render Play/Pause/TIME normally, or toggleable barcode list if open)
    `if(bcOpenA.val==0)`, `{`,
    ...renderZoneTimeWellLines('gRunA', 'gZoneA', 'gElapA', 'tmA', 'capA'),
    ...renderZonePlayLines('btnPlayA', 'btnDoneA', 'btnContA', 'gRunA'),
    `}else`, `{`,
    ...renderZoneBarcodeOverlayLines('A', 0, 'bcAHdr'),
    `}`,
    `if(bcOpenB.val==0)`, `{`,
    ...renderZoneTimeWellLines('gRunB', 'gZoneB', 'gElapB', 'tmB', 'capB'),
    ...renderZonePlayLines('btnPlayB', 'btnDoneB', 'btnContB', 'gRunB'),
    `}else`, `{`,
    ...renderZoneBarcodeOverlayLines('B', 8, 'bcBHdr'),
    `}`
  ];
}

function buildBatchTimestampTxLines(fcHex, fcDec, prefixChar = '', suffixChar = '') {
  const payLen = 14 + prefixChar.length + suffixChar.length;
  const lenHex = payLen.toString(16).toUpperCase().padStart(2, '0');
  const extraSum = (prefixChar ? prefixChar.charCodeAt(0) : 0) + (suffixChar ? suffixChar.charCodeAt(0) : 0);
  const hexMap = (src) => [
    `nSec.val=${src}`,
    ...Array.from({ length: 16 }, (_, i) => [
      `if(nSec.val==${i})`, `{`, `${HT('cfgTx')}+="${i.toString(16).toUpperCase()}"`, `}`
    ]).flat()
  ];
  return [
    `${HT('cfgTx')}=":W${fcHex}${lenHex}${prefixChar}"`,
    `if(rtc0<1000)`, `{`, `${HT('cfgTx')}+="0"`, `}`,
    `if(rtc0<100)`, `{`, `${HT('cfgTx')}+="0"`, `}`,
    `if(rtc0<10)`, `{`, `${HT('cfgTx')}+="0"`, `}`,
    `cov rtc0,tmpTime.txt,0`,
    `${HT('cfgTx')}+=tmpTime.txt`,
    ...['rtc1', 'rtc2', 'rtc3', 'rtc4', 'rtc5'].flatMap(attr => [
      `if(${attr}<10)`, `{`, `${HT('cfgTx')}+="0"`, `}`,
      `cov ${attr},tmpTime.txt,0`,
      `${HT('cfgTx')}+=tmpTime.txt`
    ]),
    ...(suffixChar ? [`${HT('cfgTx')}+="${suffixChar}"`] : []),
    `nMin.val=${87 + fcDec + payLen + extraSum + 14 * 48}`,
    ...[1, 10, 100, 1000].flatMap(d => [
      `nSec.val=rtc0/${d}`,
      `nSec.val=nSec.val%10`,
      `nMin.val+=nSec.val`
    ]),
    ...['rtc1', 'rtc2', 'rtc3', 'rtc4', 'rtc5'].flatMap(attr => [
      `nSec.val=${attr}/10`,
      `nSec.val=nSec.val%10`,
      `nMin.val+=nSec.val`,
      `nSec.val=${attr}%10`,
      `nMin.val+=nSec.val`
    ]),
    `nMin.val=nMin.val%256`,
    `nMin.val=256-nMin.val`,
    `nMin.val=nMin.val%256`,
    ...hexMap('nMin.val/16'),
    ...hexMap('nMin.val%16'),
    `prints ${HT('cfgTx')},0`,
    `printh 0D 0A`
  ];
}

function buildSaveCalibLines(isHomeW40 = false) {
  const hexMap = (src) => [
    `nSec.val=${src}`,
    ...Array.from({ length: 16 }, (_, i) => [
      `if(nSec.val==${i})`, `{`, `${HT('cfgTx')}+="${i.toString(16).toUpperCase()}"`, `}`
    ]).flat()
  ];
  const encodeAndSend = [
    `${H('cfgWant')}=nTmp.val`,
    `${HT('cfgPay')}=""`,
    `nMin.val=155`,
    `nMin.val+=${H('cfgSel')}`,
    `if(nTmp.val<0)`, `{`,
    `${HT('cfgPay')}+="-"`,
    `nTmp.val=0-nTmp.val`,
    `nMin.val+=189`,
    `if(nTmp.val<100)`, `{`, `${HT('cfgPay')}+="0"`, `}`,
    `if(nTmp.val<10)`, `{`, `${HT('cfgPay')}+="0"`, `}`,
    `}else`, `{`,
    `nMin.val+=192`,
    `if(nTmp.val<1000)`, `{`, `${HT('cfgPay')}+="0"`, `}`,
    `if(nTmp.val<100)`, `{`, `${HT('cfgPay')}+="0"`, `}`,
    `if(nTmp.val<10)`, `{`, `${HT('cfgPay')}+="0"`, `}`,
    `}`,
    `cov nTmp.val,tmpTime.txt,0`,
    `${HT('cfgPay')}+=tmpTime.txt`,
    `${HT('cfgTx')}=":W4"`,
    `cov ${H('cfgSel')},tmpTime.txt,0`,
    `${HT('cfgTx')}+=tmpTime.txt`,
    `${HT('cfgTx')}+="04"`,
    `${HT('cfgTx')}+=${HT('cfgPay')}`,
    ...[1, 10, 100, 1000].flatMap(d => [
      `nSec.val=nTmp.val/${d}`,
      `nSec.val=nSec.val%10`,
      `nMin.val+=nSec.val`
    ]),
    `nMin.val=nMin.val%256`,
    `nMin.val=256-nMin.val`,
    `nMin.val=nMin.val%256`,
    ...hexMap('nMin.val/16'),
    ...hexMap('nMin.val%16'),
    `${H('cfgAge')}=0`,
    `${H('cfgResult')}=0`,
    `${H('cfgPending')}=1`,
    `prints ${HT('cfgTx')},0`,
    `printh 0D 0A`
  ];

  if (isHomeW40) {
    return [
      `if(${H('cfgPending')}==0)`, `{`,
      `if(${H('gEditing')}==1)`, `{`,
      `${H('cfgSel')}=0`,
      `nTmp.val=${H('gTarget')}`,
      `if(nTmp.val>=300&&nTmp.val<=450)`, `{`,
      `${H('gEditing')}=0`,
      `${H('saveFlashSec')}=0`, `${H('saveFlashKind')}=0`, `${H('saveFlashBlk')}=0`,
      ...encodeAndSend,
      `}else`, `{`,
      `${H('cfgResult')}=3`,
      `${H('saveFlashKind')}=2`, `${H('saveFlashSec')}=2`, `${H('saveFlashBlk')}=0`,
      `}`,
      `}else`, `{`,
      `${H('cfgResult')}=4`,
      `${H('saveFlashKind')}=2`, `${H('saveFlashSec')}=2`, `${H('saveFlashBlk')}=0`,
      `}`,
      ...renderHomeDisplaysLines(),
      `}else`, `{`,
      ...renderHomeSaveBtnLines(),
      `}`
    ];
  }

  return [
    `if(${H('cfgPending')}==0)`, `{`,
    `if(${H('cfgDirty')}==1)`, `{`,
    `nTmp.val=${H('cfgWhole')}*10`,
    `nTmp.val+=${H('cfgFrac')}`,
    `if(${H('cfgNeg')}==1)`, `{`, `nTmp.val=0-nTmp.val`, `}`,
    `if(nTmp.val>=-999&&nTmp.val<=9999)`, `{`,
    ...encodeAndSend,
    `}else`, `{`,
    `${H('cfgResult')}=3`,
    `}`,
    `}else`, `{`,
    `${H('cfgResult')}=4`,
    `}`,
    `}`
  ];
}

// ==================== UART PARSER (CONSTANT u[0..5] STREAMING) ====================
function buildUartParserLines(pageRenderLines) {
  const nibble = (src, out, failVal = 0) => [
    `${H('rxCh')}=${src}`,
    `${H(out)}=-1`,
    `if(${H('rxCh')}>=48&&${H('rxCh')}<=57)`, `{`, `${H(out)}=${H('rxCh')}-48`, `}`,
    `if(${H('rxCh')}>=65&&${H('rxCh')}<=70)`, `{`, `${H(out)}=${H('rxCh')}-55`, `}`,
    `if(${H('rxCh')}>=97&&${H('rxCh')}<=102)`, `{`, `${H(out)}=${H('rxCh')}-87`, `}`,
    `if(${H(out)}<0)`, `{`, `${H('rxOk')}=${failVal}`, `}`
  ];
  const byteAt = (a, b, out) => [
    ...nibble(`u[${a}]`, 'rxHi'),
    ...nibble(`u[${b}]`, 'rxLo'),
    `${H(out)}=${H('rxHi')}*16`,
    `${H(out)}+=${H('rxLo')}`
  ];

  const appendHexByteTo = (txt, expr) => {
    const nib = (nExpr) => [
      `nMin.val=${nExpr}`,
      `if(nMin.val>=0&&nMin.val<=9)`, `{`, `cov nMin.val,tmpTime.txt,0`, `${txt}+=tmpTime.txt`, `}`,
      ...[10, 11, 12, 13, 14, 15].flatMap((v, idx) => [
        `if(nMin.val==${v})`, `{`, `${txt}+="${'ABCDEF'[idx]}"`, `}`
      ])
    ];
    return [
      `nSec.val=${expr}`,
      `nSec.val=nSec.val%256`,
      ...nib('nSec.val/16'),
      ...nib('nSec.val%16')
    ];
  };

  const appendTenthsToTmpPay = (expr) => [
    `nTmp.val=${expr}`,
    `if(nTmp.val<0)`, `{`, `tmpPay.txt+="-"`, `nTmp.val=0-nTmp.val`, `}`,
    `nMin.val=nTmp.val/10`,
    `cov nMin.val,tmpTime.txt,0`,
    `tmpPay.txt+=tmpTime.txt`,
    `tmpPay.txt+="."`,
    `nSec.val=nTmp.val%10`,
    `cov nSec.val,tmpTime.txt,0`,
    `tmpPay.txt+=tmpTime.txt`
  ];

  const formatRxNumTo = (targetTxt) => [
    `${HT(targetTxt)}=""`,
    `${H('rxWork')}=${H('rxNum')}`,
    `if(${H('rxWork')}<0)`, `{`, `${HT(targetTxt)}="-"`, `${H('rxWork')}=0-${H('rxWork')}`, `}`,
    `${H('rxPart')}=${H('rxWork')}/10`,
    `cov ${H('rxPart')},${HT('rxNumStr')},0`,
    `${HT(targetTxt)}+=${HT('rxNumStr')}`,
    `${HT(targetTxt)}+="."`,
    `${H('rxPart')}=${H('rxWork')}%10`,
    `cov ${H('rxPart')},${HT('rxNumStr')},0`,
    `${HT(targetTxt)}+=${HT('rxNumStr')}`
  ];

  const formatRxNumHundredthsTo = (targetTxt) => [
    `${HT(targetTxt)}=""`,
    `${H('rxWork')}=${H('rxNum')}`,
    `if(${H('rxWork')}<0)`, `{`, `${HT(targetTxt)}="-"`, `${H('rxWork')}=0-${H('rxWork')}`, `}`,
    `${H('rxPart')}=${H('rxWork')}/100`,
    `cov ${H('rxPart')},${HT('rxNumStr')},0`,
    `${HT(targetTxt)}+=${HT('rxNumStr')}`,
    `${HT(targetTxt)}+="."`,
    `${H('rxPart')}=${H('rxWork')}%100`,
    `if(${H('rxPart')}<10)`, `{`, `${HT(targetTxt)}+="0"`, `}`,
    `cov ${H('rxPart')},${HT('rxNumStr')},0`,
    `${HT(targetTxt)}+=${HT('rxNumStr')}`
  ];

  const initStreamState = [
    `${H('rxSum')}=87+${H('rxFc')}`,
    `${H('rxSum')}+=${H('rxLen')}`,
    `${H('rxKind')}=0`,
    `${H('rxStart')}=1`,
    `${H('rxNum')}=0`, `${H('rxNeg')}=0`,
    `${H('rxIpNum')}=0`, `${H('rxIpDig')}=0`, `${H('rxIpPart')}=0`,
    `rxF0.val=0`, `rxF1.val=0`, `rxF2.val=0`, `rxF3.val=0`, `rxF4.val=0`, `rxF5.val=0`,
    `if(${H('rxFc')}==17||${H('rxFc')}==18)`, `{`, `${H('rxKind')}=1`, `}`,
    `if(${H('rxFc')}==20||${H('rxFc')}==21)`, `{`, `${H('rxKind')}=1`, `}`,
    `if(${H('rxFc')}==29||${H('rxFc')}==51)`, `{`, `${H('rxKind')}=1`, `}`,
    `if(${H('rxFc')}>=64&&${H('rxFc')}<=79)`, `{`, `${H('rxKind')}=1`, `}`,
    `if(${H('rxFc')}>=26&&${H('rxFc')}<=28)`, `{`, `${H('rxKind')}=2`, `}`,
    `if(${H('rxFc')}==30||${H('rxFc')}==32)`, `{`, `${H('rxKind')}=3`, `}`,
    `if(${H('rxFc')}==48)`, `{`, `${H('rxKind')}=3`, `}`,
    `if(${H('rxFc')}==49||${H('rxFc')}==50)`, `{`, `${H('rxKind')}=4`, `}`,
    `if(${H('rxFc')}>=1&&${H('rxFc')}<=16)`, `{`, `${H('rxKind')}=5`, `}`,
    `if(${H('rxFc')}==22)`, `{`, `${H('rxKind')}=5`, `}`,
    `if(${H('rxFc')}==80)`, `{`, `${H('rxKind')}=6`, `}`,
    `if(${H('rxFc')}>=81&&${H('rxFc')}<=92)`, `{`, `${H('rxKind')}=7`, `}`,
    `if(${H('rxFc')}==94)`, `{`, `${H('rxKind')}=7`, `}`,
    `if(${H('rxFc')}==93)`, `{`, `${H('rxKind')}=8`, `}`,
    `if(${H('rxKind')}==1&&${H('rxLen')}==0)`, `{`, `${H('rxStart')}=0`, `}`,
    `if(${H('rxKind')}==1&&${H('rxLen')}>11)`, `{`, `${H('rxStart')}=0`, `}`,
    `if(${H('rxKind')}==2&&${H('rxLen')}<7)`, `{`, `${H('rxStart')}=0`, `}`,
    `if(${H('rxKind')}==2&&${H('rxLen')}>15)`, `{`, `${H('rxStart')}=0`, `}`,
    `if(${H('rxKind')}==3&&${H('rxLen')}!=2)`, `{`, `${H('rxStart')}=0`, `}`,
    `if(${H('rxKind')}==4&&${H('rxLen')}!=4)`, `{`, `${H('rxStart')}=0`, `}`,
    `if(${H('rxKind')}==5&&${H('rxLen')}!=32)`, `{`, `${H('rxStart')}=0`, `}`,
    `if(${H('rxKind')}==5)`, `{`, `tmpPay.txt=""`, `tmpTime.txt=""`, `}`,
    `if(${H('rxKind')}==6&&${H('rxLen')}!=15)`, `{`, `${H('rxStart')}=0`, `}`,
    `if(${H('rxKind')}==7&&${H('rxLen')}==0)`, `{`, `${H('rxStart')}=0`, `}`,
    `if(${H('rxKind')}==8&&${H('rxLen')}!=10)`, `{`, `${H('rxStart')}=0`, `}`
  ];

  const feedStreamByte = [
    // rxKind == 1: Signed 32-bit decimal
    `if(${H('rxKind')}==1)`, `{`,
    `if(${H('rxI')}==0&&${H('rxCh')}==45)`, `{`,
    `${H('rxNeg')}=1`,
    `if(${H('rxLen')}==1)`, `{`, `${H('rxStart')}=0`, `}`,
    `}else`, `{`,
    `if(${H('rxI')}==0&&${H('rxLen')}==11)`, `{`, `${H('rxStart')}=0`, `}`,
    `if(${H('rxCh')}>=48&&${H('rxCh')}<=57)`, `{`,
    `${H('rxDig')}=${H('rxCh')}-48`,
    `if(${H('rxNum')}>214748364)`, `{`, `${H('rxStart')}=0`, `}`,
    `if(${H('rxNum')}==214748364&&${H('rxDig')}>7)`, `{`, `${H('rxStart')}=0`, `}`,
    `if(${H('rxStart')}==1)`, `{`, `${H('rxNum')}=${H('rxNum')}*10`, `${H('rxNum')}+=${H('rxDig')}`, `}`,
    `}else`, `{`, `${H('rxStart')}=0`, `}`,
    `}`,
    `}`,
    // rxKind == 2: IPv4 octets -> rxF0..rxF3 (flat to keep brace depth <= 8)
    `if(${H('rxKind')}==2)`, `{`,
    `${H('rxWork')}=0`,
    `if(${H('rxCh')}>=48&&${H('rxCh')}<=57)`, `{`,
    `${H('rxWork')}=1`,
    `${H('rxDig')}=${H('rxCh')}-48`,
    `${H('rxIpNum')}=${H('rxIpNum')}*10`,
    `${H('rxIpNum')}+=${H('rxDig')}`,
    `${H('rxIpDig')}++`,
    `if(${H('rxIpNum')}>255||${H('rxIpDig')}>3)`, `{`, `${H('rxStart')}=0`, `}`,
    `}`,
    `if(${H('rxCh')}==46)`, `{`,
    `${H('rxWork')}=1`,
    `if(${H('rxIpDig')}==0||${H('rxIpPart')}>=3)`, `{`, `${H('rxStart')}=0`, `}`,
    `if(${H('rxStart')}==1&&${H('rxIpPart')}==0)`, `{`, `rxF0.val=${H('rxIpNum')}`, `}`,
    `if(${H('rxStart')}==1&&${H('rxIpPart')}==1)`, `{`, `rxF1.val=${H('rxIpNum')}`, `}`,
    `if(${H('rxStart')}==1&&${H('rxIpPart')}==2)`, `{`, `rxF2.val=${H('rxIpNum')}`, `}`,
    `if(${H('rxStart')}==1)`, `{`, `${H('rxIpPart')}++`, `${H('rxIpDig')}=0`, `${H('rxIpNum')}=0`, `}`,
    `}`,
    `if(${H('rxWork')}==0)`, `{`, `${H('rxStart')}=0`, `}`,
    `}`,
    // rxKind == 3: 2-byte fixed (W1E, W20, W30)
    `if(${H('rxKind')}==3)`, `{`,
    `if(${H('rxI')}==0)`, `{`, `rxF0.val=${H('rxCh')}`, `}`,
    `if(${H('rxI')}==1)`, `{`, `rxF1.val=${H('rxCh')}`, `}`,
    `}`,
    // rxKind == 4: 4-hex (W31, W32)
    `if(${H('rxKind')}==4)`, `{`,
    `${H('rxDig')}=-1`,
    `if(${H('rxCh')}>=48&&${H('rxCh')}<=57)`, `{`, `${H('rxDig')}=${H('rxCh')}-48`, `}`,
    `if(${H('rxCh')}>=65&&${H('rxCh')}<=70)`, `{`, `${H('rxDig')}=${H('rxCh')}-55`, `}`,
    `if(${H('rxCh')}>=97&&${H('rxCh')}<=102)`, `{`, `${H('rxDig')}=${H('rxCh')}-87`, `}`,
    `if(${H('rxDig')}<0)`, `{`, `${H('rxStart')}=0`, `}`,
    `if(${H('rxStart')}==1)`, `{`, `${H('rxNum')}=${H('rxNum')}*16`, `${H('rxNum')}+=${H('rxDig')}`, `}`,
    `}`,
    // rxKind == 5: 32-byte ASCII barcode with space trim
    `if(${H('rxKind')}==5)`, `{`,
    `if(${H('rxCh')}==32)`, `{`,
    `tmpTime.txt+=" "`,
    `}else`, `{`,
    `tmpPay.txt+=tmpTime.txt`,
    `tmpTime.txt=""`,
    `tmpCh.txt=" "`,
    `ucopy tmpCh.txt,0,1,0`,
    `tmpPay.txt+=tmpCh.txt`,
    `}`,
    `}`,
    // rxKind == 6: W50 (15 bytes)
    `if(${H('rxKind')}==6)`, `{`,
    `if(${H('rxI')}<9)`, `{`,
    `if(${H('rxCh')}<48||${H('rxCh')}>49)`, `{`, `${H('rxStart')}=0`, `}`,
    `rxF0.val=rxF0.val*2`,
    `if(${H('rxCh')}==49)`, `{`, `rxF0.val++`, `}`,
    `}`,
    `if(${H('rxI')}==9)`, `{`,
    `if(${H('rxCh')}<48||${H('rxCh')}>50)`, `{`, `${H('rxStart')}=0`, `}`,
    `rxF1.val=${H('rxCh')}-48`,
    `}`,
    `if(${H('rxI')}>=10&&${H('rxI')}<=12)`, `{`,
    `if(${H('rxCh')}<48||${H('rxCh')}>57)`, `{`, `${H('rxStart')}=0`, `}`,
    `${H('rxDig')}=${H('rxCh')}-48`,
    `rxF2.val=rxF2.val*10`,
    `rxF2.val+=${H('rxDig')}`,
    `}`,
    `if(${H('rxI')}==13)`, `{`,
    `if(${H('rxCh')}<48||${H('rxCh')}>49)`, `{`, `${H('rxStart')}=0`, `}`,
    `rxF3.val=${H('rxCh')}-48`,
    `}`,
    `if(${H('rxI')}==14)`, `{`,
    `if(${H('rxCh')}<48||${H('rxCh')}>49)`, `{`, `${H('rxStart')}=0`, `}`,
    `rxF4.val=${H('rxCh')}-48`,
    `}`,
    `}`,
    // rxKind == 7: W51..W5C comma-separated signed/unsigned ints -> rxF0..rxF5 (flat <= 8 depth)
    `if(${H('rxKind')}==7)`, `{`,
    `${H('rxWork')}=0`,
    `if(${H('rxCh')}==45)`, `{`,
    `${H('rxWork')}=1`,
    `if(${H('rxIpDig')}>0||${H('rxNeg')}==1)`, `{`, `${H('rxStart')}=0`, `}`,
    `if(${H('rxStart')}==1)`, `{`, `${H('rxNeg')}=1`, `}`,
    `}`,
    `if(${H('rxCh')}==44)`, `{`,
    `${H('rxWork')}=1`,
    `if(${H('rxIpDig')}==0||${H('rxIpPart')}>=5)`, `{`, `${H('rxStart')}=0`, `}`,
    `if(${H('rxStart')}==1&&${H('rxNeg')}==1)`, `{`, `${H('rxIpNum')}=0-${H('rxIpNum')}`, `}`,
    `if(${H('rxStart')}==1&&${H('rxIpPart')}==0)`, `{`, `rxF0.val=${H('rxIpNum')}`, `}`,
    `if(${H('rxStart')}==1&&${H('rxIpPart')}==1)`, `{`, `rxF1.val=${H('rxIpNum')}`, `}`,
    `if(${H('rxStart')}==1&&${H('rxIpPart')}==2)`, `{`, `rxF2.val=${H('rxIpNum')}`, `}`,
    `if(${H('rxStart')}==1&&${H('rxIpPart')}==3)`, `{`, `rxF3.val=${H('rxIpNum')}`, `}`,
    `if(${H('rxStart')}==1&&${H('rxIpPart')}==4)`, `{`, `rxF4.val=${H('rxIpNum')}`, `}`,
    `if(${H('rxStart')}==1)`, `{`, `${H('rxIpPart')}++`, `${H('rxIpNum')}=0`, `${H('rxIpDig')}=0`, `${H('rxNeg')}=0`, `}`,
    `}`,
    `if(${H('rxCh')}>=48&&${H('rxCh')}<=57)`, `{`,
    `${H('rxWork')}=1`,
    `${H('rxDig')}=${H('rxCh')}-48`,
    `if(${H('rxIpNum')}>214748364)`, `{`, `${H('rxStart')}=0`, `}`,
    `if(${H('rxIpNum')}==214748364&&${H('rxDig')}>7)`, `{`, `${H('rxStart')}=0`, `}`,
    `if(${H('rxStart')}==1)`, `{`, `${H('rxIpNum')}=${H('rxIpNum')}*10`, `${H('rxIpNum')}+=${H('rxDig')}`, `${H('rxIpDig')}++`, `}`,
    `}`,
    `if(${H('rxWork')}==0)`, `{`, `${H('rxStart')}=0`, `}`,
    `}`,
    // rxKind == 8: W5D (10 digits PPPPPTTTTT -> rxF0, rxF1)
    `if(${H('rxKind')}==8)`, `{`,
    `if(${H('rxCh')}<48||${H('rxCh')}>57)`, `{`, `${H('rxStart')}=0`, `}`,
    `if(${H('rxStart')}==1)`, `{`,
    `${H('rxDig')}=${H('rxCh')}-48`,
    `if(${H('rxI')}<5)`, `{`, `rxF0.val=rxF0.val*10`, `rxF0.val+=${H('rxDig')}`, `}else`, `{`, `rxF1.val=rxF1.val*10`, `rxF1.val+=${H('rxDig')}`, `}`,
    `}`,
    `}`
  ];

  const commitParsed = [
    // rxKind == 1: Signed integers
    `if(${H('rxKind')}==1)`, `{`,
    `if(${H('rxNeg')}==1)`, `{`, `${H('rxNum')}=0-${H('rxNum')}`, `}`,
    `if(${H('rxFc')}==17)`, `{`, `${H('tempBoard')}=${H('rxNum')}`, `${H('seenBoard')}=1`, `}`,
    `if(${H('rxFc')}==18)`, `{`, `${H('tempWater')}=${H('rxNum')}`, `${H('seenWater')}=1`, `}`,
    `if(${H('rxFc')}==20)`, `{`, `${H('tempZoneAVal')}=${H('rxNum')}`, `${H('seenZoneA')}=1`, `}`,
    `if(${H('rxFc')}==21)`, `{`, `${H('tempZoneBVal')}=${H('rxNum')}`, `${H('seenZoneB')}=1`, `}`,
    `if(${H('rxFc')}==29&&${H('rxNeg')}==0)`, `{`,
    `if(${H('rxLen')}<=5&&${H('rxNum')}<=65535)`, `{`, `cov ${H('rxNum')},${HT('netPort')},0`, `}`,
    `}`,
    `if(${H('rxFc')}==51&&${H('rxLen')}==1)`, `{`,
    `if(${H('rxNum')}>=0&&${H('rxNum')}<=3)`, `{`, `${H('rxMask')}=${H('rxNum')}`, `${H('seenMask')}=1`, `}`,
    `}`,
    `${H('rxDig')}=0`,
    `if(${H('rxLen')}>=4&&${H('rxLen')}<=5)`, `{`, `${H('rxDig')}=1`, `}`,
    ...Array.from({ length: 16 }, (_, i) => [
      `if(${H('rxFc')}==${64 + i}&&${H('rxDig')}==1)`, `{`,
      ...(i === 13 ? formatRxNumHundredthsTo('cfg13') : formatRxNumTo(`cfg${i}`)),
      ...(i < 5 ? [
        `${H('cfgRaw' + i)}=${H('rxNum')}`,
        `${H('cfgKnown' + i)}=1`,
        ...(i === 0 ? [`if(${H('gEditing')}==0)`, `{`, `${H('gTarget')}=${H('rxNum')}`, `}`] : []),
        `if(${H('cfgPending')}==1&&${H('cfgSel')}==${i})`, `{`,
        `if(${H('cfgWant')}==${H('rxNum')})`, `{`,
        `${H('cfgPending')}=0`, `${H('cfgResult')}=1`,
        ...(i === 0 ? [`${H('saveFlashKind')}=1`, `${H('saveFlashSec')}=2`, `${H('saveFlashBlk')}=0`] : []),
        `}`,
        `}`
      ] : []),
      `}`
    ]).flat(),
    `}`,
    // rxKind == 2: IPv4 addresses
    `if(${H('rxKind')}==2)`, `{`,
    `if(${H('rxIpPart')}==3&&${H('rxIpDig')}>0)`, `{`,
    `rxF3.val=${H('rxIpNum')}`,
    `cov rxF0.val,tmpPay.txt,0`,
    `tmpPay.txt+="."`,
    `cov rxF1.val,tmpTime.txt,0`, `tmpPay.txt+=tmpTime.txt`, `tmpPay.txt+="."`,
    `cov rxF2.val,tmpTime.txt,0`, `tmpPay.txt+=tmpTime.txt`, `tmpPay.txt+="."`,
    `cov rxF3.val,tmpTime.txt,0`, `tmpPay.txt+=tmpTime.txt`,
    `if(${H('rxFc')}==26)`, `{`, `${HT('netLocal')}=tmpPay.txt`, `}`,
    `if(${H('rxFc')}==27)`, `{`, `${HT('netMask')}=tmpPay.txt`, `}`,
    `if(${H('rxFc')}==28)`, `{`, `${HT('netServer')}=tmpPay.txt`, `}`,
    `}`,
    `}`,
    // rxKind == 3: W1E, W20, W30
    `if(${H('rxKind')}==3)`, `{`,
    `if(${H('rxFc')}==30&&rxF0.val==48)`, `{`,
    `if(rxF1.val>=48&&rxF1.val<=51)`, `{`, `${H('waterLevel')}=rxF1.val-48`, `}`,
    `}`,
    `if(${H('rxFc')}==32)`, `{`,
    `if(rxF0.val>=48&&rxF0.val<=49)`, `{`,
    `if(rxF1.val>=48&&rxF1.val<=51)`, `{`, `${H('netTcp')}=rxF0.val-48`, `${H('netCloud')}=rxF1.val-48`, `${H('seenNet')}=1`, `}`,
    `}`,
    `}`,
    `if(${H('rxFc')}==48)`, `{`,
    `if(rxF0.val>=48&&rxF0.val<=50)`, `{`,
    `if(rxF1.val>=48&&rxF1.val<=50)`, `{`, `${H('usbNat')}=rxF0.val-48`, `${H('usbCh376')}=rxF1.val-48`, `${H('seenUsb')}=1`, `}`,
    `}`,
    `}`,
    `}`,
    // rxKind == 4: W31 & W32
    `${H('rxWork')}=0`,
    `if(${H('rxKind')}==4&&${H('rxFc')}==49)`, `{`,
    `if(${H('rxNum')}<=6)`, `{`, `${H('rxWork')}=1`, `}`,
    `}`,
    ...`if(${H('rxWork')}==1)
    {
    if(${H('gState')}==2&&${H('rxNum')}!=2)
    {
    ${HT('hist4')}=${HT('hist3')}
    ${HT('hist3')}=${HT('hist2')}
    ${HT('hist2')}=${HT('hist1')}
    ${HT('hist1')}=${HT('hist0')}
    ${HT('hist0')}=""
    if(rtc2<10)
    {
    ${HT('hist0')}+="0"
    }
    cov rtc2,tmpTime.txt,0
    ${HT('hist0')}+=tmpTime.txt
    ${HT('hist0')}+="/"
    if(rtc1<10)
    {
    ${HT('hist0')}+="0"
    }
    cov rtc1,tmpTime.txt,0
    ${HT('hist0')}+=tmpTime.txt
    ${HT('hist0')}+=" "
    if(rtc3<10)
    {
    ${HT('hist0')}+="0"
    }
    cov rtc3,tmpTime.txt,0
    ${HT('hist0')}+=tmpTime.txt
    ${HT('hist0')}+=":"
    if(rtc4<10)
    {
    ${HT('hist0')}+="0"
    }
    cov rtc4,tmpTime.txt,0
    ${HT('hist0')}+=tmpTime.txt
    ${HT('hist0')}+="   Bath "
    if(${H('seenWater')}==1)
    {
    tmpPay.txt=""
    nTmp.val=${H('tempWater')}
    if(nTmp.val<0)
    {
    tmpPay.txt+="-"
    nTmp.val=0-nTmp.val
    }
    nMin.val=nTmp.val/10
    cov nMin.val,tmpTime.txt,0
    tmpPay.txt+=tmpTime.txt
    tmpPay.txt+="."
    nSec.val=nTmp.val%10
    cov nSec.val,tmpTime.txt,0
    tmpPay.txt+=tmpTime.txt
    ${HT('hist0')}+=tmpPay.txt
    ${HT('hist0')}+=" C"
    }else
    {
    ${HT('hist0')}+="--"
    }
    if(${H('rxNum')}==0||${H('rxNum')}==6)
    {
    ${HT('hist0')}+="   Completed"
    ${H('histKind')}=${H('histKind')}*2
    ${H('histKind')}=${H('histKind')}%32
    ${H('histKind')}++
    if(${H('gRunA')}==1&&${H('gZoneA')}>0)
    {
    ${H('gElapA')}=${H('gZoneA')}
    }
    if(${H('gRunA')}==1)
    {
    ${H('gRunA')}=2
    ${H('gHadTimerA')}=0
    }
    if(${H('gRunB')}==1&&${H('gZoneB')}>0)
    {
    ${H('gElapB')}=${H('gZoneB')}
    }
    if(${H('gRunB')}==1)
    {
    ${H('gRunB')}=2
    ${H('gHadTimerB')}=0
    }
    ${syncGlobalRunLines().join('\n')}
    }else
    {
    ${HT('hist0')}+="   Stopped"
    ${H('histKind')}=${H('histKind')}*2
    ${H('histKind')}=${H('histKind')}%32
    }
    if(${H('histCnt')}<5)
    {
    ${H('histCnt')}++
    }
    }
    if(${H('gState')}!=2&&${H('rxNum')}==2)
    {
    if(${H('gRun')}==0)
    {
    ${H('gRunA')}=1
    ${H('gElapA')}=0
    ${H('gRun')}=1
    }
    }
    if(${H('rxNum')}==3||${H('rxNum')}==4)
    {
    ${H('gRunA')}=0
    ${H('gRunB')}=0
    ${H('gHadTimerA')}=0
    ${H('gHadTimerB')}=0
    ${H('gRun')}=0
    }
    if(${H('gState')}==4&&${H('rxNum')}!=4)
    {
    ${resetIdleLines().join('\n')}
    }
    if(${H('rxNum')}==3)
    {
    ${resetIdleLines().join('\n')}
    }
    if(${H('gState')}==5&&${H('rxNum')}==0)
    {
    ${AUDIO_READY}
    }
    if(${H('gState')}!=3&&${H('rxNum')}==3)
    {
    ${AUDIO_ALARM}
    }
    ${H('gState')}=${H('rxNum')}
    }`.split('\n').map(l => l.trim()).filter(Boolean),
    `if(${H('rxKind')}==4&&${H('rxFc')}==50)`, `{`,
    `${HT('errHex')}=""`,
    ...appendHexByteTo(HT('errHex'), `${H('rxNum')}/256`),
    ...appendHexByteTo(HT('errHex'), `${H('rxNum')}%256`),
    `if(${H('rxNum')}!=${H('errCode')}&&${H('rxNum')}>0)`, `{`,
    ...[4, 3, 2, 1].flatMap(k => [
      `${H('elM' + k)}=${H('elM' + (k - 1))}`,
      `${HT('elT' + k)}=${HT('elT' + (k - 1))}`,
      `${HT('elC' + k)}=${HT('elC' + (k - 1))}`
    ]),
    `${H('elM0')}=${H('rxNum')}`,
    `${HT('elC0')}=${HT('errHex')}`,
    `${HT('elT0')}=""`,
    `if(rtc2<10)`, `{`, `${HT('elT0')}+="0"`, `}`,
    `cov rtc2,tmpTime.txt,0`, `${HT('elT0')}+=tmpTime.txt`, `${HT('elT0')}+="/"`,
    `if(rtc1<10)`, `{`, `${HT('elT0')}+="0"`, `}`,
    `cov rtc1,tmpTime.txt,0`, `${HT('elT0')}+=tmpTime.txt`, `${HT('elT0')}+=" "`,
    `if(rtc3<10)`, `{`, `${HT('elT0')}+="0"`, `}`,
    `cov rtc3,tmpTime.txt,0`, `${HT('elT0')}+=tmpTime.txt`, `${HT('elT0')}+=":"`,
    `if(rtc4<10)`, `{`, `${HT('elT0')}+="0"`, `}`,
    `cov rtc4,tmpTime.txt,0`, `${HT('elT0')}+=tmpTime.txt`, `${HT('elT0')}+=":"`,
    `if(rtc5<10)`, `{`, `${HT('elT0')}+="0"`, `}`,
    `cov rtc5,tmpTime.txt,0`, `${HT('elT0')}+=tmpTime.txt`,
    `if(${H('elCnt')}<5)`, `{`, `${H('elCnt')}++`, `}`,
    `}`,
    `${H('errCode')}=${H('rxNum')}`,
    `}`,
    // rxKind == 5: FC01..FC08 (Zone A), FC09..FC10 (Zone B), W16 (Operator) exact slot routing
    `if(${H('rxKind')}==5)`, `{`,
    ...Array.from({ length: 16 }, (_, i) => [
      `if(${H('rxFc')}==${i + 1})`, `{`,
      `${HT('bc' + i)}=tmpPay.txt`,
      `${H(i < 8 ? 'bcIdxA' : 'bcIdxB')}=${(i % 8 + 1) % 8}`,
      `}`
    ]).flat(),
    `if(${H('rxFc')}==22)`, `{`,
    `${HT('bcOp')}=tmpPay.txt`,
    `${H('bcTarget')}=0`,
    `}`,
    `}`,
    // rxKind == 6: W50 outputs & mode
    `if(${H('rxKind')}==6)`, `{`,
    ...['svcP1', 'svcP2', 'svcP3', 'svcP4', 'svcP5', 'svcFan', 'svcDrn', 'svcLedG', 'svcLedR'].flatMap((g, idx) => {
      const bit = 256 >> idx;
      return [
        `${H(g)}=rxF0.val/${bit}`,
        ...(bit > 1 ? [`rxF0.val=rxF0.val%${bit}`] : [])
      ];
    }),
    `${H('svcHMode')}=rxF1.val`,
    `if(rxF2.val<=100)`, `{`, `${H('svcHDuty')}=rxF2.val`, `}`,
    `${H('svcP130M')}=rxF3.val`,
    `${H('svcP25A')}=rxF4.val`,
    `}`,
    // rxKind == 7: W51..W5C CSV numeric -> formatted display text
    `if(${H('rxKind')}==7&&${H('rxIpDig')}>0)`, `{`,
    `if(${H('rxNeg')}==1)`, `{`, `${H('rxIpNum')}=0-${H('rxIpNum')}`, `}`,
    `if(${H('rxIpPart')}==0)`, `{`, `rxF0.val=${H('rxIpNum')}`, `}`,
    `if(${H('rxIpPart')}==1)`, `{`, `rxF1.val=${H('rxIpNum')}`, `}`,
    `if(${H('rxIpPart')}==2)`, `{`, `rxF2.val=${H('rxIpNum')}`, `}`,
    `if(${H('rxIpPart')}==3)`, `{`, `rxF3.val=${H('rxIpNum')}`, `}`,
    `if(${H('rxIpPart')}==4)`, `{`, `rxF4.val=${H('rxIpNum')}`, `}`,
    `if(${H('rxIpPart')}==5)`, `{`, `rxF5.val=${H('rxIpNum')}`, `}`,
    // W51..W54 (81..84): PT1000 CH0..3 -> valid,temp_x10,r_x10,fault_dec
    `${H('rxWork')}=0`,
    `if(${H('rxFc')}>=81&&${H('rxFc')}<=84)`, `{`,
    `if(${H('rxIpPart')}==3)`, `{`, `${H('rxWork')}=1`, `}`,
    `}`,
    `if(${H('rxWork')}==1)`, `{`,
    `tmpPay.txt=""`,
    `if(rxF0.val==1)`, `{`,
    ...appendTenthsToTmpPay('rxF1.val'),
    `tmpPay.txt+=" C | "`,
    ...appendTenthsToTmpPay('rxF2.val'),
    `tmpPay.txt+=" R | OK"`,
    `}else`, `{`,
    `tmpPay.txt="--.- C | "`,
    ...appendTenthsToTmpPay('rxF2.val'),
    `tmpPay.txt+=" R | F"`,
    ...appendHexByteTo('tmpPay.txt', 'rxF3.val'),
    `}`,
    `if(${H('rxFc')}==81)`, `{`, `${HT('svcPt0')}=tmpPay.txt`, `}`,
    `if(${H('rxFc')}==82)`, `{`, `${HT('svcPt1')}=tmpPay.txt`, `}`,
    `if(${H('rxFc')}==83)`, `{`, `${HT('svcPt2')}=tmpPay.txt`, `}`,
    `if(${H('rxFc')}==84)`, `{`, `${HT('svcPt3')}=tmpPay.txt`, `}`,
    `}`,
    // W55 (85): SPI/DRDY -> spi_ok,lb55,lbaa,drdy_to,conv_ms
    `if(${H('rxFc')}==85&&${H('rxIpPart')}==4)`, `{`,
    `tmpPay.txt="SPI:ER("`,
    `if(rxF0.val==1)`, `{`, `tmpPay.txt="SPI:OK("`, `}`,
    ...appendHexByteTo('tmpPay.txt', 'rxF1.val'),
    `tmpPay.txt+="/"`,
    ...appendHexByteTo('tmpPay.txt', 'rxF2.val'),
    `if(rxF3.val==1)`, `{`, `tmpPay.txt+=") DRDY:TO "`, `}else`, `{`, `tmpPay.txt+=") DRDY:OK "`, `}`,
    `cov rxF4.val,tmpTime.txt,0`, `tmpPay.txt+=tmpTime.txt`, `tmpPay.txt+="ms"`,
    `${HT('svcSpi')}=tmpPay.txt`,
    `}`,
    // W56 (86): DS18B20 -> state,temp_x10,res_bits,idle
    `if(${H('rxFc')}==86&&${H('rxIpPart')}==3)`, `{`,
    `tmpPay.txt="No sensor (Idle:"`,
    `cov rxF3.val,tmpTime.txt,0`, `tmpPay.txt+=tmpTime.txt`, `tmpPay.txt+=")"`,
    `if(rxF0.val==1)`, `{`,
    `tmpPay.txt="Pres:1 | SP:ERR | Idle:"`,
    `cov rxF3.val,tmpTime.txt,0`, `tmpPay.txt+=tmpTime.txt`,
    `}`,
    `if(rxF0.val==2)`, `{`,
    `tmpPay.txt=""`,
    ...appendTenthsToTmpPay('rxF1.val'),
    `tmpPay.txt+=" C | "`,
    `cov rxF2.val,tmpTime.txt,0`, `tmpPay.txt+=tmpTime.txt`, `tmpPay.txt+="bit | CRC:OK"`,
    `}`,
    `${HT('svcDs18')}=tmpPay.txt`,
    `}`,
    // W57 (87): Water floats -> lvl,w1,w2,w3
    `if(${H('rxFc')}==87&&${H('rxIpPart')}==3)`, `{`,
    `tmpPay.txt="Lv "`,
    `cov rxF0.val,tmpTime.txt,0`, `tmpPay.txt+=tmpTime.txt`,
    `tmpPay.txt+=" [P2.7:"`, `cov rxF1.val,tmpTime.txt,0`, `tmpPay.txt+=tmpTime.txt`,
    `tmpPay.txt+=" P2.8:"`, `cov rxF2.val,tmpTime.txt,0`, `tmpPay.txt+=tmpTime.txt`,
    `tmpPay.txt+=" P2.9:"`, `cov rxF3.val,tmpTime.txt,0`, `tmpPay.txt+=tmpTime.txt`, `tmpPay.txt+="]"`,
    `${HT('svcWl')}=tmpPay.txt`,
    `}`,
    // W58 (88): P1.30 ADC -> raw,mv
    `if(${H('rxFc')}==88&&${H('rxIpPart')}==1)`, `{`,
    `tmpPay.txt="ADC:"`,
    `cov rxF0.val,tmpTime.txt,0`, `tmpPay.txt+=tmpTime.txt`,
    `tmpPay.txt+=" ("`, `cov rxF1.val,tmpTime.txt,0`, `tmpPay.txt+=tmpTime.txt`, `tmpPay.txt+="mV / "`,
    `nTmp.val=rxF1.val/1000`, `cov nTmp.val,tmpTime.txt,0`, `tmpPay.txt+=tmpTime.txt`, `tmpPay.txt+="."`,
    `nTmp.val=rxF1.val%1000`, `nTmp.val=nTmp.val/10`,
    `if(nTmp.val<10)`, `{`, `tmpPay.txt+="0"`, `}`,
    `cov nTmp.val,tmpTime.txt,0`, `tmpPay.txt+=tmpTime.txt`, `tmpPay.txt+="V)"`,
    `${HT('svcP130')}=tmpPay.txt`,
    `}`,
    // W59 (89): EEPROM -> det,addr,sda,scl,rw,i2stat
    `if(${H('rxFc')}==89&&${H('rxIpPart')}==5)`, `{`,
    `tmpPay.txt=""`,
    `if(rxF0.val==1)`, `{`,
    `tmpPay.txt="0x"`, ...appendHexByteTo('tmpPay.txt', 'rxF1.val'), `tmpPay.txt+=" ACK | Bus:"`,
    `cov rxF2.val,tmpTime.txt,0`, `tmpPay.txt+=tmpTime.txt`, `tmpPay.txt+="/"`,
    `cov rxF3.val,tmpTime.txt,0`, `tmpPay.txt+=tmpTime.txt`,
    `if(rxF4.val==0)`, `{`, `tmpPay.txt+=" | RW:WAIT"`, `}`,
    `if(rxF4.val==1)`, `{`, `tmpPay.txt+=" | RW:PASS"`, `}`,
    `if(rxF4.val==2)`, `{`, `tmpPay.txt+=" | RW:FAIL"`, `}`,
    `}else`, `{`,
    `tmpPay.txt="NO ACK | Bus:"`,
    `cov rxF2.val,tmpTime.txt,0`, `tmpPay.txt+=tmpTime.txt`, `tmpPay.txt+="/"`,
    `cov rxF3.val,tmpTime.txt,0`, `tmpPay.txt+=tmpTime.txt`, `tmpPay.txt+=" | St:"`,
    ...appendHexByteTo('tmpPay.txt', 'rxF5.val'),
    `}`,
    `${HT('svcEep')}=tmpPay.txt`,
    `}`,
    // W5A (90): P2.5 IRQ -> armed,pull,pin,exp,fault,irq_cnt
    `if(${H('rxFc')}==90&&${H('rxIpPart')}==5)`, `{`,
    `tmpPay.txt="DIS "`,
    `if(rxF0.val==1)`, `{`, `tmpPay.txt="ARM "`, `}`,
    `if(rxF1.val==0)`, `{`, `tmpPay.txt+="Up L:"`, `}`,
    `if(rxF1.val==1)`, `{`, `tmpPay.txt+="No L:"`, `}`,
    `if(rxF1.val==2)`, `{`, `tmpPay.txt+="Dn L:"`, `}`,
    `cov rxF2.val,tmpTime.txt,0`, `tmpPay.txt+=tmpTime.txt`, `tmpPay.txt+="/"`,
    `cov rxF3.val,tmpTime.txt,0`, `tmpPay.txt+=tmpTime.txt`, `tmpPay.txt+=" IRQ:"`,
    `cov rxF5.val,tmpTime.txt,0`, `tmpPay.txt+=tmpTime.txt`,
    `if(rxF4.val==1)`, `{`, `tmpPay.txt+=" FLT"`, `}else`, `{`, `tmpPay.txt+=" OK"`, `}`,
    `${HT('svcP25')}=tmpPay.txt`,
    `}`,
    // W5B (91) & W5C (92): UART1 / UART2 -> tx,rx,err,init_ok
    `if(${H('rxFc')}==91||${H('rxFc')}==92)`, `{`,
    `if(${H('rxIpPart')}==3)`, `{`,
    `tmpPay.txt="TX:"`,
    `cov rxF0.val,tmpTime.txt,0`, `tmpPay.txt+=tmpTime.txt`, `tmpPay.txt+=" RX:"`,
    `cov rxF1.val,tmpTime.txt,0`, `tmpPay.txt+=tmpTime.txt`, `tmpPay.txt+=" ERR:"`,
    `cov rxF2.val,tmpTime.txt,0`, `tmpPay.txt+=tmpTime.txt`,
    `if(rxF3.val==1)`, `{`, `tmpPay.txt+=" OK"`, `}else`, `{`, `tmpPay.txt+=" DN"`, `}`,
    `if(${H('rxFc')}==91)`, `{`, `${HT('svcU1')}=tmpPay.txt`, `}else`, `{`, `${HT('svcU2')}=tmpPay.txt`, `}`,
    `}`,
    `}`,
    // W5E (94): Startup Hardware Checklist (14 steps) -> step(0..14),pct(0..100),pass_mask(0..16383),fail_mask(0..16383)
    `if(${H('rxFc')}==94&&${H('rxIpPart')}==3)`, `{`,
    `if(rxF0.val>=0&&rxF0.val<=14)`, `{`,
    `${H('bootLive')}=1`,
    `${H('bootTarget')}=rxF0.val`,
    `${H('bootPass')}=rxF2.val`,
    `${H('bootFail')}=rxF3.val`,
    `}`,
    `}`,
    `}`,
    // rxKind == 8: W5D Heater Dual timing (T in 20..60000 ms, Ton <= T)
    `if(${H('rxKind')}==8)`, `{`,
    `if(rxF0.val<20)`, `{`, `rxF0.val=20`, `}`,
    `if(rxF0.val>60000)`, `{`, `rxF0.val=60000`, `}`,
    `if(rxF1.val>rxF0.val)`, `{`, `rxF1.val=rxF0.val`, `}`,
    `${H('svcHPer')}=rxF0.val`,
    `${H('svcHTon')}=rxF1.val`,
    `}`
  ];

  return [
    `${H('rxCount')}=0`, `${H('rxLoops')}=0`, `${H('rxPending')}=0`, `${H('rxMore')}=1`,
    `while(usize>0&&${H('rxMore')}==1)`, `{`,
    `${H('rxLoops')}++`,
    `${H('rxOk')}=1`,
    `if(u[0]!=58)`, `{`, `${H('rxOk')}=0`, `}`,
    `if(${H('rxOk')}==1&&usize<6)`, `{`, `${H('rxOk')}=2`, `}`,
    `if(${H('rxOk')}==1&&u[1]!=87)`, `{`, `${H('rxOk')}=0`, `}`,
    `if(${H('rxOk')}==1)`, `{`,
    ...byteAt('2', '3', 'rxFc'),
    ...byteAt('4', '5', 'rxLen'),
    `if(${H('rxLen')}>32)`, `{`, `${H('rxOk')}=0`, `}`,
    `}`,
    `if(${H('rxOk')}==1)`, `{`,
    `${H('rxSize')}=${H('rxLen')}+10`,
    `if(usize<${H('rxSize')})`, `{`, `${H('rxOk')}=2`, `}`,
    `}`,
    `if(${H('rxOk')}==0)`, `{`, `udelete 1`, `${H('rxWait')}=0`, `}`,
    `if(${H('rxOk')}==2)`, `{`, `${H('rxPending')}=1`, `${H('rxMore')}=0`, `}`,
    `if(${H('rxOk')}==1)`, `{`,
    ...initStreamState,
    `udelete 6`,
    `${H('rxI')}=0`,
    `while(${H('rxI')}<${H('rxLen')})`, `{`,
    `${H('rxCh')}=u[0]`,
    `if(${H('rxCh')}<32||${H('rxCh')}>126)`, `{`, `${H('rxStart')}=0`, `}`,
    `${H('rxSum')}+=${H('rxCh')}`,
    `if(${H('rxStart')}==1)`, `{`, ...feedStreamByte, `}`,
    `udelete 1`,
    `${H('rxI')}++`,
    `}`,
    `if(u[2]==13&&u[3]==10)`, `{`,
    ...byteAt('0', '1', 'rxHi'),
    `udelete 4`,
    `${H('rxSum')}+=${H('rxHi')}`,
    `${H('rxSum')}=${H('rxSum')}%256`,
    `if(${H('rxSum')}!=0)`, `{`, `${H('rxOk')}=0`, `}`,
    `${H('rxWait')}=0`,
    `}else`, `{`,
    `${H('rxOk')}=0`,
    `}`,
    `if(${H('rxOk')}==1)`, `{`,
    `if(${H('rxStart')}==1)`, `{`, ...commitParsed, `}`,
    `${H('rxCount')}++`,
    `${H('rxWait')}=0`,
    `}`,
    `}`,
    `if(${H('rxCount')}>=8)`, `{`, `${H('rxMore')}=0`, `}`,
    `if(${H('rxLoops')}>=64)`, `{`, `${H('rxMore')}=0`, `}`,
    `}`,
    `if(${H('rxPending')}==1)`, `{`,
    `if(usize==${H('rxLast')})`, `{`, `${H('rxWait')}++`, `}else`, `{`, `${H('rxWait')}=0`, `}`,
    `${H('rxLast')}=usize`,
    `if(${H('rxWait')}>=20)`, `{`, `udelete 1`, `${H('rxWait')}=0`, `}`,
    `}else`, `{`, `${H('rxLast')}=usize`, `${H('rxWait')}=0`, `}`,
    `if(${H('rxCount')}>0)`, `{`, ...pageRenderLines, `}`
  ];
}

function uartScratchComponents() {
  return [
    number('nTmp', 0), number('nMin', 0), number('nSec', 0),
    number('rxF0', 0), number('rxF1', 0), number('rxF2', 0), number('rxF3', 0), number('rxF4', 0), number('rxF5', 0),
    strVar('tmpTime', '', 32), strVar('tmpPay', '', 64), strVar('tmpCh', ' ', 4)
  ];
}

function sharedChromeComponents(picId, isLogsPage = false) {
  const logsBtn = apply(picture(isLogsPage ? LOGS_BASE + 2 : LOGS_BASE), {
    objname: 'btnLogs', x: 464, y: 6, w: 118, h: 32, endx: 581, endy: 37, vscope: 0
  });
  event(logsBtn, 'codesdown', [AUDIO_TOUCH]);
  event(logsBtn, 'codesup', isLogsPage ? [] : ['page 12']);
  return [
    apply(picture(LED_BASE + 3), { objname: 'stLed', x: 10, y: 10, w: 24, h: 24, endx: 33, endy: 33, vscope: 0 }),
    apply(text('stDev', 38, 8, 220, 30, 'ERROR', picId, FONT_24), { xcen: 0, pco: COL_WHITE, vscope: 0 }),
    logsBtn,
    apply(picture(WL_BASE),   { objname: 'wl',   x: 598, y: 7, w: 36, h: 30, endx: 633, endy: 36, vscope: 0 }),
    apply(picture(USB_BASE),  { objname: 'usba', x: 652, y: 4, w: 34, h: 26, endx: 685, endy: 29, vscope: 0 }),
    apply(picture(USB_BASE),  { objname: 'usbb', x: 698, y: 4, w: 34, h: 26, endx: 731, endy: 29, vscope: 0 }),
    apply(picture(WIFI_BASE), { objname: 'wifi', x: 752, y: 9, w: 32, h: 26, endx: 783, endy: 34, vscope: 0 }),
    apply(text('fNet', 430, 444, 162, 22, 'Cloud: Waiting', picId, FONT_18), { xcen: 2, pco: COL_WHITE, vscope: 0 }),
    apply(text('clk', 600, 442, 188, 26, '23/11/2026 16:55', picId, FONT_18), { xcen: 2, pco: COL_WHITE, vscope: 0 }),
    number('vLed', 0),
    ...uartScratchComponents()
  ];
}

function buildLedTimer(extraLines = []) {
  return timer('tmLed', 600, [
    `if(vLed.val==0)`, `{`,
    ...ledColorPicLines(),
    `vLed.val=1`,
    `}else`, `{`,
    `stLed.pic=${LED_BASE}`,
    `vLed.val=0`,
    `}`,
    ...extraLines
  ]);
}

function ageTickLines(pageRenderLines) {
  return [
    `if(${H('rxSecond')}!=rtc5)`, `{`,
    `${H('rxSecond')}=rtc5`,
    `if(${H('saveFlashSec')}>0)`, `{`,
    `${H('saveFlashSec')}--`,
    `if(${H('saveFlashSec')}==0)`, `{`, `${H('saveFlashKind')}=0`, `${H('saveFlashBlk')}=0`, `}`,
    `}`,
    `if(${H('cfgPending')}==1)`, `{`,
    `${H('cfgAge')}++`,
    `if(${H('cfgAge')}>=3)`, `{`,
    `${H('cfgPending')}=0`, `${H('cfgResult')}=2`,
    `if(${H('cfgSel')}==0)`, `{`, `${H('saveFlashKind')}=2`, `${H('saveFlashSec')}=2`, `${H('saveFlashBlk')}=0`, `}`,
    `}`,
    `}`,
    `if(${H('gRunA')}==1)`, `{`,
    `if(${H('gElapA')}<5999)`, `{`, `${H('gElapA')}++`, `}`,
    `if(${H('gZoneA')}>0&&${H('gElapA')}>=${H('gZoneA')})`, `{`,
    `${H('gElapA')}=${H('gZoneA')}`,
    `${H('gRunA')}=2`, `${H('gHadTimerA')}=0`,
    ...txFixed(0x67, 'A0'),
    AUDIO_READY,
    `}`,
    `}`,
    `if(${H('gRunB')}==1)`, `{`,
    `if(${H('gElapB')}<5999)`, `{`, `${H('gElapB')}++`, `}`,
    `if(${H('gZoneB')}>0&&${H('gElapB')}>=${H('gZoneB')})`, `{`,
    `${H('gElapB')}=${H('gZoneB')}`,
    `${H('gRunB')}=2`, `${H('gHadTimerB')}=0`,
    ...txFixed(0x67, 'B0'),
    AUDIO_READY,
    `}`,
    `}`,
    ...syncGlobalRunLines(),
    // Auto-Sleep STANDBY (T1): gSleep = savedDim10 * 10000000 + sleepMin * 10000 + idleSec
    `if(${H('gSleep')}>=10000&&${H('gSleep')}<10000000)`, `{`,
    `nMin.val=0`,
    `if(${H('gState')}==0||${H('gState')}==6)`, `{`, `nMin.val=1`, `}`,
    `if(${H('gRun')}>0)`, `{`, `nMin.val=0`, `}`,
    `if(nMin.val==1)`, `{`,
    `${H('gSleep')}++`,
    `nTmp.val=${H('gSleep')}/10000`,
    `nTmp.val*=60`,
    `nSec.val=${H('gSleep')}%10000`,
    `if(nSec.val>=nTmp.val)`, `{`,
    `nTmp.val=dim+5`,
    `nTmp.val=nTmp.val/10`,
    `if(nTmp.val<1)`, `{`, `nTmp.val=1`, `}`,
    `if(nTmp.val>10)`, `{`, `nTmp.val=10`, `}`,
    `nTmp.val*=10000000`,
    `nSec.val=${H('gSleep')}/10000`,
    `nSec.val*=10000`,
    `${H('gSleep')}=nTmp.val+nSec.val`,
    `dim=15`,
    ...txFixed(0x60, '0000'),
    `page 21`,
    `}`,
    `}else`, `{`,
    ...clearIdleOnlyLines(),
    `}`,
    `}`,
    ...pageRenderLines,
    `}`
  ];
}

const clockLines = buildClock('clk', [
  { attr: 'rtc2', pad: true }, '/', { attr: 'rtc1', pad: true }, '/', { attr: 'rtc0' }, ' ',
  { attr: 'rtc3', pad: true }, ':', { attr: 'rtc4', pad: true }
]);

// ==================== DISPLAY RENDERERS FOR ALL SUB-PAGES ====================
function renderNetworkLines() {
  return [
    ...renderHeaderLines(),
    `netIp.txt=${HT('netLocal')}`,
    `netMask.txt=${HT('netMask')}`,
    `netSrv.txt=${HT('netServer')}`,
    `netPort.txt=${HT('netPort')}`,
    `stWifi.txt="Waiting"`, `stWifi.pco=${COL_SUB}`,
    `stTcp.txt="Waiting"`, `stTcp.pco=${COL_SUB}`,
    `stCld.txt="Waiting"`, `stCld.pco=${COL_SUB}`,
    `cldDesc.txt="Waiting for network data."`,
    `if(${H('seenNet')}==1)`, `{`,
    `stWifi.txt="Offline"`, `stWifi.pco=${COL_RED}`,
    `if(${H('netCloud')}>0)`, `{`, `stWifi.txt="Connected"`, `stWifi.pco=${COL_GREEN}`, `}`,
    `stTcp.txt="Offline"`, `stTcp.pco=${COL_RED}`,
    `if(${H('netTcp')}==1)`, `{`, `stTcp.txt="Connected"`, `stTcp.pco=${COL_GREEN}`, `}`,
    `if(${H('netCloud')}==0)`, `{`,
    `stCld.txt="Offline"`, `stCld.pco=${COL_RED}`,
    `cldDesc.txt="Wi-Fi is not connected."`,
    `}`,
    `if(${H('netCloud')}==1)`, `{`,
    `stCld.txt="Wi-Fi"`, `stCld.pco=${COL_YELLOW}`,
    `cldDesc.txt="Wi-Fi linked; waiting for cloud confirmation."`,
    `}`,
    `if(${H('netCloud')}==2)`, `{`,
    `stCld.txt="Error"`, `stCld.pco=${COL_RED}`,
    `cldDesc.txt="Cloud connection error."`,
    `}`,
    `if(${H('netCloud')}==3)`, `{`,
    `stCld.txt="Online"`, `stCld.pco=${COL_GREEN}`,
    `cldDesc.txt="Two-way cloud connection confirmed."`,
    `}`,
    `}`
  ];
}

const pad2To = (expr, dest, first) => [
  ...(first ? [`${dest}.txt=""`] : []),
  `if(${expr}<10)`, `{`, `${dest}.txt+="0"`, `}`,
  `cov ${expr},tmpTime.txt,0`,
  `${dest}.txt+=tmpTime.txt`
];

function renderDatetimeLines() {
  return [
    ...renderHeaderLines(),
    ...pad2To('rtc3', 'dtTime', true),
    `dtTime.txt+=" : "`,
    ...pad2To('rtc4', 'dtTime', false),
    `dtTime.txt+=" : "`,
    ...pad2To('rtc5', 'dtTime', false),
    `cov rtc0,tmpTime.txt,0`,
    `dtDate.txt=tmpTime.txt`,
    `dtDate.txt+=" - "`,
    ...pad2To('rtc1', 'dtDate', false),
    `dtDate.txt+=" - "`,
    ...pad2To('rtc2', 'dtDate', false)
  ];
}

function renderCalibStatus(target) {
  return [
    `${target}.txt="Tap tile to edit"`,
    `if(${H('cfgPending')}==1)`, `{`, `${target}.txt="Waiting LPC..."`, `}`,
    `if(${H('cfgResult')}==1)`, `{`, `${target}.txt="Confirmed by LPC"`, `}`,
    `if(${H('cfgResult')}==2)`, `{`, `${target}.txt="No confirm. Retry"`, `}`,
    `if(${H('cfgResult')}==3)`, `{`, `${target}.txt="Range -99.9..999.9"`, `}`,
    `if(${H('cfgResult')}==4)`, `{`, `${target}.txt="Enter value first"`, `}`
  ];
}

// Note: W40=0, W41=1, W42=2, W44=4 (Minimum), W43=3 (Maximum)
const operIndices = [0, 1, 2, 4, 3];
function renderCalOperLines() {
  return [
    ...renderHeaderLines(),
    ...operIndices.map((cfgIdx, tileIdx) => `v${tileIdx}.txt=${HT('cfg' + cfgIdx)}`),
    ...renderCalibStatus('calStat')
  ];
}

function renderCalSensLines() {
  return [
    ...renderHeaderLines(),
    `s1Off.txt=${HT('cfg5')}`, `s1R.txt=${HT('cfg6')}`,
    `s2Off.txt=${HT('cfg7')}`, `s2R.txt=${HT('cfg8')}`,
    `s3Off.txt=${HT('cfg9')}`, `s3R.txt=${HT('cfg10')}`,
    `s4Off.txt=${HT('cfg11')}`, `s4R.txt=${HT('cfg12')}`
  ];
}

function renderCalPidLines() {
  return [
    ...renderHeaderLines(),
    `pidKp.txt=${HT('cfg13')}`,
    `pidTi.txt=${HT('cfg14')}`,
    `pidTd.txt=${HT('cfg15')}`
  ];
}

const calLabels = [
  'Operating temp',
  'Disinfection temp',
  'Fan setpoint',
  'Maximum temp',
  'Minimum temp'
];

function renderCalEditEntryLines() {
  return [
    `entry.txt=""`,
    `if(${H('cfgNeg')}==1)`, `{`, `entry.txt="-"`, `}`,
    `cov ${H('cfgWhole')},tmpTime.txt,0`,
    `entry.txt+=tmpTime.txt`,
    `if(${H('cfgDot')}==1)`, `{`,
    `entry.txt+="."`,
    `if(${H('cfgFracSet')}==1)`, `{`,
    `cov ${H('cfgFrac')},tmpTime.txt,0`,
    `entry.txt+=tmpTime.txt`,
    `}`,
    `}`
  ];
}

function renderCalEditMetaLines() {
  return [
    ...renderHeaderLines(),
    ...calLabels.flatMap((lbl, i) => [
      `if(${H('cfgSel')}==${i})`, `{`,
      `fieldName.txt="${lbl}"`,
      `confirmed.txt=${HT('cfg' + i)}`,
      `}`
    ]),
    ...renderCalibStatus('notice')
  ];
}

function openCalEditLines(cfgIdx) {
  return [
    `if(${H('cfgPending')}==0)`, `{`,
    `${H('cfgSel')}=${cfgIdx}`,
    `${H('cfgWhole')}=0`, `${H('cfgFrac')}=0`, `${H('cfgNeg')}=0`,
    `if(${H('cfgKnown' + cfgIdx)}==1)`, `{`,
    `${H('cfgWhole')}=${H('cfgRaw' + cfgIdx)}`,
    `if(${H('cfgWhole')}<0)`, `{`, `${H('cfgNeg')}=1`, `${H('cfgWhole')}=0-${H('cfgWhole')}`, `}`,
    `${H('cfgFrac')}=${H('cfgWhole')}%10`,
    `${H('cfgWhole')}=${H('cfgWhole')}/10`,
    `}`,
    `${H('cfgDot')}=1`, `${H('cfgFracSet')}=1`, `${H('cfgFresh')}=1`,
    `${H('cfgDirty')}=0`, `${H('cfgResult')}=0`,
    `page 7`,
    `}`
  ];
}

const rtcFields = [
  { key: 'edYear',   rtc: 'rtc0', min: 2000, max: 2099 },
  { key: 'edMonth',  rtc: 'rtc1', min: 1,    max: 12 },
  { key: 'edDay',    rtc: 'rtc2', min: 1,    max: 31 },
  { key: 'edHour',   rtc: 'rtc3', min: 0,    max: 23 },
  { key: 'edMinute', rtc: 'rtc4', min: 0,    max: 59 },
  { key: 'edSecond', rtc: 'rtc5', min: 0,    max: 59 }
];

function openRtcEditorLines(kind) {
  const targetPage = kind === 1 ? 8 : 9;
  return [
    ...rtcFields.flatMap(f => [
      `${H(f.key)}=${f.rtc}`,
      `if(${H(f.key)}<${f.min})`, `{`, `${H(f.key)}=${f.min}`, `}`,
      `if(${H(f.key)}>${f.max})`, `{`, `${H(f.key)}=${f.max}`, `}`
    ]),
    `${H('edKind')}=${kind}`,
    `page ${targetPage}`
  ];
}

function renderRtcValuesLines(kind) {
  return rtcFields.slice(kind ? 3 : 0, kind ? 6 : 3).map((f, i) => `cov ${H(f.key)},val${i}.txt,0`);
}

function rtcCalcMaxDayLines() {
  return [
    `maxDay.val=31`,
    `if(${H('edMonth')}==4||${H('edMonth')}==6)`, `{`, `maxDay.val=30`, `}`,
    `if(${H('edMonth')}==9||${H('edMonth')}==11)`, `{`, `maxDay.val=30`, `}`,
    `if(${H('edMonth')}==2)`, `{`,
    `maxDay.val=28`,
    `rem.val=${H('edYear')}%4`,
    `if(rem.val==0)`, `{`, `maxDay.val=29`, `}`,
    `}`
  ];
}

function rtcSaveLines(kind) {
  if (kind === 1) {
    return [
      `ok.val=1`,
      ...rtcFields.slice(3).flatMap(f => [
        `if(${H(f.key)}<${f.min}||${H(f.key)}>${f.max})`, `{`, `ok.val=0`, `}`
      ]),
      `if(ok.val==1)`, `{`,
      `rtc3=${H('edHour')}`, `rtc4=${H('edMinute')}`, `rtc5=${H('edSecond')}`,
      `page 3`,
      `}else`, `{`,
      `errTxt.txt="Invalid time: 00:00:00 to 23:59:59"`,
      `}`
    ];
  }
  return [
    `ok.val=1`,
    ...rtcFields.slice(0, 3).flatMap(f => [
      `if(${H(f.key)}<${f.min}||${H(f.key)}>${f.max})`, `{`, `ok.val=0`, `}`
    ]),
    ...rtcCalcMaxDayLines(),
    `if(${H('edDay')}>maxDay.val)`, `{`, `ok.val=0`, `}`,
    `if(ok.val==1)`, `{`,
    `rtc2=1`, `rtc0=${H('edYear')}`, `rtc1=${H('edMonth')}`, `rtc2=${H('edDay')}`,
    `page 3`,
    `}else`, `{`,
    `errTxt.txt="Invalid date. Check month length / leap year."`,
    `}`
  ];
}

// ==================== PAGE 0: HOME (pic = 0) ====================
function buildZonePlayWidget(btnName, x, y, zoneId, runVar, otherRunVar, timerVar, elapVar, hadTimerVar) {
  const w = apply(picture(PLAY_BASE + 2), {
    objname: btnName, x, y, w: 136, h: 136, endx: x + 135, endy: y + 135, vscope: 0
  });
  event(w, 'codesdown', [AUDIO_TOUCH, `${btnName}.pic=${PLAY_BASE + 1}`]);
  event(w, 'codesup', [
    `if(${H(runVar)}==1)`, `{`,
    `${H(runVar)}=3`,
    `${H(hadTimerVar)}=0`,
    ...txFixed(0x67, `${zoneId}0`),
    `}else`, `{`,
    `if(${H(runVar)}==2)`, `{`,
    `${H(runVar)}=0`,
    `${H(timerVar)}=0`,
    `${H(elapVar)}=0`,
    `${H(hadTimerVar)}=0`,
    ...buildBatchTimestampTxLines('18', 24, zoneId, 'D'),
    `}else`, `{`,
    `nTmp.val=0`,
    `if(${H('gState')}==0||${H('gState')}==2)`, `{`, `nTmp.val=1`, `}`,
    `if(${H('gState')}==6)`, `{`, `nTmp.val=1`, `}`,
    `if(${H('seenWater')}==1&&${H('tempWater')}<=350)`, `{`, `nTmp.val=0`, `}`,
    `if(nTmp.val==1)`, `{`,
    ...txFixed(0x67, `${zoneId}1`),
    ...buildBatchTimestampTxLines('17', 23, zoneId),
    `${H(runVar)}=1`,
    `${H(elapVar)}=0`,
    `${H(hadTimerVar)}=0`,
    `if(${H(timerVar)}>0)`, `{`, `${H(hadTimerVar)}=1`, `}`,
    `}`,
    `}`,
    `}`,
    ...syncGlobalRunLines(),
    ...renderHomeDisplaysLines()
  ]);
  return w;
}

function buildZoneDoneWidget(btnName, x, y, zoneId, runVar, otherRunVar, timerVar, elapVar, hadTimerVar) {
  const w = apply(picture(PLAY_BASE + 5), {
    objname: btnName, x, y, w: 112, h: 112, endx: x + 111, endy: y + 111, vscope: 0
  });
  event(w, 'codesdown', [AUDIO_TOUCH, `${btnName}.pic=${PLAY_BASE + 6}`]);
  event(w, 'codesup', [
    `if(${H(runVar)}==3)`, `{`,
    `${H(runVar)}=0`,
    `${H(timerVar)}=0`,
    `${H(elapVar)}=0`,
    `${H(hadTimerVar)}=0`,
    ...buildBatchTimestampTxLines('18', 24, zoneId, 'S'),
    `}`,
    ...syncGlobalRunLines(),
    ...renderHomeDisplaysLines()
  ]);
  return w;
}

function buildZoneContinueWidget(btnName, x, y, zoneId, runVar, timerVar, hadTimerVar) {
  const w = apply(picture(PLAY_BASE + 7), {
    objname: btnName, x, y, w: 112, h: 112, endx: x + 111, endy: y + 111, vscope: 0
  });
  event(w, 'codesdown', [AUDIO_TOUCH, `${btnName}.pic=${PLAY_BASE + 8}`]);
  event(w, 'codesup', [
    `if(${H(runVar)}==3)`, `{`,
    `nTmp.val=0`,
    `if(${H('gState')}==0||${H('gState')}==2)`, `{`, `nTmp.val=1`, `}`,
    `if(${H('gState')}==6)`, `{`, `nTmp.val=1`, `}`,
    `if(${H('seenWater')}==1&&${H('tempWater')}<=350)`, `{`, `nTmp.val=0`, `}`,
    `if(nTmp.val==1)`, `{`,
    ...txFixed(0x67, `${zoneId}1`),
    `${H(runVar)}=1`,
    `${H(hadTimerVar)}=0`,
    `if(${H(timerVar)}>0)`, `{`, `${H(hadTimerVar)}=1`, `}`,
    `}`,
    `}`,
    ...syncGlobalRunLines(),
    ...renderHomeDisplaysLines()
  ]);
  return w;
}

function buildHomeSaveWidget() {
  const w = apply(picture(SAVE_BASE), {
    objname: 'btnSave', x: 368, y: 180, w: 64, h: 44, endx: 431, endy: 223, vscope: 0
  });
  event(w, 'codesdown', [AUDIO_TOUCH, `btnSave.pic=${SAVE_BASE + 1}`]);
  event(w, 'codesup', buildSaveCalibLines(true));
  return w;
}

// Shared globals partitioned across owning pages via globalOwner() (vscope=1)
const allGlobalVars = [
  number('gZoneA', 0, true), number('gZoneB', 0, true),
  number('gElapA', 0, true), number('gElapB', 0, true),
  number('gTarget', 370, true),
  number('gRun', 0, true),
  number('gRunA', 0, true), number('gRunB', 0, true),
  number('gHadTimerA', 0, true), number('gHadTimerB', 0, true),
  number('tempWater', 0, true), number('seenWater', 0, true),
  number('tempBoard', 0, true), number('seenBoard', 0, true),
  number('tempZoneAVal', 0, true), number('seenZoneA', 0, true),
  number('tempZoneBVal', 0, true), number('seenZoneB', 0, true),
  number('waterLevel', -1, true),
  number('rxMask', 0, true), number('seenMask', 0, true),
  number('gEditing', 0, true), number('gState', -1, true), number('errCode', 0, true),
  number('gSleep', 0, true), // savedDim10 * 10000000 + sleepMin * 10000 + idleSec (0 = OFF)
  strVar('errHex', '0000', 8, true),
  number('rxSecond', -1, true),
  // Network & USB globals -> info (avoids local netMask/netPort collision on network)
  number('netTcp', 0, true), number('netCloud', 0, true), number('seenNet', 0, true),
  number('usbNat', 0, true), number('usbCh376', 0, true), number('seenUsb', 0, true),
  strVar('netLocal', '--', 24, true), strVar('netMask', '--', 24, true),
  strVar('netServer', '--', 24, true), strVar('netPort', '--', 8, true),
  // Calibration globals (W40..W4F) -> cal_oper
  ...Array.from({ length: 16 }, (_, i) => strVar(`cfg${i}`, '--', 16, true)),
  ...Array.from({ length: 5 }, (_, i) => number(`cfgRaw${i}`, i === 0 ? 370 : 0, true)),
  ...Array.from({ length: 5 }, (_, i) => number(`cfgKnown${i}`, 0, true)),
  number('cfgSel', 0, true), number('cfgWhole', 0, true), number('cfgFrac', 0, true),
  number('cfgNeg', 0, true), number('cfgDot', 0, true), number('cfgFracSet', 0, true),
  number('cfgFresh', 0, true), number('cfgDirty', 0, true),
  number('cfgPending', 0, true), number('cfgWant', 0, true), number('cfgAge', 0, true), number('cfgResult', 0, true),
  number('saveFlashSec', 0, true), number('saveFlashKind', 0, true), number('saveFlashBlk', 0, true),
  strVar('cfgTx', '', 32, true), strVar('cfgPay', '', 16, true),
  // Barcode globals (FC01..FC10 -> 16 slots + Operator ID & dumb-target routing) -> home
  ...Array.from({ length: 16 }, (_, i) => strVar(`bc${i}`, '', 32, true)),
  strVar('bcOp', '', 32, true),
  number('bcTarget', 0, true), number('bcIdxA', 0, true), number('bcIdxB', 0, true),
  // History / Data Logs globals (5 newest runs + 5-bit kind mask: 1=Completed, 0=Stopped) -> history
  number('histCnt', 0, true),
  number('histKind', 0, true),
  ...Array.from({ length: 5 }, (_, i) => strVar(`hist${i}`, '', 64, true)),
  // Session Error Log globals (5 newest W32 faults kept until power-off or Clear) -> err_log
  number('elCnt', 0, true),
  ...Array.from({ length: 5 }, (_, i) => number(`elM${i}`, 0, true)),
  ...Array.from({ length: 5 }, (_, i) => strVar(`elT${i}`, '', 18, true)),
  ...Array.from({ length: 5 }, (_, i) => strVar(`elC${i}`, '', 8, true)),
  // Service Mode & Boot POST globals (W50..W5E) -> svc_out / startup
  ...['svcP1', 'svcP2', 'svcP3', 'svcP4', 'svcP5',
      'svcFan', 'svcDrn', 'svcLedG', 'svcLedR',
      'svcHMode', 'svcHDuty', 'svcP130M', 'svcP25A',
      'bootLive', 'bootTarget', 'bootPass', 'bootFail'].map(n => number(n, 0, true)),
  number('svcHPer', 1000, true), number('svcHTon', 500, true),
  ...['svcPt0', 'svcPt1', 'svcPt2', 'svcPt3', 'svcSpi', 'svcDs18',
      'svcWl', 'svcP130', 'svcEep', 'svcP25', 'svcU1', 'svcU2'].map(n => strVar(n, '--', 32, true)),
  // RTC editor globals -> datetime
  number('edYear', 2026, true), number('edMonth', 1, true), number('edDay', 1, true),
  number('edHour', 0, true), number('edMinute', 0, true), number('edSecond', 0, true),
  number('edKind', 0, true), number('edSel', 0, true), number('edKey', 0, true), number('edFresh', 1, true),
  // UART parser globals -> menu
  strVar('rxNumStr', '', 16, true),
  ...['rxCount', 'rxLoops', 'rxPending', 'rxLast', 'rxWait', 'rxOk', 'rxFc', 'rxLen', 'rxSize',
      'rxI', 'rxCh', 'rxHi', 'rxLo', 'rxSum', 'rxKind', 'rxNum', 'rxNeg', 'rxStart',
      'rxDig', 'rxWork', 'rxPart', 'rxMore', 'rxIpNum', 'rxIpDig', 'rxIpPart'].map(n => number(n, 0, true))
];
const globalsByPage = {};
for (const g of allGlobalVars) {
  const name = g.attrs.find(a => a.name === 'objname').bytes.toString('ascii').replace(/\0.*$/s, '');
  const owner = globalOwner(name);
  (globalsByPage[owner] = globalsByPage[owner] || []).push(g);
}

function buildZoneBarcodeHotspot(zone, x, picX, targetId) {
  const openVar = `bcOpen${zone}.val`;
  return pressHotspot(0, `bar${zone}`, x, 64, 46, 42, [
    `if(${openVar}==0)`, `{`,
    `${openVar}=1`,
    `${H('bcTarget')}=${targetId}`,
    ...txFixed(0x68, String(targetId)),
    ...setZoneBarcodeVisibleLines(zone, true),
    ...renderHomeDisplaysLines(),
    `}else`, `{`,
    `${openVar}=0`,
    `if(${H('bcTarget')}==${targetId})`, `{`,
    `${H('bcTarget')}=0`,
    ...txFixed(0x68, '0'),
    `}`,
    `picq ${picX},114,282,296,0`,
    ...setZoneBarcodeVisibleLines(zone, false),
    ...renderHomeDisplaysLines(),
    `}`
  ]);
}

function buildZoneTimeStepHotspots(zone, dnX, upX) {
  const runVar = `gRun${zone}`, zoneVar = `gZone${zone}`, elapVar = `gElap${zone}`;
  const openVar = `bcOpen${zone}.val`, tmTxt = `tm${zone}`, capTxt = `cap${zone}`;
  return [
    pressHotspot(0, `dn${zone}`, dnX, 324, 52, 52, [
      `if(${H(runVar)}!=2)`, `{`,
      `if(${H(runVar)}==0)`, `{`,
      `if(${H(zoneVar)}>=60)`, `{`, `${H(zoneVar)}-=60`, `}else`, `{`, `${H(zoneVar)}=0`, `}`,
      `}else`, `{`,
      `if(${H(zoneVar)}>0)`, `{`,
      `nTmp.val=${H(zoneVar)}-60`,
      `if(nTmp.val>${H(elapVar)})`, `{`, `${H(zoneVar)}=nTmp.val`, `}`,
      `}`,
      `}`,
      `if(${openVar}==0)`, `{`, ...renderZoneTimeWellLines(runVar, zoneVar, elapVar, tmTxt, capTxt), `}`,
      `}`
    ], 'circle'),
    pressHotspot(0, `up${zone}`, upX, 324, 52, 52, [
      `if(${H(runVar)}!=2)`, `{`,
      `if(${H(runVar)}!=0&&${H(zoneVar)}<=${H(elapVar)})`, `{`,
      `nTmp.val=${H(elapVar)}/60`,
      `nTmp.val+=1`,
      `nTmp.val*=60`,
      `if(nTmp.val>5940)`, `{`, `nTmp.val=5940`, `}`,
      `${H(zoneVar)}=nTmp.val`,
      `}else`, `{`,
      `if(${H(zoneVar)}<5940)`, `{`, `${H(zoneVar)}+=60`, `}`,
      `}`,
      `if(${openVar}==0)`, `{`, ...renderZoneTimeWellLines(runVar, zoneVar, elapVar, tmTxt, capTxt), `}`,
      `}`
    ], 'circle')
  ];
}

function buildHomeSpStepHotspot(name, x, isUp) {
  return pressHotspot(0, name, x, 180, 36, 44, [
    `if(${H('cfgPending')}==0)`, `{`,
    `if(${H('gEditing')}==0&&${H('cfgKnown0')}==1)`, `{`, `${H('gTarget')}=${H('cfgRaw0')}`, `}`,
    `${H('gEditing')}=1`,
    isUp
      ? [`if(${H('gTarget')}<450)`, `{`, `${H('gTarget')}++`, `}`]
      : [`if(${H('gTarget')}>300)`, `{`, `${H('gTarget')}--`, `}`],
    `${H('cfgResult')}=0`,
    `${H('saveFlashSec')}=0`, `${H('saveFlashKind')}=0`, `${H('saveFlashBlk')}=0`,
    ...renderHomeDisplaysLines(),
    `}`
  ].flat());
}

const homeComps = [
  pageRoot('home'),
  picture(0),
  ...sharedChromeComponents(0),
  number('bcOpenA', 0), number('bcOpenB', 0),
  apply(text('capA', 84, 306, 154, 18, 'TIME', 0, FONT_18), { sta: 1, bco: COL_ROW_A, pco: COL_CAP, txt_maxl: 16, vscope: 0 }),
  apply(text('capB', 562, 306, 154, 18, 'TIME', 0, FONT_18), { sta: 1, bco: COL_ROW_A, pco: COL_CAP, txt_maxl: 16, vscope: 0 }),
  apply(text('bagsA', 256, 75, 44, 22, '0/8', 0, FONT_18), { pco: COL_DARK, vscope: 0 }),
  apply(text('bagsB', 500, 75, 44, 22, '0/8', 0, FONT_18), { pco: COL_DARK, vscope: 0 }),
  apply(text('tmA', 84, 324, 154, 62, '00:00', 0, FONT_48), { pco: COL_DARK, vscope: 0 }),
  apply(text('tmB', 562, 324, 154, 62, '00:00', 0, FONT_48), { pco: COL_DARK, vscope: 0 }),
  apply(text('spVal', 336, 101, 128, 56, '--', 0, FONT_32), { pco: COL_DARK, vscope: 0 }),
  apply(text('saveNotice', 326, 228, 148, 22, 'Ready', 0, FONT_18), { pco: COL_SUB, vscope: 0 }),
  apply(text('tempMain', 336, 293, 128, 64, '--', 0, FONT_48), { pco: COL_DARK, vscope: 0 }),
  (() => {
    const sw = apply(picture(HOME_STOP_BASE), {
      objname: 'btnStopAll', x: 332, y: 372, w: 136, h: 38, endx: 467, endy: 409, vscope: 0
    });
    event(sw, 'codesdown', [AUDIO_TOUCH]);
    event(sw, 'codesup', [
      ...resetIdleLines(),
      `if(${H('gState')}==4)`, `{`,
      ...txFixed(0x60, '0002'),
      `}else`, `{`,
      `if(${H('gRunA')}>=1&&${H('gRunA')}<=3)`, `{`,
      ...buildBatchTimestampTxLines('18', 24, 'A', 'S'),
      `}`,
      `if(${H('gRunB')}>=1&&${H('gRunB')}<=3)`, `{`,
      ...buildBatchTimestampTxLines('18', 24, 'B', 'S'),
      `}`,
      ...txFixed(0x60, '0000'),
      `${H('gRunA')}=0`, `${H('gRunB')}=0`,
      `${H('gHadTimerA')}=0`, `${H('gHadTimerB')}=0`,
      `${H('gRun')}=0`,
      `}`,
      ...renderHomeDisplaysLines()
    ]);
    return sw;
  })(),
  apply(text('opTxt', 178, 442, 234, 26, 'Operator: --', 0, FONT_18), {
    sta: 1, bco: COL_OP_IDLE, pco: COL_OP_MUTED, xcen: 0, txt_maxl: 36, vscope: 0
  }),
  buildZonePlayWidget('btnPlayA', 93, 139, 'A', 'gRunA', 'gRunB', 'gZoneA', 'gElapA', 'gHadTimerA'),
  buildZonePlayWidget('btnPlayB', 571, 139, 'B', 'gRunB', 'gRunA', 'gZoneB', 'gElapB', 'gHadTimerB'),
  buildZoneDoneWidget('btnDoneA', 38, 151, 'A', 'gRunA', 'gRunB', 'gZoneA', 'gElapA', 'gHadTimerA'),
  buildZoneContinueWidget('btnContA', 172, 151, 'A', 'gRunA', 'gZoneA', 'gHadTimerA'),
  buildZoneDoneWidget('btnDoneB', 516, 151, 'B', 'gRunB', 'gRunA', 'gZoneB', 'gElapB', 'gHadTimerB'),
  buildZoneContinueWidget('btnContB', 650, 151, 'B', 'gRunB', 'gZoneB', 'gHadTimerB'),
  // Inline toggleable barcode overlay widgets inside Zone A (20..302) and Zone B (498..780)
  apply(text('bcAHdr', 20, 116, 282, 26, 'ZONE A - BAGS', 0, FONT_18), {
    sta: 1, bco: COL_CARD_BG, pco: COL_BLUE, txt_maxl: 28, vscope: 0
  }),
  ...Array.from({ length: 8 }, (_, i) =>
    apply(text(`bcA${i}`, 20, 146 + i * 32, 282, 32, ` 0${i + 1}: --`, 0, FONT_18), {
      sta: 1, style: 1, borderw: 1, borderc: COL_WELL_OFF,
      bco: i % 2 === 0 ? COL_ROW_A : COL_ROW_B,
      pco: COL_SUB, xcen: 0, txt_maxl: 40, vscope: 0
    })
  ),
  apply(text('bcBHdr', 498, 116, 282, 26, 'ZONE B - BAGS', 0, FONT_18), {
    sta: 1, bco: COL_CARD_BG, pco: COL_BLUE, txt_maxl: 28, vscope: 0
  }),
  ...Array.from({ length: 8 }, (_, i) =>
    apply(text(`bcB${i}`, 498, 146 + i * 32, 282, 32, ` ${String(i + 9).padStart(2, '0')}: --`, 0, FONT_18), {
      sta: 1, style: 1, borderw: 1, borderc: COL_WELL_OFF,
      bco: i % 2 === 0 ? COL_ROW_A : COL_ROW_B,
      pco: COL_SUB, xcen: 0, txt_maxl: 40, vscope: 0
    })
  ),
  // Shared globals stored on home (vscope=1)
  ...(globalsByPage.home || []),
  // Home hotspots (tactile sunken press effects)
  buildZoneBarcodeHotspot('A', 20, 20, 1),
  buildZoneBarcodeHotspot('B', 734, 498, 2),
  ...buildZoneTimeStepHotspots('A', 22, 248),
  ...buildZoneTimeStepHotspots('B', 500, 726),
  buildHomeSpStepHotspot('tmpDn', 328, false),
  buildHomeSpStepHotspot('tmpUp', 436, true),
  buildHomeSaveWidget(),
  pressHotspot(0, 'btnOp', 136, 438, 282, 34, [
    `if(${H('bcTarget')}==3)`, `{`, `${H('bcTarget')}=0`, ...txFixed(0x68, '0'), `}else`, `{`, `${H('bcTarget')}=3`, ...txFixed(0x68, '3'), `}`,
    ...renderHomeDisplaysLines()
  ], 'frame'),
  pressHotspot(0, 'btnMenu', 12, 438, 112, 34, [
    ...resetIdleLines(),
    `if(${H('bcTarget')}!=0)`, `{`, `${H('bcTarget')}=0`, ...txFixed(0x68, '0'), `}`,
    'page 1'
  ]),
  buildLedTimer([
    `if(${H('saveFlashSec')}>0)`, `{`,
    `if(${H('saveFlashBlk')}==0)`, `{`, `${H('saveFlashBlk')}=1`, `}else`, `{`, `${H('saveFlashBlk')}=0`, `}`,
    ...renderHomeSaveBtnLines(),
    `}`
  ]),
  timer('tmClk', 1000, [
    ...clockLines,
    ...ageTickLines(renderHomeDisplaysLines())
  ]),
  timer('tmUart', 50, buildUartParserLines(renderHomeDisplaysLines()))
];

event(homeComps[0], 'codesloadend', [
  'recmod=1',
  'bcOpenA.val=0',
  'bcOpenB.val=0',
  `${H('bcTarget')}=0`,
  ...txFixed(0x68, '0'),
  ...setZoneBarcodeVisibleLines('A', false),
  ...setZoneBarcodeVisibleLines('B', false),
  ...clockLines,
  ...renderHomeDisplaysLines()
]);

// ==================== PAGE 1: MENU (pic = 1, 2x3 Grid) ====================
const menuComps = [
  pageRoot('menu'),
  picture(1),
  ...sharedChromeComponents(1),
  ...(globalsByPage.menu || []),
  pressHotspot(1, 'navNet',  22,  114, 240, 143, ['page 2']),
  pressHotspot(1, 'navDate', 280, 114, 240, 143, ['page 3']),
  pressHotspot(1, 'navCal',  538, 114, 240, 143, ['page 4']),
  pressHotspot(1, 'navSvc',  22,  273, 240, 143, [...txFixed(0x60, '0001'), 'page 13']),
  pressHotspot(1, 'navInfo', 280, 273, 240, 143, ['page 11']),
  pressHotspot(1, 'navDis',  538, 273, 240, 143, ['page 18']),
  pressHotspot(1, 'btnHome', 12, 438, 112, 34, ['page 0']),
  buildLedTimer(),
  timer('tmClk', 1000, [...clockLines, ...ageTickLines(renderHeaderLines())]),
  timer('tmUart', 50, buildUartParserLines(renderHeaderLines()))
];
event(menuComps[0], 'codesloadend', ['recmod=1', ...clockLines, ...renderHeaderLines()]);

// ==================== PAGE 2: NETWORK (pic = 2) ====================
const netComps = [
  pageRoot('network'),
  picture(2),
  ...sharedChromeComponents(2),
  apply(text('stWifi', 266, 124, 110, 22, 'Waiting', 2, FONT_18), { pco: COL_SUB, vscope: 0 }),
  apply(text('netIp', 158, 172, 216, 30, '--', 2, FONT_24), { xcen: 2, pco: COL_DARK, vscope: 0 }),
  apply(text('netMask', 158, 232, 216, 30, '--', 2, FONT_24), { xcen: 2, pco: COL_DARK, vscope: 0 }),
  apply(text('stTcp', 652, 124, 110, 22, 'Waiting', 2, FONT_18), { pco: COL_SUB, vscope: 0 }),
  apply(text('netSrv', 544, 172, 216, 30, '--', 2, FONT_24), { xcen: 2, pco: COL_DARK, vscope: 0 }),
  apply(text('netPort', 544, 232, 216, 30, '--', 2, FONT_24), { xcen: 2, pco: COL_DARK, vscope: 0 }),
  apply(text('stCld', 652, 340, 110, 22, 'Waiting', 2, FONT_18), { pco: COL_SUB, vscope: 0 }),
  apply(text('cldDesc', 38, 372, 600, 26, 'Waiting for network data.', 2, FONT_18), { xcen: 0, pco: COL_SUB, vscope: 0 }),
  pressHotspot(2, 'btnBack', 636, 64, 140, 30, ['page 1']),
  pressHotspot(2, 'btnHome', 12, 438, 112, 34, ['page 0']),
  buildLedTimer(),
  timer('tmClk', 1000, [...clockLines, ...ageTickLines(renderNetworkLines())]),
  timer('tmUart', 50, buildUartParserLines(renderNetworkLines()))
];
event(netComps[0], 'codesloadend', ['recmod=1', ...clockLines, ...renderNetworkLines()]);

// ==================== PAGE 3: BASIC SETTINGS — DATE & TIME (pic = 3) ====================
const dtComps = [
  pageRoot('datetime'),
  picture(3),
  ...sharedChromeComponents(3),
  ...(globalsByPage.datetime || []),
  apply(text('dtTime', 240, 186, 360, 68, '00 : 00 : 00', 3, FONT_48), { pco: COL_DARK, vscope: 0 }),
  apply(text('dtDate', 240, 280, 360, 68, '2026 - 11 - 23', 3, FONT_48), { pco: COL_DARK, vscope: 0 }),
  pressHotspot(3, 'tabAv',  228, 106, 216, 34, ['page 19']),
  pressHotspot(3, 'edTime', 146, 180, 508, 80, openRtcEditorLines(1), 'frame'),
  pressHotspot(3, 'edDate', 146, 274, 508, 80, openRtcEditorLines(0), 'frame'),
  pressHotspot(3, 'btnBack', 636, 64, 140, 30, ['page 1']),
  pressHotspot(3, 'btnHome', 12, 438, 112, 34, ['page 0']),
  buildLedTimer(),
  timer('tmClk', 1000, [...clockLines, ...ageTickLines(renderDatetimeLines())]),
  timer('tmUart', 50, buildUartParserLines(renderDatetimeLines()))
];
event(dtComps[0], 'codesloadend', ['recmod=1', ...clockLines, ...renderDatetimeLines()]);

// ==================== PAGE 4: CAL OPERATING (pic = 4) ====================
const operCoords = [
  [22, 152], [278, 152], [534, 152], [22, 288], [278, 288]
];
const calOperComps = [
  pageRoot('cal_oper'),
  picture(4),
  ...sharedChromeComponents(4),
  ...(globalsByPage.cal_oper || []),
  ...operCoords.map(([x, y], i) => apply(text(`v${i}`, x + 14, y + 44, 178, 48, '--', 4, FONT_32), { pco: COL_DARK, vscope: 0 })),
  apply(text('calStat', 548, 332, 216, 36, 'Tap tile to edit', 4, FONT_18), { pco: COL_DARK, vscope: 0 }),
  pressHotspot(4, 'tabSens', 212, 106, 180, 34, ['page 5']),
  pressHotspot(4, 'tabPid',  402, 106, 180, 34, ['page 6']),
  ...operCoords.map(([x, y], i) => pressHotspot(4, `edit${i}`, x, y, 244, 124, [...openCalEditLines(operIndices[i]), ...renderCalOperLines()], 'frame')),
  pressHotspot(4, 'btnBack', 636, 64, 140, 30, ['page 1']),
  pressHotspot(4, 'btnHome', 12, 438, 112, 34, ['page 0']),
  buildLedTimer(),
  timer('tmClk', 1000, [...clockLines, ...ageTickLines(renderCalOperLines())]),
  timer('tmUart', 50, buildUartParserLines(renderCalOperLines()))
];
event(calOperComps[0], 'codesloadend', ['recmod=1', ...clockLines, ...renderCalOperLines()]);

// ==================== PAGE 5: CAL SENSORS 1-4 (pic = 5) ====================
const calSensComps = [
  pageRoot('cal_sens'),
  picture(5),
  ...sharedChromeComponents(5),
  ...[0, 1, 2, 3].flatMap(i => [
    apply(text(`s${i + 1}Off`, 270, 198 + i * 54, 210, 36, '--', 5, FONT_24), { pco: COL_DARK, vscope: 0 }),
    apply(text(`s${i + 1}R`,   515, 198 + i * 54, 220, 36, '--', 5, FONT_24), { pco: COL_DARK, vscope: 0 })
  ]),
  pressHotspot(5, 'tabOper', 22,  106, 180, 34, ['page 4']),
  pressHotspot(5, 'tabPid',  402, 106, 180, 34, ['page 6']),
  pressHotspot(5, 'btnBack', 636, 64, 140, 30, ['page 1']),
  pressHotspot(5, 'btnHome', 12, 438, 112, 34, ['page 0']),
  buildLedTimer(),
  timer('tmClk', 1000, [...clockLines, ...ageTickLines(renderCalSensLines())]),
  timer('tmUart', 50, buildUartParserLines(renderCalSensLines()))
];
event(calSensComps[0], 'codesloadend', ['recmod=1', ...clockLines, ...renderCalSensLines()]);

// ==================== PAGE 6: CAL PID (pic = 6) ====================
const calPidComps = [
  pageRoot('cal_pid'),
  picture(6),
  ...sharedChromeComponents(6),
  apply(text('pidKp', 38,  250, 210, 56, '--', 6, FONT_32), { pco: COL_DARK, vscope: 0 }),
  apply(text('pidTi', 295, 250, 210, 56, '--', 6, FONT_32), { pco: COL_DARK, vscope: 0 }),
  apply(text('pidTd', 552, 250, 210, 56, '--', 6, FONT_32), { pco: COL_DARK, vscope: 0 }),
  pressHotspot(6, 'tabOper', 22,  106, 180, 34, ['page 4']),
  pressHotspot(6, 'tabSens', 212, 106, 180, 34, ['page 5']),
  pressHotspot(6, 'btnBack', 636, 64, 140, 30, ['page 1']),
  pressHotspot(6, 'btnHome', 12, 438, 112, 34, ['page 0']),
  buildLedTimer(),
  timer('tmClk', 1000, [...clockLines, ...ageTickLines(renderCalPidLines())]),
  timer('tmUart', 50, buildUartParserLines(renderCalPidLines()))
];
event(calPidComps[0], 'codesloadend', ['recmod=1', ...clockLines, ...renderCalPidLines()]);

// ==================== PAGE 7: CAL EDIT KEYPAD (pic = 7) ====================
const resetFreshBlock = [
  `if(${H('cfgFresh')}==1)`, `{`,
  `${H('cfgWhole')}=0`, `${H('cfgFrac')}=0`, `${H('cfgNeg')}=0`,
  `${H('cfgDot')}=0`, `${H('cfgFracSet')}=0`, `${H('cfgFresh')}=0`,
  `}`
];
const calDigitLines = d => [
  `if(${H('cfgPending')}==0)`, `{`,
  ...resetFreshBlock,
  `if(${H('cfgDot')}==1)`, `{`,
  `if(${H('cfgFracSet')}==0)`, `{`, `${H('cfgFrac')}=${d}`, `${H('cfgFracSet')}=1`, `}`,
  `}else`, `{`,
  `if(${H('cfgWhole')}<100)`, `{`, `${H('cfgWhole')}=${H('cfgWhole')}*10`, `${H('cfgWhole')}+=${d}`, `}`,
  `}`,
  `${H('cfgDirty')}=1`, `${H('cfgResult')}=0`,
  ...renderCalEditEntryLines(),
  ...renderCalEditMetaLines(),
  `}`
];
const calSignLines = [
  `if(${H('cfgPending')}==0)`, `{`,
  `if(${H('cfgNeg')}==0)`, `{`, `${H('cfgNeg')}=1`, `}else`, `{`, `${H('cfgNeg')}=0`, `}`,
  `${H('cfgFresh')}=0`, `${H('cfgDirty')}=1`,
  ...renderCalEditEntryLines(),
  `}`
];
const calDotLines = [
  `if(${H('cfgPending')}==0)`, `{`,
  ...resetFreshBlock,
  `${H('cfgDot')}=1`, `${H('cfgDirty')}=1`,
  ...renderCalEditEntryLines(),
  `}`
];
const calClearLines = [
  `if(${H('cfgPending')}==0)`, `{`,
  `${H('cfgWhole')}=0`, `${H('cfgFrac')}=0`, `${H('cfgDot')}=0`,
  `${H('cfgFracSet')}=0`, `${H('cfgNeg')}=0`, `${H('cfgFresh')}=0`,
  `${H('cfgDirty')}=1`, `${H('cfgResult')}=0`,
  ...renderCalEditEntryLines(),
  ...renderCalEditMetaLines(),
  `}`
];
const calBackLines = [
  `if(${H('cfgPending')}==0)`, `{`,
  `if(${H('cfgFracSet')}==1)`, `{`,
  `${H('cfgFrac')}=0`, `${H('cfgFracSet')}=0`,
  `}else`, `{`,
  `if(${H('cfgDot')}==1)`, `{`, `${H('cfgDot')}=0`, `}else`, `{`, `${H('cfgWhole')}=${H('cfgWhole')}/10`, `}`,
  `}`,
  `${H('cfgFresh')}=0`, `${H('cfgDirty')}=1`,
  ...renderCalEditEntryLines(),
  `}`
];

const calEditComps = [
  pageRoot('cal_edit'),
  picture(7),
  ...sharedChromeComponents(7),
  apply(text('fieldName', 22, 66, 590, 32, 'Operating temp', 7, FONT_24), { xcen: 0, pco: COL_DARK, vscope: 0 }),
  apply(text('confirmed', 164, 140, 166, 26, '--', 7, FONT_18), { pco: COL_DARK, vscope: 0 }),
  apply(text('entry', 38, 174, 292, 68, '0.0', 7, FONT_48), { pco: COL_DARK, vscope: 0 }),
  apply(text('notice', 38, 286, 292, 48, 'Tap a key to enter value', 7, FONT_18), { xcen: 0, pco: COL_SUB, vscope: 0 }),
  ...Array.from({ length: 12 }, (_, i) => {
    const kx = 364 + (i % 3) * 140;
    const ky = 114 + Math.floor(i / 3) * 58;
    const lines = i === 9 ? calSignLines : i === 11 ? calDotLines : calDigitLines(i === 10 ? 0 : i + 1);
    return pressHotspot(7, `key${i}`, kx, ky, 132, 50, lines);
  }),
  pressHotspot(7, 'clear', 364, 346, 202, 50, calClearLines),
  pressHotspot(7, 'back',  576, 346, 202, 50, calBackLines),
  pressHotspot(7, 'send',  38,  354, 292, 46, [...buildSaveCalibLines(false), ...renderCalEditMetaLines()]),
  pressHotspot(7, 'cancel', 636, 64, 140, 30, ['page 4']),
  pressHotspot(7, 'btnHome', 12, 438, 112, 34, ['page 0']),
  pressHotspot(7, 'btnCal',  134, 438, 112, 34, ['page 4']),
  buildLedTimer(),
  timer('tmClk', 1000, [...clockLines, ...ageTickLines(renderCalEditMetaLines())]),
  timer('tmUart', 50, buildUartParserLines(renderCalEditMetaLines()))
];
event(calEditComps[0], 'codesloadend', [
  'recmod=1', ...clockLines, ...renderCalEditEntryLines(), ...renderCalEditMetaLines()
]);

// ==================== PAGES 8 & 9: RTC TIME / DATE (pic = 8, 13) ====================
function buildRtcEditorComps(name, picId, kind) {
  const slice = rtcFields.slice(kind ? 3 : 0, kind ? 6 : 3);
  const comps = [
    pageRoot(name),
    picture(picId),
    ...sharedChromeComponents(picId),
    number('ok', 1), number('maxDay', 31), number('rem', 0),
    apply(text('errTxt', 110, 366, 330, 32, '', picId, FONT_18), { xcen: 0, pco: COL_RED, vscope: 0 }),
    ...slice.flatMap((f, i) => {
      const x = 110 + i * 204;
      const vx = x + 10, vy = 206, vw = 152, vh = 74;
      const valComp = apply(text(`val${i}`, vx, vy, vw, vh, '0', picId, FONT_48), { pco: COL_DARK, vscope: 0 });
      event(valComp, 'codesdown', [
        AUDIO_TOUCH,
        `fill ${vx},${vy},${vw},3,${COL_PRESS_CAVITY}`,
        `fill ${vx},${vy},3,${vh},${COL_PRESS_CAVITY}`,
        `line ${vx + 1},${vy + vh - 1},${vx + vw - 1},${vy + vh - 1},${COL_PRESS_RIM}`,
        `line ${vx + vw - 1},${vy + 1},${vx + vw - 1},${vy + vh - 1},${COL_PRESS_RIM}`,
        `draw ${vx},${vy},${vx + vw - 1},${vy + vh - 1},${COL_PRESS_EDGE}`
      ]);
      event(valComp, 'codesup', [
        `${H('edSel')}=${kind ? i + 3 : i}`,
        `${H('edKey')}=${H(f.key)}`,
        `${H('edFresh')}=1`,
        `page 10`
      ]);
      let upLines;
      let dnLines;
      if (kind === 0 && i === 2) {
        upLines = [
          ...rtcCalcMaxDayLines(),
          `if(${H('edDay')}<maxDay.val)`, `{`, `${H('edDay')}++`, `}else`, `{`, `${H('edDay')}=1`, `}`,
          `errTxt.txt=""`,
          ...renderRtcValuesLines(kind)
        ];
        dnLines = [
          ...rtcCalcMaxDayLines(),
          `if(${H('edDay')}>1)`, `{`, `${H('edDay')}--`, `}else`, `{`, `${H('edDay')}=maxDay.val`, `}`,
          `errTxt.txt=""`,
          ...renderRtcValuesLines(kind)
        ];
      } else if (kind === 0) {
        upLines = [
          `if(${H(f.key)}<${f.max})`, `{`, `${H(f.key)}++`, `}else`, `{`, `${H(f.key)}=${f.min}`, `}`,
          ...rtcCalcMaxDayLines(),
          `if(${H('edDay')}>maxDay.val)`, `{`, `${H('edDay')}=maxDay.val`, `}`,
          `errTxt.txt=""`,
          ...renderRtcValuesLines(kind)
        ];
        dnLines = [
          `if(${H(f.key)}>${f.min})`, `{`, `${H(f.key)}--`, `}else`, `{`, `${H(f.key)}=${f.max}`, `}`,
          ...rtcCalcMaxDayLines(),
          `if(${H('edDay')}>maxDay.val)`, `{`, `${H('edDay')}=maxDay.val`, `}`,
          `errTxt.txt=""`,
          ...renderRtcValuesLines(kind)
        ];
      } else {
        upLines = [
          `if(${H(f.key)}<${f.max})`, `{`, `${H(f.key)}++`, `}else`, `{`, `${H(f.key)}=${f.min}`, `}`,
          `errTxt.txt=""`,
          ...renderRtcValuesLines(kind)
        ];
        dnLines = [
          `if(${H(f.key)}>${f.min})`, `{`, `${H(f.key)}--`, `}else`, `{`, `${H(f.key)}=${f.max}`, `}`,
          `errTxt.txt=""`,
          ...renderRtcValuesLines(kind)
        ];
      }
      return [
        valComp,
        pressHotspot(picId, `up${i}`, x + 16, 150, 140, 46, upLines),
        pressHotspot(picId, `dn${i}`, x + 16, 290, 140, 46, dnLines)
      ];
    }),
    pressHotspot(picId, 'cancel', 454, 374, 140, 42, ['page 3']),
    pressHotspot(picId, 'save',   608, 374, 168, 42, rtcSaveLines(kind)),
    pressHotspot(picId, 'btnHome', 12, 438, 112, 34, ['page 0']),
    pressHotspot(picId, 'btnClock', 134, 438, 112, 34, ['page 3']),
    buildLedTimer(),
    timer('tmClk', 1000, [...clockLines, ...ageTickLines(renderHeaderLines())]),
    timer('tmUart', 50, buildUartParserLines(renderHeaderLines()))
  ];
  event(comps[0], 'codesloadend', [
    'recmod=1', ...clockLines, ...renderHeaderLines(), ...renderRtcValuesLines(kind)
  ]);
  return comps;
}

const rtcTimeComps = buildRtcEditorComps('rtc_time', 8, 1);
const rtcDateComps = buildRtcEditorComps('rtc_date', 9, 0);

// ==================== PAGE 10: RTC KEYPAD (pic = 10) ====================
const rtcKeyApplyLines = [
  `ok.val=0`,
  ...rtcFields.flatMap((f, i) => [
    `if(${H('edSel')}==${i})`, `{`,
    `if(${H('edKey')}>=${f.min}&&${H('edKey')}<=${f.max})`, `{`,
    `${H(f.key)}=${H('edKey')}`,
    `ok.val=1`,
    `}`,
    `}`
  ]),
  `if(ok.val==1)`, `{`,
  `if(${H('edKind')}==1)`, `{`, `page 8`, `}else`, `{`, `page 9`, `}`,
  `}else`, `{`,
  `errTxt.txt="Value outside the allowed range"`,
  `}`
];

const rtcKeyComps = [
  pageRoot('rtc_key'),
  picture(10),
  ...sharedChromeComponents(10),
  number('ok', 0),
  apply(text('keyVal', 220, 112, 360, 54, '0', 10, FONT_32), { pco: COL_DARK, vscope: 0 }),
  apply(text('errTxt', 220, 356, 360, 24, '', 10, FONT_18), { pco: COL_RED, vscope: 0 }),
  ...Array.from({ length: 12 }, (_, i) => {
    const kx = 220 + (i % 3) * 124;
    const ky = 178 + Math.floor(i / 3) * 46;
    const digit = [1, 2, 3, 4, 5, 6, 7, 8, 9, null, 0, null][i];
    let lines;
    if (i === 9) lines = [`${H('edKey')}=0`, `${H('edFresh')}=0`];
    else if (i === 11) lines = [`${H('edKey')}=${H('edKey')}/10`, `${H('edFresh')}=0`];
    else {
      lines = [
        `if(${H('edFresh')}==1)`, `{`, `${H('edKey')}=0`, `${H('edFresh')}=0`, `}`,
        `if(${H('edSel')}==0)`, `{`,
        `if(${H('edKey')}<1000)`, `{`, `${H('edKey')}=${H('edKey')}*10`, `${H('edKey')}+=${digit}`, `}`,
        `}else`, `{`,
        `if(${H('edKey')}<10)`, `{`, `${H('edKey')}=${H('edKey')}*10`, `${H('edKey')}+=${digit}`, `}`,
        `}`
      ];
    }
    return pressHotspot(10, `dig${i}`, kx, ky, 114, 40, [...lines, `cov ${H('edKey')},keyVal.txt,0`, `errTxt.txt=""`]);
  }),
  pressHotspot(10, 'cancelTop', 636, 64, 140, 30, [`if(${H('edKind')}==1)`, `{`, `page 8`, `}else`, `{`, `page 9`, `}`]),
  pressHotspot(10, 'cancel', 220, 382, 172, 38, [`if(${H('edKind')}==1)`, `{`, `page 8`, `}else`, `{`, `page 9`, `}`]),
  pressHotspot(10, 'applyK', 408, 382, 172, 38, rtcKeyApplyLines),
  pressHotspot(10, 'btnHome', 12, 438, 112, 34, ['page 0']),
  pressHotspot(10, 'btnBack', 134, 438, 112, 34, [`if(${H('edKind')}==1)`, `{`, `page 8`, `}else`, `{`, `page 9`, `}`]),
  buildLedTimer(),
  timer('tmClk', 1000, [...clockLines, ...ageTickLines(renderHeaderLines())]),
  timer('tmUart', 50, buildUartParserLines(renderHeaderLines()))
];
event(rtcKeyComps[0], 'codesloadend', [
  'recmod=1', ...clockLines, ...renderHeaderLines(), `cov ${H('edKey')},keyVal.txt,0`
]);

// ==================== PAGE 11: INFORMATION (pic = 11) ====================
function renderInfoDisplaysLines() {
  return [
    ...renderHeaderLines(),
    `infBoard.txt="--"`,
    `if(${H('seenBoard')}==1)`, `{`,
    ...formatTenthsLines(H('tempBoard'), 'infBoard', '', ' C'),
    `}`
  ];
}

const infoComps = [
  pageRoot('info'),
  picture(11),
  ...sharedChromeComponents(11),
  ...(globalsByPage.info || []),
  apply(text('infBoard', 590, 312, 170, 22, '--', 11, FONT_18), { xcen: 2, pco: COL_DARK, vscope: 0 }),
  pressHotspot(11, 'btnBack', 636, 64, 140, 30, ['page 0']),
  pressHotspot(11, 'btnHome', 12, 438, 112, 34, ['page 0']),
  pressHotspot(11, 'btnMenu', 134, 438, 112, 34, ['page 1']),
  buildLedTimer(),
  timer('tmClk', 1000, [...clockLines, ...ageTickLines(renderInfoDisplaysLines())]),
  timer('tmUart', 50, buildUartParserLines(renderInfoDisplaysLines()))
];
event(infoComps[0], 'codesloadend', [
  'recmod=1', ...clockLines, ...renderInfoDisplaysLines()
]);

// ==================== PAGE 12: HISTORY / DATA LOGS (pic = 12, via Header Data logs) ====================
function renderHistoryLines() {
  return [
    ...renderHeaderLines(true),
    `fltAll.pic=${DL_TAB_BASE}`,
    `fltDone.pic=${DL_TAB_BASE + 2}`,
    `fltStop.pic=${DL_TAB_BASE + 4}`,
    `if(hFlt.val==0)`, `{`, `fltAll.pic=${DL_TAB_BASE + 1}`, `}`,
    `if(hFlt.val==1)`, `{`, `fltDone.pic=${DL_TAB_BASE + 3}`, `}`,
    `if(hFlt.val==2)`, `{`, `fltStop.pic=${DL_TAB_BASE + 5}`, `}`,
    `hIdx.val=0`,
    `log0.txt=""`, `log1.txt=""`, `log2.txt=""`, `log3.txt=""`, `log4.txt=""`,
    ...[0, 1, 2, 3, 4].flatMap(i => [
      `hMatch.val=0`,
      `if(${H('histCnt')}>${i})`, `{`,
      `hBit.val=${H('histKind')}/${1 << i}`,
      `hBit.val=hBit.val%2`,
      `if(hFlt.val==0)`, `{`, `hMatch.val=1`, `}`,
      `if(hFlt.val==1&&hBit.val==1)`, `{`, `hMatch.val=1`, `}`,
      `if(hFlt.val==2&&hBit.val==0)`, `{`, `hMatch.val=1`, `}`,
      `}`,
      `if(hMatch.val==1)`, `{`,
      `if(hIdx.val==0)`, `{`, `log0.txt=${HT('hist' + i)}`, `}`,
      `if(hIdx.val==1)`, `{`, `log1.txt=${HT('hist' + i)}`, `}`,
      `if(hIdx.val==2)`, `{`, `log2.txt=${HT('hist' + i)}`, `}`,
      `if(hIdx.val==3)`, `{`, `log3.txt=${HT('hist' + i)}`, `}`,
      `if(hIdx.val==4)`, `{`, `log4.txt=${HT('hist' + i)}`, `}`,
      `hIdx.val++`,
      `}`
    ]),
    `cov hIdx.val,tmpTime.txt,0`,
    `hCount.txt=tmpTime.txt`,
    `hCount.txt+=" records"`,
    `if(hIdx.val==0)`, `{`, `log0.txt="No runs recorded yet."`, `}`
  ];
}

function buildHistFilterBtn(name, x, w, val) {
  const c = apply(picture(DL_TAB_BASE + val * 2 + (val === 0 ? 1 : 0)), {
    objname: name, x, y: 106, w, h: 30, endx: x + w - 1, endy: 135, vscope: 0
  });
  event(c, 'codesdown', [AUDIO_TOUCH]);
  event(c, 'codesup', [`hFlt.val=${val}`, ...renderHistoryLines()]);
  return c;
}

const histComps = [
  pageRoot('history'),
  picture(12),
  ...sharedChromeComponents(12, true),
  ...(globalsByPage.history || []),
  number('hFlt', 0), number('hIdx', 0), number('hBit', 0), number('hMatch', 0),
  buildHistFilterBtn('fltAll',  22,  82,  0),
  buildHistFilterBtn('fltDone', 112, 114, 1),
  buildHistFilterBtn('fltStop', 234, 100, 2),
  pressHotspot(12, 'tabErr', 342, 106, 122, 30, ['page 20']),
  apply(text('hCount', 610, 110, 168, 22, '0 records', 12, FONT_18), { xcen: 2, pco: COL_DARK, vscope: 0 }),
  ...Array.from({ length: 5 }, (_, i) => apply(text(`log${i}`, 42, 185 + i * 36, 718, 24, '', 12, FONT_18), {
    xcen: 0, txt_maxl: 64, pco: COL_DARK, vscope: 0
  })),
  pressHotspot(12, 'btnClr', 664, 380, 114, 34, [
    `${H('histCnt')}=0`,
    `${H('histKind')}=0`,
    `${HT('hist0')}=""`, `${HT('hist1')}=""`, `${HT('hist2')}=""`, `${HT('hist3')}=""`, `${HT('hist4')}=""`,
    ...renderHistoryLines()
  ]),
  pressHotspot(12, 'btnBack', 636, 64, 140, 30, ['page 0']),
  pressHotspot(12, 'btnHome', 12, 438, 112, 34, ['page 0']),
  pressHotspot(12, 'btnMenu', 134, 438, 112, 34, ['page 1']),
  buildLedTimer(),
  timer('tmClk', 1000, [...clockLines, ...ageTickLines(renderHistoryLines())]),
  timer('tmUart', 50, buildUartParserLines(renderHistoryLines()))
];
event(histComps[0], 'codesloadend', [
  'recmod=1', 'hFlt.val=sys0',
  'if(hFlt.val<0||hFlt.val>2)', '{', 'hFlt.val=0', '}',
  'sys0=0', ...clockLines, ...renderHistoryLines()
]);

// ==================== PAGES 13..15: SERVICE MODE (pic = 13..19) ====================
function buildStopAllLines(pageRenderLines) {
  return [
    ...txFixed(0x60, '0000'),
    ...['svcP1', 'svcP2', 'svcP3', 'svcP4', 'svcP5',
        'svcFan', 'svcDrn', 'svcLedG', 'svcLedR',
        'svcHMode', 'svcHDuty'].map(g => `${H(g)}=0`),
    ...pageRenderLines()
  ];
}

const svcOutToggles = [
  ['p1Btn',   38,  184, 106, 52, 'P1',          'svcP1',   '1', COL_GREEN],
  ['p2Btn',   153, 184, 106, 52, 'P2',          'svcP2',   '2', COL_GREEN],
  ['p3Btn',   268, 184, 106, 52, 'P3',          'svcP3',   '3', COL_GREEN],
  ['p4Btn',   95,  248, 106, 52, 'P4',          'svcP4',   '4', COL_GREEN],
  ['p5Btn',   211, 248, 106, 52, 'P5',          'svcP5',   '5', COL_GREEN],
  ['fanBtn',  418, 340, 168, 32, 'Fan P1.29',   'svcFan',  '7', COL_GREEN],
  ['drnBtn',  596, 340, 168, 32, 'Drain P1.10', 'svcDrn',  '8', COL_GREEN],
  ['ledGBtn', 418, 378, 168, 32, 'Run LED',     'svcLedG', '9', COL_GREEN],
  ['ledRBtn', 596, 378, 168, 32, 'Fault LED',   'svcLedR', 'A', COL_RED]
];

function buildDualHeaterTxLines() {
  const appendFixed = (gName, divisors) => [
    `nTmp.val=${H(gName)}`,
    ...divisors.flatMap(d => [
      `nSec.val=nTmp.val/${d}`,
      `nSec.val=nSec.val%10`,
      `nMin.val+=nSec.val`,
      `cov nSec.val,tmpTime.txt,0`,
      `${HT('cfgTx')}+=tmpTime.txt`
    ])
  ];
  const hexMap = (src) => [
    `nSec.val=${src}`,
    ...Array.from({ length: 16 }, (_, i) => [
      `if(nSec.val==${i})`, `{`, `${HT('cfgTx')}+="${i.toString(16).toUpperCase()}"`, `}`
    ]).flat()
  ];
  return [
    `${HT('cfgTx')}=":W620E2"`,
    `nMin.val=873`,
    ...appendFixed('svcHDuty', [100, 10, 1]),
    ...appendFixed('svcHPer', [10000, 1000, 100, 10, 1]),
    ...appendFixed('svcHTon', [10000, 1000, 100, 10, 1]),
    `nMin.val=nMin.val%256`,
    `nMin.val=256-nMin.val`,
    `nMin.val=nMin.val%256`,
    ...hexMap('nMin.val/16'),
    ...hexMap('nMin.val%16'),
    `prints ${HT('cfgTx')},0`,
    `printh 0D 0A`
  ];
}

function renderSvcToggleBtnLines(row, idx) {
  const [name, , , , , , gVar] = row;
  const base = SVC_OUT_BASE + idx * 2;
  return [
    `${name}.pic=${base}`,
    `if(${H(gVar)}==1)`, `{`, `${name}.pic=${base + 1}`, `}`
  ];
}

function renderSvcHeaterLines() {
  return [
    `cov ${H('svcHPer')},tmpTime.txt,0`,
    `perVal.txt=tmpTime.txt`,
    `perVal.txt+="ms"`,
    `cov ${H('svcHTon')},tmpTime.txt,0`,
    `tonVal.txt=tmpTime.txt`,
    `tonVal.txt+="ms"`,
    `hStat.txt="Mode: OFF | Duty: 0%"`,
    `if(${H('svcHMode')}==1)`, `{`,
    `cov ${H('svcHDuty')},tmpTime.txt,0`,
    `hStat.txt="Mode: Direct PWM | Duty: "`,
    `hStat.txt+=tmpTime.txt`,
    `hStat.txt+="%"`,
    `}`,
    `if(${H('svcHMode')}==2)`, `{`,
    `cov ${H('svcHDuty')},tmpTime.txt,0`,
    `hStat.txt="Mode: Dual | "`,
    `hStat.txt+=tmpTime.txt`,
    `hStat.txt+="% | "`,
    `cov ${H('svcHPer')},tmpTime.txt,0`,
    `hStat.txt+=tmpTime.txt`,
    `hStat.txt+="/"`,
    `cov ${H('svcHTon')},tmpTime.txt,0`,
    `hStat.txt+=tmpTime.txt`,
    `hStat.txt+="ms"`,
    `}`,
    `hOff.pic=${SVC_HEAT_BASE}`,
    `h25.pic=${SVC_HEAT_BASE + 2}`,
    `h50.pic=${SVC_HEAT_BASE + 4}`,
    `h75.pic=${SVC_HEAT_BASE + 6}`,
    `h100.pic=${SVC_HEAT_BASE + 8}`,
    `hDual.pic=${SVC_HEAT_BASE + 10}`,
    `if(${H('svcHMode')}==0)`, `{`, `hOff.pic=${SVC_HEAT_BASE + 1}`, `}`,
    `if(${H('svcHMode')}==1&&${H('svcHDuty')}==25)`, `{`, `h25.pic=${SVC_HEAT_BASE + 3}`, `}`,
    `if(${H('svcHMode')}==1&&${H('svcHDuty')}==50)`, `{`, `h50.pic=${SVC_HEAT_BASE + 5}`, `}`,
    `if(${H('svcHMode')}==1&&${H('svcHDuty')}==75)`, `{`, `h75.pic=${SVC_HEAT_BASE + 7}`, `}`,
    `if(${H('svcHMode')}==1&&${H('svcHDuty')}==100)`, `{`, `h100.pic=${SVC_HEAT_BASE + 9}`, `}`,
    `if(${H('svcHMode')}==2)`, `{`, `hDual.pic=${SVC_HEAT_BASE + 11}`, `}`
  ];
}

function renderSvcOutLines() {
  return [
    ...renderHeaderLines(),
    ...svcOutToggles.flatMap((row, idx) => renderSvcToggleBtnLines(row, idx)),
    ...renderSvcHeaterLines()
  ];
}

function buildSvcToggleBtn(row, idx) {
  const [name, x, y, w, h, , gVar, cmdId] = row;
  const c = apply(picture(SVC_OUT_BASE + idx * 2), {
    objname: name, x, y, w, h, endx: x + w - 1, endy: y + h - 1, vscope: 0
  });
  event(c, 'codesdown', [AUDIO_TOUCH]);
  event(c, 'codesup', [
    `if(${H(gVar)}==0)`, `{`,
    `${H(gVar)}=1`,
    ...txFixed(0x61, `${cmdId}1`),
    `}else`, `{`,
    `${H(gVar)}=0`,
    ...txFixed(0x61, `${cmdId}0`),
    `}`,
    ...renderSvcToggleBtnLines(row, idx)
  ]);
  return c;
}

function buildSvcHeatBtn(name, x, w, picBase, isInitOn, upLines) {
  const c = apply(picture(picBase + (isInitOn ? 1 : 0)), {
    objname: name, x, y: 204, w, h: 36, endx: x + w - 1, endy: 239, vscope: 0
  });
  event(c, 'codesdown', [AUDIO_TOUCH]);
  event(c, 'codesup', upLines);
  return c;
}

const heaterPresets = [
  ['hOff',  418, 53, '0000', 0, 0],
  ['h25',   476, 53, '1025', 1, 25],
  ['h50',   534, 53, '1050', 1, 50],
  ['h75',   592, 53, '1075', 1, 75],
  ['h100',  650, 53, '1100', 1, 100]
];

const svcOutComps = [
  pageRoot('svc_out'),
  picture(13),
  ...sharedChromeComponents(13),
  ...(globalsByPage.svc_out || []),
  apply(text('hStat', 424, 176, 334, 20, 'Mode: OFF | Duty: 0%', 13, FONT_18), {
    xcen: 0, pco: COL_DARK, txt_maxl: 48, vscope: 0
  }),
  apply(text('perVal', 453, 260, 98, 34, '1000ms', 13, FONT_18), { pco: COL_DARK, txt_maxl: 12, vscope: 0 }),
  apply(text('tonVal', 631, 260, 98, 34, '500ms', 13, FONT_18), { pco: COL_DARK, txt_maxl: 12, vscope: 0 }),
  ...svcOutToggles.map((row, idx) => buildSvcToggleBtn(row, idx)),
  pressHotspot(13, 'allOn',  38,  350, 160, 46, [
    ...['svcP1', 'svcP2', 'svcP3', 'svcP4', 'svcP5'].map(g => `${H(g)}=1`),
    ...txFixed(0x61, '61'),
    ...svcOutToggles.slice(0, 5).flatMap((row, idx) => renderSvcToggleBtnLines(row, idx))
  ]),
  pressHotspot(13, 'allOff', 214, 350, 160, 46, [
    ...['svcP1', 'svcP2', 'svcP3', 'svcP4', 'svcP5'].map(g => `${H(g)}=0`),
    ...txFixed(0x61, '60'),
    ...svcOutToggles.slice(0, 5).flatMap((row, idx) => renderSvcToggleBtnLines(row, idx))
  ]),
  ...heaterPresets.map(([name, hx, hw, pay, hMode, hDuty], idx) =>
    buildSvcHeatBtn(name, hx, hw, SVC_HEAT_BASE + idx * 2, idx === 0, [
      `${H('svcHMode')}=${hMode}`,
      `${H('svcHDuty')}=${hDuty}`,
      ...txFixed(0x62, pay),
      ...renderSvcHeaterLines()
    ])
  ),
  buildSvcHeatBtn('hDual', 708, 55, SVC_HEAT_BASE + 10, false, [
    `if(${H('svcHDuty')}==0)`, `{`, `${H('svcHDuty')}=50`, `}`,
    `${H('svcHMode')}=2`,
    ...buildDualHeaterTxLines(),
    ...renderSvcHeaterLines()
  ]),
  pressHotspot(13, 'perDn', 418, 260, 32, 34, [
    `if(${H('svcHPer')}>=200)`, `{`, `${H('svcHPer')}-=100`, `}else`, `{`, `${H('svcHPer')}=100`, `}`,
    `if(${H('svcHTon')}>${H('svcHPer')})`, `{`, `${H('svcHTon')}=${H('svcHPer')}`, `}`,
    `if(${H('svcHMode')}==2)`, `{`, ...buildDualHeaterTxLines(), `}`,
    ...renderSvcHeaterLines()
  ]),
  pressHotspot(13, 'perUp', 554, 260, 32, 34, [
    `if(${H('svcHPer')}<=59900)`, `{`, `${H('svcHPer')}+=100`, `}else`, `{`, `${H('svcHPer')}=60000`, `}`,
    `if(${H('svcHMode')}==2)`, `{`, ...buildDualHeaterTxLines(), `}`,
    ...renderSvcHeaterLines()
  ]),
  pressHotspot(13, 'tonDn', 596, 260, 32, 34, [
    `if(${H('svcHTon')}>=100)`, `{`, `${H('svcHTon')}-=100`, `}else`, `{`, `${H('svcHTon')}=0`, `}`,
    `if(${H('svcHMode')}==2)`, `{`, ...buildDualHeaterTxLines(), `}`,
    ...renderSvcHeaterLines()
  ]),
  pressHotspot(13, 'tonUp', 732, 260, 32, 34, [
    `${H('svcHTon')}+=100`,
    `if(${H('svcHTon')}>${H('svcHPer')})`, `{`, `${H('svcHTon')}=${H('svcHPer')}`, `}`,
    `if(${H('svcHMode')}==2)`, `{`, ...buildDualHeaterTxLines(), `}`,
    ...renderSvcHeaterLines()
  ]),
  pressHotspot(13, 'tabSens', 214, 106, 184, 32, ['page 14']),
  pressHotspot(13, 'tabBus',  406, 106, 184, 32, ['page 15']),
  pressHotspot(13, 'btnStop', 636, 106, 142, 32, buildStopAllLines(renderSvcOutLines)),
  pressHotspot(13, 'btnBack', 636, 64, 140, 30, [...buildStopAllLines(() => []), 'page 1']),
  pressHotspot(13, 'btnHome', 12, 438, 112, 34, [...buildStopAllLines(() => []), 'page 0']),
  pressHotspot(13, 'btnMenu', 134, 438, 112, 34, [...buildStopAllLines(() => []), 'page 1']),
  buildLedTimer(),
  timer('tmClk', 1000, [...clockLines, ...ageTickLines(renderSvcOutLines())]),
  timer('tmUart', 50, buildUartParserLines(renderSvcOutLines()))
];
event(svcOutComps[0], 'codesloadend', ['recmod=1', ...clockLines, ...renderSvcOutLines()]);

function renderSvcSensLines() {
  return [
    ...renderHeaderLines(),
    `pt0.txt=${HT('svcPt0')}`,
    `pt1.txt=${HT('svcPt1')}`,
    `pt2.txt=${HT('svcPt2')}`,
    `pt3.txt=${HT('svcPt3')}`,
    `spiVal.txt=${HT('svcSpi')}`,
    `dsVal.txt=${HT('svcDs18')}`,
    `wlVal.txt=${HT('svcWl')}`,
    `p130Val.txt=${HT('svcP130')}`
  ];
}

const svcSensComps = [
  pageRoot('svc_sens'),
  picture(14),
  ...sharedChromeComponents(14),
  ...[0, 1, 2, 3].map(i => apply(text(`pt${i}`, 132, 182 + i * 44, 256, 26, '--', 14, FONT_18), {
    xcen: 0, pco: COL_DARK, txt_maxl: 48, vscope: 0
  })),
  apply(text('spiVal',  42,  368, 346, 26, '--', 14, FONT_18), { xcen: 0, pco: COL_DARK, txt_maxl: 48, vscope: 0 }),
  apply(text('dsVal',   492, 179, 264, 26, '--', 14, FONT_18), { xcen: 0, pco: COL_DARK, txt_maxl: 48, vscope: 0 }),
  apply(text('wlVal',   492, 225, 264, 26, '--', 14, FONT_18), { xcen: 0, pco: COL_DARK, txt_maxl: 48, vscope: 0 }),
  apply(text('p130Val', 444, 332, 312, 28, '--', 14, FONT_18), { xcen: 1, pco: COL_DARK, txt_maxl: 48, vscope: 0 }),
  pressHotspot(14, 'tabOut',  22,  106, 184, 32, ['page 13']),
  pressHotspot(14, 'tabBus',  406, 106, 184, 32, ['page 15']),
  pressHotspot(14, 'btnStop', 636, 106, 142, 32, buildStopAllLines(renderSvcSensLines)),
  pressHotspot(14, 'btnBack', 636, 64, 140, 30, [...buildStopAllLines(() => []), 'page 1']),
  pressHotspot(14, 'btnHome', 12, 438, 112, 34, [...buildStopAllLines(() => []), 'page 0']),
  pressHotspot(14, 'btnMenu', 134, 438, 112, 34, [...buildStopAllLines(() => []), 'page 1']),
  buildLedTimer(),
  timer('tmClk', 1000, [...clockLines, ...ageTickLines(renderSvcSensLines())]),
  timer('tmUart', 50, buildUartParserLines(renderSvcSensLines()))
];
event(svcSensComps[0], 'codesloadend', ['recmod=1', ...clockLines, ...renderSvcSensLines()]);

function renderSvcBusLines() {
  return [
    ...renderHeaderLines(),
    `eepVal.txt=${HT('svcEep')}`,
    `p25Val.txt=${HT('svcP25')}`,
    `u1Val.txt=${HT('svcU1')}`,
    `u2Val.txt=${HT('svcU2')}`,
    `if(${H('svcP25A')}==1)`, `{`,
    `p25Arm.pic=${SVC_P25_BASE + 1}`,
    `p25Dis.pic=${SVC_P25_BASE + 2}`,
    `}else`, `{`,
    `p25Arm.pic=${SVC_P25_BASE}`,
    `p25Dis.pic=${SVC_P25_BASE + 3}`,
    `}`
  ];
}

function buildSvcP25Btn(name, x, picBase, isInitOn, upLines) {
  const c = apply(picture(picBase + (isInitOn ? 1 : 0)), {
    objname: name, x, y: 364, w: 84, h: 38, endx: x + 83, endy: 401, vscope: 0
  });
  event(c, 'codesdown', [AUDIO_TOUCH]);
  event(c, 'codesup', upLines);
  return c;
}

const svcBusComps = [
  pageRoot('svc_bus'),
  picture(15),
  ...sharedChromeComponents(15),
  apply(text('eepVal', 44,  182, 342, 26, '--', 15, FONT_18), { xcen: 0, pco: COL_DARK, txt_maxl: 48, vscope: 0 }),
  apply(text('p25Val', 44,  320, 342, 26, '--', 15, FONT_18), { xcen: 0, pco: COL_DARK, txt_maxl: 48, vscope: 0 }),
  apply(text('u1Val',  444, 204, 312, 26, '--', 15, FONT_18), { xcen: 0, pco: COL_DARK, txt_maxl: 48, vscope: 0 }),
  apply(text('u2Val',  444, 272, 312, 26, '--', 15, FONT_18), { xcen: 0, pco: COL_DARK, txt_maxl: 48, vscope: 0 }),
  pressHotspot(15, 'eepRun', 38,  224, 354, 38, txFixed(0x64, '1')),
  buildSvcP25Btn('p25Arm', 38,  SVC_P25_BASE,     false, [`${H('svcP25A')}=1`, ...txFixed(0x65, '1'), ...renderSvcBusLines()]),
  buildSvcP25Btn('p25Dis', 128, SVC_P25_BASE + 2, true,  [`${H('svcP25A')}=0`, ...txFixed(0x65, '0'), ...renderSvcBusLines()]),
  pressHotspot(15, 'p25Pul', 218, 364, 84,  38, txFixed(0x65, '3')),
  pressHotspot(15, 'p25Clr', 308, 364, 84,  38, txFixed(0x65, '2')),
  pressHotspot(15, 'uPing',  438, 364, 156, 38, txFixed(0x66, '1')),
  pressHotspot(15, 'uRst',   606, 364, 156, 38, txFixed(0x66, '0')),
  pressHotspot(15, 'tabOut',  22,  106, 184, 32, ['page 13']),
  pressHotspot(15, 'tabSens', 214, 106, 184, 32, ['page 14']),
  pressHotspot(15, 'btnStop', 636, 106, 142, 32, buildStopAllLines(renderSvcBusLines)),
  pressHotspot(15, 'btnBack', 636, 64, 140, 30, [...buildStopAllLines(() => []), 'page 1']),
  pressHotspot(15, 'btnHome', 12, 438, 112, 34, [...buildStopAllLines(() => []), 'page 0']),
  pressHotspot(15, 'btnMenu', 134, 438, 112, 34, [...buildStopAllLines(() => []), 'page 1']),
  buildLedTimer(),
  timer('tmClk', 1000, [...clockLines, ...ageTickLines(renderSvcBusLines())]),
  timer('tmUart', 50, buildUartParserLines(renderSvcBusLines()))
];
event(svcBusComps[0], 'codesloadend', ['recmod=1', ...clockLines, ...renderSvcBusLines()]);

// ==================== PAGE 16: WELCOME BRAND SPLASH (pic = 16) ====================
const welcomeComps = [
  pageRoot('welcome'),
  picture(16),
  number('welTick', 0),
  ...uartScratchComponents(),
  timer('tmWel', 250, [
    `welTick.val++`,
    `if(welTick.val>=10)`, `{`, `page 17`, `}`
  ]),
  timer('tmUart', 50, buildUartParserLines([]))
];
event(welcomeComps[0], 'codesloadend', [
  'recmod=1',
  'welTick.val=0'
]);

// ==================== PAGE 17: STARTUP HARDWARE SELF-CHECK (pic = 17) ====================
const startupItems = [
  ['Temperature Sensors', 'Checking Temperature Sensors...'],
  ['Board Temp Sensor',   'Checking Board Temp Sensor...'],
  ['Water Level Sensor',  'Checking Water Level Sensor...'],
  ['Current Sensor',      'Checking Current Sensor...'],
  ['Memory (EEPROM)',     'Checking Memory...'],
  ['Safety Guard',        'Checking Safety Guard...'],
  ['Cooling Fan',         'Checking Cooling Fan...'],
  ['Pump 1',              'Checking Pump 1...'],
  ['Pump 2',              'Checking Pump 2...'],
  ['Pump 3',              'Checking Pump 3...'],
  ['Pump 4',              'Checking Pump 4...'],
  ['Pump 5',              'Checking Pump 5...'],
  ['Heater',              'Checking Heater...'],
  ['Communication Bus',   'Checking Communication Bus...']
];

function renderStartupLines() {
  const lines = [
    `nTmp.val=bootStep.val*100`,
    `bootPctV.val=nTmp.val/14`,
    `if(bootStep.val>=14)`, `{`, `bootPctV.val=100`, `}`,
    `cov bootPctV.val,tmpTime.txt,0`,
    `bootPct.txt=tmpTime.txt`,
    `bootPct.txt+="%"`,
    `if(userScroll.val==0)`, `{`,
    `scrollTop.val=0`,
    `if(bootStep.val>5)`, `{`, `scrollTop.val=bootStep.val-5`, `}`,
    `if(scrollTop.val>7)`, `{`, `scrollTop.val=7`, `}`,
    `}`,
    // Vertical scrollbar track + thumb (well 729,123,22,200; thumb h=100)
    `fill 729,123,22,200,${COL_WELL_OFF}`,
    `nTmp.val=scrollTop.val*100`,
    `nTmp.val=nTmp.val/7`,
    `nTmp.val+=123`,
    `fill 729,nTmp.val,22,100,${COL_SUB}`,
    // Scroll range indicator ("Items A-B / 14")
    `nMin.val=scrollTop.val+1`,
    `nSec.val=scrollTop.val+7`,
    `scrollInfo.txt="Items "`,
    `cov nMin.val,tmpTime.txt,0`, `scrollInfo.txt+=tmpTime.txt`,
    `scrollInfo.txt+="-"`,
    `cov nSec.val,tmpTime.txt,0`, `scrollInfo.txt+=tmpTime.txt`,
    `scrollInfo.txt+=" / 14"`,
    // Active / completion status line
    `bootMsg.txt="Hardware check complete"`,
    `if(bootStep.val>=14&&${H('bootLive')}==1)`, `{`,
    `if(${H('bootFail')}==0)`, `{`, `bootMsg.txt="All 14 hardware checks PASSED"`, `}else`, `{`,
    `bootMsg.txt="Hardware fault detected (check list)"`,
    `nTmp.val=${H('bootFail')}/128`,
    `nTmp.val=nTmp.val%32`,
    `if(nTmp.val>0)`, `{`,
    `bootMsg.txt="Pump FAULT:"`,
    `nMin.val=nTmp.val%2`, `if(nMin.val==1)`, `{`, `bootMsg.txt+=" P1"`, `}`,
    `nMin.val=nTmp.val/2`, `nMin.val=nMin.val%2`, `if(nMin.val==1)`, `{`, `bootMsg.txt+=" P2"`, `}`,
    `nMin.val=nTmp.val/4`, `nMin.val=nMin.val%2`, `if(nMin.val==1)`, `{`, `bootMsg.txt+=" P3"`, `}`,
    `nMin.val=nTmp.val/8`, `nMin.val=nMin.val%2`, `if(nMin.val==1)`, `{`, `bootMsg.txt+=" P4"`, `}`,
    `nMin.val=nTmp.val/16`, `nMin.val=nMin.val%2`, `if(nMin.val==1)`, `{`, `bootMsg.txt+=" P5"`, `}`,
    `}`,
    `}`,
    `}`,
    `if(${H('bootLive')}==0)`, `{`,
    `bootMsg.txt="Waiting for self-test..."`,
    `}`
  ];
  startupItems.forEach(([, msg], idx) => {
    lines.push(`if(${H('bootLive')}==1&&bootStep.val==${idx})`, `{`, `bootMsg.txt="${msg}"`, `}`);
  });

  // Loading progress bar inside track well (x: 49, y: 438, w: 576, h: 12)
  lines.push(
    `fill 49,438,576,12,${COL_WELL_OFF}`,
    `nTmp.val=bootPctV.val*576`,
    `nTmp.val=nTmp.val/100`,
    `if(nTmp.val>576)`, `{`, `nTmp.val=576`, `}`,
    `if(nTmp.val>0)`, `{`,
    `if(bootStep.val<14)`, `{`, `fill 49,438,nTmp.val,12,${COL_BLUE}`, `}`,
    `if(bootStep.val>=14&&${H('bootFail')}==0)`, `{`, `fill 49,438,nTmp.val,12,${COL_GREEN}`, `}`,
    `if(bootStep.val>=14&&${H('bootFail')}>0)`, `{`, `fill 49,438,nTmp.val,12,${COL_YELLOW}`, `}`,
    `}`
  );

  // PC-installer 7-slot scrollable viewport rendering items scrollTop..(scrollTop+6)
  for (let slot = 0; slot < 7; slot++) {
    lines.push(`nItem.val=scrollTop.val+${slot}`, `nBit.val=1`);
    startupItems.forEach(([title], idx) => {
      lines.push(
        `if(nItem.val==${idx})`, `{`,
        `rowT${slot}.txt="${title}"`,
        `nBit.val=${1 << idx}`,
        `}`
      );
    });
    lines.push(
      `rowS${slot}.txt="WAITING"`,
      `rowS${slot}.pco=${COL_SUB}`,
      `chkI${slot}.pic=${CHK_BASE}`,
      `if(${H('bootLive')}==1)`, `{`,
      `if(bootStep.val>nItem.val)`, `{`,
      `nMin.val=${H('bootPass')}/nBit.val`, `nMin.val=nMin.val%2`,
      `nSec.val=${H('bootFail')}/nBit.val`, `nSec.val=nSec.val%2`,
      `chkI${slot}.pic=${CHK_BASE + 4}`,
      `rowS${slot}.txt="WARN"`,
      `rowS${slot}.pco=${COL_YELLOW}`,
      `if(nMin.val==1)`, `{`,
      `chkI${slot}.pic=${CHK_BASE + 2}`,
      `rowS${slot}.txt="PASS"`,
      `rowS${slot}.pco=${COL_GREEN}`,
      `}`,
      `if(nSec.val==1)`, `{`,
      `chkI${slot}.pic=${CHK_BASE + 3}`,
      `rowS${slot}.txt="FAIL"`,
      `rowS${slot}.pco=${COL_RED}`,
      `}`,
      `}`,
      `if(bootStep.val==nItem.val)`, `{`, `chkI${slot}.pic=${CHK_BASE + 1}`, `rowS${slot}.txt="CHECKING..."`, `rowS${slot}.pco=${COL_BLUE}`, `}`,
      `}`
    );
  }
  return lines;
}

const startupComps = [
  pageRoot('startup'),
  picture(17),
  ...(globalsByPage.startup || []),
  ...Array.from({ length: 7 }, (_, slot) => {
    const ry = 97 + slot * 36;
    return [
      apply(picture(CHK_BASE), {
        objname: `chkI${slot}`, x: 56, y: ry + 9, w: 18, h: 18, endx: 73, endy: ry + 26, vscope: 0
      }),
      apply(text(`rowT${slot}`, 84, ry + 6, 340, 24, '', 17, FONT_18), {
        xcen: 0, pco: COL_DARK, txt_maxl: 32, vscope: 0
      }),
      apply(text(`rowS${slot}`, 430, ry + 6, 280, 24, '', 17, FONT_18), {
        xcen: 2, pco: COL_SUB, txt_maxl: 28, vscope: 0
      })
    ];
  }).flat(),
  apply(text('scrollInfo', 540, 363, 210, 22, 'Items 1-7 / 14', 17, FONT_18), {
    xcen: 2, pco: COL_SUB, txt_maxl: 20, vscope: 0
  }),
  pressHotspot(17, 'btnUp', 726, 92, 28, 26, [
    'userScroll.val=1',
    'if(scrollTop.val>0)', '{', 'scrollTop.val--', '}',
    ...renderStartupLines()
  ]),
  pressHotspot(17, 'btnDn', 726, 328, 28, 26, [
    'userScroll.val=1',
    'if(scrollTop.val<7)', '{', 'scrollTop.val++', '}',
    ...renderStartupLines()
  ]),
  apply(text('bootMsg', 46, 408, 500, 22, 'Initializing hardware self-check...', 17, FONT_18), {
    xcen: 0, pco: COL_DARK, txt_maxl: 48, vscope: 0
  }),
  apply(text('bootPct', 552, 408, 78, 22, '0%', 17, FONT_18), {
    xcen: 2, pco: COL_BLUE, txt_maxl: 8, vscope: 0
  }),
  pressHotspot(17, 'btnSkip', 656, 404, 112, 58, ['page 0']),
  number('bootStep', 0), number('bootTick', 0), number('bootPctV', 0), number('bootDone', 0),
  number('scrollTop', 0), number('userScroll', 0), number('nItem', 0), number('nBit', 1),
  ...uartScratchComponents(),
  timer('tmBoot', 200, [
    `bootTick.val++`,
    `if(${H('bootLive')}==1)`, `{`,
    `if(bootStep.val<${H('bootTarget')})`, `{`, `bootStep.val++`, `}`,
    `if(bootStep.val>=14&&bootDone.val==0)`, `{`, `bootDone.val=1`, `bootTick.val=0`,
    `if(${H('bootFail')}>0)`, `{`, AUDIO_ALARM, `}else`, `{`, AUDIO_READY, `}`, `}`,
    `if(bootDone.val==1&&userScroll.val==0)`, `{`,
    `if(${H('bootFail')}==0&&bootTick.val>=6)`, `{`, `page 0`, `}`,
    `if(${H('bootFail')}>0&&bootTick.val>=16)`, `{`, `page 0`, `}`,
    `}`,
    `}`,
    ...renderStartupLines()
  ]),
  timer('tmUart', 50, buildUartParserLines([]))
];
event(startupComps[0], 'codesloadend', [
  'recmod=1',
  'bootStep.val=0', 'bootTick.val=0', 'bootPctV.val=0', 'bootDone.val=0',
  'scrollTop.val=0', 'userScroll.val=0',
  ...renderStartupLines()
]);

// ==================== PAGE 18: DISINFECTION MODE (pic = 18) ====================
function renderDisinfectLines() {
  return [
    ...renderHeaderLines(),
    `disBath.txt="--"`,
    `if(${H('seenWater')}==1)`, `{`,
    ...formatTenthsLines(H('tempWater'), 'disBath'),
    ...applyTempColorLines('tempWater', 'disBath'),
    `}`,
    `disSp.txt=${HT('cfg1')}`,
    `if(${H('cfgKnown1')}==0)`, `{`, `disSp.txt="65.0"`, `}`,
    `disWater.txt="Water Level: Waiting"`,
    `if(${H('waterLevel')}>=0)`, `{`,
    `cov ${H('waterLevel')},tmpTime.txt,0`,
    `disWater.txt="Water Level: "`,
    `disWater.txt+=tmpTime.txt`,
    `disWater.txt+="/3"`,
    `if(${H('waterLevel')}>=2)`, `{`, `disWater.txt+=" (Ready)"`, `}else`, `{`, `disWater.txt+=" (Too Low)"`, `}`,
    `}`,
    `nMin.val=disGoal.val/60`,
    `cov nMin.val,tmpTime.txt,0`,
    `disHold.txt=tmpTime.txt`,
    `disHold.txt+=" min"`,
    `nMin.val=disElap.val/60`,
    `nSec.val=disElap.val%60`,
    `disTime.txt=""`,
    `if(nMin.val<10)`, `{`, `disTime.txt+="0"`, `}`,
    `cov nMin.val,tmpTime.txt,0`, `disTime.txt+=tmpTime.txt`,
    `disTime.txt+=":"`,
    `if(nSec.val<10)`, `{`, `disTime.txt+="0"`, `}`,
    `cov nSec.val,tmpTime.txt,0`, `disTime.txt+=tmpTime.txt`,
    `fill 48,312,316,14,${COL_WELL_OFF}`,
    `nTmp.val=disElap.val*316`,
    `if(disGoal.val>0)`, `{`, `nTmp.val=nTmp.val/disGoal.val`, `}`,
    `if(nTmp.val>316)`, `{`, `nTmp.val=316`, `}`,
    `if(nTmp.val>0)`, `{`,
    `fill 48,312,nTmp.val,14,${COL_AMBER}`,
    `if(disRun.val==2)`, `{`, `fill 48,312,nTmp.val,14,${COL_GREEN}`, `}`,
    `}`,
    `if(disRun.val==0)`, `{`,
    `disPhase.txt="IDLE - READY"`, `disPhase.pco=${COL_CAP}`,
    `btnDisAct.bco=${COL_AMBER}`, `btnDisAct.txt="Start Disinfection"`,
    `}`,
    `if(disRun.val==1)`, `{`,
    `disPhase.txt="DISINFECTING..."`, `disPhase.pco=${COL_AMBER}`,
    `btnDisAct.bco=${COL_RED}`, `btnDisAct.txt="Stop Disinfection"`,
    `}`,
    `if(disRun.val==2)`, `{`,
    `disPhase.txt="CYCLE COMPLETE"`, `disPhase.pco=${COL_GREEN}`,
    `btnDisAct.bco=${COL_GREEN}`, `btnDisAct.txt="Reset Cycle"`,
    `}`
  ];
}

const disActBtn = apply(text('btnDisAct', 424, 326, 340, 68, 'Start Disinfection', 18, FONT_24), {
  sta: 1, style: 1, borderw: 2, borderc: COL_PRESS_EDGE,
  bco: COL_AMBER, pco: COL_WHITE, xcen: 1, txt_maxl: 28, vscope: 0
});
event(disActBtn, 'codesdown', [AUDIO_TOUCH]);
event(disActBtn, 'codesup', [
  `if(disRun.val==0)`, `{`,
  `disRun.val=1`, `disElap.val=0`,
  `}else`, `{`,
  `disRun.val=0`, `disElap.val=0`,
  `}`,
  ...renderDisinfectLines()
]);

const disinfectComps = [
  pageRoot('disinfect'),
  picture(18),
  ...sharedChromeComponents(18),
  number('disRun', 0), number('disElap', 0), number('disGoal', 900),
  apply(text('disBath', 36, 161, 162, 62, '--', 18, FONT_32), { pco: COL_DARK, vscope: 0 }),
  apply(text('disSp', 214, 161, 162, 62, '65.0', 18, FONT_32), { pco: COL_YELLOW, vscope: 0 }),
  apply(text('disPhase', 44, 244, 324, 18, 'IDLE - READY', 18, FONT_18), { pco: COL_CAP, txt_maxl: 28, vscope: 0 }),
  apply(text('disTime', 44, 262, 324, 46, '00:00', 18, FONT_32), { pco: COL_DARK, vscope: 0 }),
  apply(text('disWater', 44, 354, 324, 36, 'Water Level: Waiting', 18, FONT_18), { pco: COL_DARK, txt_maxl: 36, vscope: 0 }),
  apply(text('disHold', 606, 266, 94, 38, '15 min', 18, FONT_18), { pco: COL_DARK, vscope: 0 }),
  pressHotspot(18, 'disDn', 544, 266, 56, 38, [
    `if(disRun.val==0&&disGoal.val>300)`, `{`, `disGoal.val-=300`, `}`,
    ...renderDisinfectLines()
  ]),
  pressHotspot(18, 'disUp', 706, 266, 58, 38, [
    `if(disRun.val==0&&disGoal.val<3600)`, `{`, `disGoal.val+=300`, `}`,
    ...renderDisinfectLines()
  ]),
  disActBtn,
  pressHotspot(18, 'btnBack', 636, 64, 140, 30, ['page 1']),
  pressHotspot(18, 'btnHome', 12, 438, 112, 34, ['page 0']),
  pressHotspot(18, 'btnMenu', 134, 438, 112, 34, ['page 1']),
  buildLedTimer(),
  timer('tmClk', 1000, [
    ...clockLines,
    `if(disRun.val==1)`, `{`,
    `disElap.val++`,
    `if(disElap.val>=disGoal.val)`, `{`,
    `disElap.val=disGoal.val`,
    `disRun.val=2`,
    AUDIO_READY,
    `}`,
    `}`,
    ...ageTickLines(renderDisinfectLines()),
    ...renderDisinfectLines()
  ]),
  timer('tmUart', 50, buildUartParserLines(renderDisinfectLines()))
];
event(disinfectComps[0], 'codesloadend', ['recmod=1', ...clockLines, ...renderDisinfectLines()]);

// ==================== PAGE 19: BASIC SETTINGS — DISPLAY, SOUND & AUTO-SLEEP (pic = 19) ====================
function renderBasicAvLines() {
  return [
    ...renderHeaderLines(),
    `nTmp.val=dim+5`,
    `nTmp.val=nTmp.val/10`,
    `if(nTmp.val<1)`, `{`, `nTmp.val=1`, `}`,
    `if(nTmp.val>10)`, `{`, `nTmp.val=10`, `}`,
    `dimBar.pic=nTmp.val+${AV_BAR_BASE}`,
    `nTmp.val=volume+5`,
    `nTmp.val=nTmp.val/10`,
    `if(nTmp.val<0)`, `{`, `nTmp.val=0`, `}`,
    `if(nTmp.val>10)`, `{`, `nTmp.val=10`, `}`,
    `volBar.pic=nTmp.val+${AV_BAR_BASE}`,
    `volMute.pic=${AV_MUTE_BASE}`,
    `if(volume==0)`, `{`, `volMute.pic=${AV_MUTE_BASE + 1}`, `}`,
    `nTmp.val=${H('gSleep')}/10000`,
    `nTmp.val=nTmp.val%1000`,
    `if(nTmp.val==0)`, `{`,
    `slpVal.txt="OFF"`,
    `}else`, `{`,
    `cov nTmp.val,tmpTime.txt,0`,
    `slpVal.txt=tmpTime.txt`,
    `slpVal.txt+=" min"`,
    `}`
  ];
}

function buildSliderSegments(prefix, y, targetVar, renderFn) {
  return Array.from({ length: 10 }, (_, idx) => {
    const val = (idx + 1) * 10;
    const x = 278 + idx * 34;
    const clearSaved = targetVar === 'dim' ? [`if(${H('gSleep')}>=10000000)`, `{`, `${H('gSleep')}=${H('gSleep')}%10000000`, `}`] : [];
    const c = hotspot(`${prefix}${idx + 1}`, x, y, 34, 36, [...clearSaved, `${targetVar}=${val}`, ...renderFn()]);
    event(c, 'codesdown', [AUDIO_TOUCH]);
    return c;
  });
}

const volMuteBtn = apply(picture(AV_MUTE_BASE), {
  objname: 'volMute', x: 138, y: 274, w: 66, h: 42, endx: 203, endy: 315, vscope: 0
});
event(volMuteBtn, 'codesdown', [AUDIO_TOUCH]);
event(volMuteBtn, 'codesup', [
  `if(volume>0)`, `{`, `volume=0`, `}else`, `{`, `volume=${DEFAULT_VOLUME}`, `}`,
  ...renderBasicAvLines()
]);

const basicAvComps = [
  pageRoot('basic_av'),
  picture(19),
  ...sharedChromeComponents(19),
  apply(picture(AV_BAR_BASE + 10), { objname: 'dimBar', x: 278, y: 185, w: 340, h: 36, endx: 617, endy: 220, vscope: 0 }),
  apply(picture(AV_BAR_BASE + 10), { objname: 'volBar', x: 278, y: 277, w: 340, h: 36, endx: 617, endy: 312, vscope: 0 }),
  apply(text('slpVal', 284, 372, 328, 30, 'OFF', 19, FONT_24), { xcen: 1, pco: COL_DARK, txt_maxl: 12, vscope: 0 }),
  volMuteBtn,
  ...buildSliderSegments('dS', 185, 'dim', renderBasicAvLines),
  ...buildSliderSegments('vS', 277, 'volume', renderBasicAvLines),
  pressHotspot(19, 'tabDt', 22, 106, 196, 34, ['page 3']),
  pressHotspot(19, 'dimDn', 214, 182, 54, 42, [
    `if(${H('gSleep')}>=10000000)`, `{`, `${H('gSleep')}=${H('gSleep')}%10000000`, `}`,
    `if(dim>10)`, `{`, `dim-=10`, `}`,
    `if(dim<10)`, `{`, `dim=10`, `}`,
    ...renderBasicAvLines()
  ]),
  pressHotspot(19, 'dimUp', 628, 182, 54, 42, [
    `if(${H('gSleep')}>=10000000)`, `{`, `${H('gSleep')}=${H('gSleep')}%10000000`, `}`,
    `dim+=10`,
    `if(dim>100)`, `{`, `dim=100`, `}`,
    ...renderBasicAvLines()
  ]),
  pressHotspot(19, 'volDn', 214, 274, 54, 42, [
    `if(volume>=10)`, `{`, `volume-=10`, `}else`, `{`, `volume=0`, `}`,
    ...renderBasicAvLines()
  ]),
  pressHotspot(19, 'volUp', 628, 274, 54, 42, [
    `volume+=10`,
    `if(volume>100)`, `{`, `volume=100`, `}`,
    ...renderBasicAvLines()
  ]),
  pressHotspot(19, 'volTest', 692, 274, 70, 42, [AUDIO_READY, ...renderBasicAvLines()]),
  pressHotspot(19, 'slpDn', 214, 366, 54, 42, [
    `nTmp.val=${H('gSleep')}/10000`,
    `nTmp.val=nTmp.val%1000`,
    `if(nTmp.val>=5)`, `{`, `nTmp.val-=5`, `}else`, `{`, `nTmp.val=0`, `}`,
    `${H('gSleep')}=nTmp.val*10000`,
    ...renderBasicAvLines()
  ]),
  pressHotspot(19, 'slpUp', 628, 366, 54, 42, [
    `nTmp.val=${H('gSleep')}/10000`,
    `nTmp.val=nTmp.val%1000`,
    `nTmp.val+=5`,
    `if(nTmp.val>120)`, `{`, `nTmp.val=120`, `}`,
    `${H('gSleep')}=nTmp.val*10000`,
    ...renderBasicAvLines()
  ]),
  pressHotspot(19, 'btnBack', 636, 64, 140, 30, ['page 1']),
  pressHotspot(19, 'btnHome', 12, 438, 112, 34, ['page 0']),
  buildLedTimer(),
  timer('tmClk', 1000, [...clockLines, ...ageTickLines(renderBasicAvLines())]),
  timer('tmUart', 50, buildUartParserLines(renderBasicAvLines()))
];
event(basicAvComps[0], 'codesloadend', ['recmod=1', ...clockLines, ...renderBasicAvLines()]);

// ==================== PAGE 20: DATA LOGS — ERROR LOG (pic = 20) ====================
function decodeMaskSeverityLines(maskExpr) {
  return [
    `nMin.val=0`,
    `nTmp.val=${maskExpr}/16384`, `nTmp.val=nTmp.val%2`, `if(nTmp.val==1)`, `{`, `nMin.val=1`, `}`, // ADC
    `nTmp.val=${maskExpr}/2048`,  `nTmp.val=nTmp.val%2`, `if(nTmp.val==1)`, `{`, `nMin.val=1`, `}`, // Trip
    `nTmp.val=${maskExpr}/1024`,  `nTmp.val=nTmp.val%2`, `if(nTmp.val==1)`, `{`, `nMin.val=1`, `}`, // WL
    `nTmp.val=${maskExpr}%4`,                            `if(nTmp.val==3)`, `{`, `nMin.val=1`, `}`, // T1+T2
    `nTmp.val=${maskExpr}/32`,    `nTmp.val=nTmp.val%4`, `if(nTmp.val==3)`, `{`, `nMin.val=1`, `}`, // P1+P2
    `nTmp.val=${maskExpr}/128`,   `nTmp.val=nTmp.val%4`, `if(nTmp.val==3)`, `{`, `nMin.val=1`, `}`  // P3+P4
  ];
}

function decodeMaskDescLines(maskExpr, descObj) {
  return [
    `${descObj}.txt=""`,
    `nTmp.val=${maskExpr}/1024`,  `nTmp.val=nTmp.val%2`, `if(nTmp.val==1)`, `{`, `${descObj}.txt+="WL "`, `}`,
    `nTmp.val=${maskExpr}/2048`,  `nTmp.val=nTmp.val%2`, `if(nTmp.val==1)`, `{`, `${descObj}.txt+="Trip "`, `}`,
    `nTmp.val=${maskExpr}/16384`, `nTmp.val=nTmp.val%2`, `if(nTmp.val==1)`, `{`, `${descObj}.txt+="ADC "`, `}`,
    `nTmp.val=${maskExpr}%4`,
    `if(nTmp.val==3)`, `{`, `${descObj}.txt+="T1+T2 "`, `}`,
    `if(nTmp.val==1)`, `{`, `${descObj}.txt+="T1 "`, `}`,
    `if(nTmp.val==2)`, `{`, `${descObj}.txt+="T2 "`, `}`,
    `nTmp.val=${maskExpr}/32`, `nTmp.val=nTmp.val%4`,
    `if(nTmp.val==3)`, `{`, `${descObj}.txt+="P1+P2 "`, `}`,
    `if(nTmp.val==1)`, `{`, `${descObj}.txt+="P1 "`, `}`,
    `if(nTmp.val==2)`, `{`, `${descObj}.txt+="P2 "`, `}`,
    `nTmp.val=${maskExpr}/128`, `nTmp.val=nTmp.val%4`,
    `if(nTmp.val==3)`, `{`, `${descObj}.txt+="P3+P4 "`, `}`,
    `if(nTmp.val==1)`, `{`, `${descObj}.txt+="P3 "`, `}`,
    `if(nTmp.val==2)`, `{`, `${descObj}.txt+="P4 "`, `}`,
    `nTmp.val=${maskExpr}/512`,  `nTmp.val=nTmp.val%2`, `if(nTmp.val==1)`, `{`, `${descObj}.txt+="P5 "`, `}`,
    `nTmp.val=${maskExpr}/4`,    `nTmp.val=nTmp.val%2`, `if(nTmp.val==1)`, `{`, `${descObj}.txt+="T3 "`, `}`,
    `nTmp.val=${maskExpr}/8`,    `nTmp.val=nTmp.val%2`, `if(nTmp.val==1)`, `{`, `${descObj}.txt+="T4 "`, `}`,
    `nTmp.val=${maskExpr}/16`,   `nTmp.val=nTmp.val%2`, `if(nTmp.val==1)`, `{`, `${descObj}.txt+="T5 "`, `}`,
    `nTmp.val=${maskExpr}/4096`, `nTmp.val=nTmp.val%2`, `if(nTmp.val==1)`, `{`, `${descObj}.txt+="Eep "`, `}`,
    `nTmp.val=${maskExpr}/8192`, `nTmp.val=nTmp.val%2`, `if(nTmp.val==1)`, `{`, `${descObj}.txt+="ESP32 "`, `}`
  ];
}

function renderErrLogLines() {
  return [
    ...renderHeaderLines(true),
    ...[0, 1, 2, 3, 4].flatMap(i => [
      `eTime${i}.txt=""`, `eCode${i}.txt=""`, `eDesc${i}.txt=""`
    ]),
    `if(${H('elCnt')}==0)`, `{`,
    `eCount.txt="0 faults"`,
    `eCount.pco=${COL_DARK}`,
    `eDesc0.txt="No errors or warnings recorded."`,
    `eDesc0.pco=${COL_SUB}`,
    `}else`, `{`,
    `cov ${H('elCnt')},tmpTime.txt,0`,
    `eCount.txt=tmpTime.txt`,
    `if(${H('elCnt')}==1)`, `{`, `eCount.txt+=" fault"`, `}else`, `{`, `eCount.txt+=" faults"`, `}`,
    `eCount.pco=${COL_DARK}`,
    `if(${H('gState')}==6||${H('errCode')}>0)`, `{`, `eCount.pco=${COL_YELLOW}`, `}`,
    ...decodeMaskSeverityLines(H('errCode')),
    `if(${H('gState')}==3||nMin.val==1)`, `{`, `eCount.pco=${COL_RED}`, `}`,
    ...[0, 1, 2, 3, 4].flatMap(i => [
      `if(${H('elCnt')}>${i})`, `{`,
      `eTime${i}.txt=${HT('elT' + i)}`,
      `eCode${i}.txt=${HT('elC' + i)}`,
      `eDesc${i}.pco=${COL_DARK}`,
      ...decodeMaskSeverityLines(H('elM' + i)),
      `if(nMin.val==1)`, `{`, `eCode${i}.pco=${COL_RED}`, `}else`, `{`, `eCode${i}.pco=${COL_YELLOW}`, `}`,
      ...decodeMaskDescLines(H('elM' + i), `eDesc${i}`),
      `}`
    ]),
    `}`
  ];
}

const errLogComps = [
  pageRoot('err_log'),
  picture(20),
  ...sharedChromeComponents(20, true),
  ...(globalsByPage.err_log || []),
  apply(text('eCount', 610, 110, 168, 22, '0 faults', 20, FONT_18), { xcen: 2, pco: COL_DARK, vscope: 0 }),
  ...Array.from({ length: 5 }, (_, i) => [
    apply(text(`eTime${i}`, 38,  185 + i * 36, 136, 24, '', 20, FONT_18), { xcen: 0, txt_maxl: 18, pco: COL_DARK, vscope: 0 }),
    apply(text(`eCode${i}`, 186, 185 + i * 36, 94,  24, '', 20, FONT_18), { xcen: 1, txt_maxl: 8,  pco: COL_RED,  vscope: 0 }),
    apply(text(`eDesc${i}`, 294, 185 + i * 36, 464, 24, '', 20, FONT_18), { xcen: 0, txt_maxl: 64, pco: COL_DARK, vscope: 0 })
  ]).flat(),
  pressHotspot(20, 'tabAll',  22,  106, 82,  30, ['sys0=0', 'page 12']),
  pressHotspot(20, 'tabDone', 112, 106, 114, 30, ['sys0=1', 'page 12']),
  pressHotspot(20, 'tabStop', 234, 106, 100, 30, ['sys0=2', 'page 12']),
  pressHotspot(20, 'btnClr',  664, 380, 114, 34, [
    `${H('elCnt')}=0`,
    ...[0, 1, 2, 3, 4].flatMap(i => [
      `${H('elM' + i)}=0`, `${HT('elT' + i)}=""`, `${HT('elC' + i)}=""`
    ]),
    ...renderErrLogLines()
  ]),
  pressHotspot(20, 'btnBack', 636, 64, 140, 30, ['page 0']),
  pressHotspot(20, 'btnHome', 12, 438, 112, 34, ['page 0']),
  pressHotspot(20, 'btnMenu', 134, 438, 112, 34, ['page 1']),
  buildLedTimer(),
  timer('tmClk', 1000, [...clockLines, ...ageTickLines(renderErrLogLines())]),
  timer('tmUart', 50, buildUartParserLines(renderErrLogLines()))
];
event(errLogComps[0], 'codesloadend', ['recmod=1', ...clockLines, ...renderErrLogLines()]);

// ==================== PAGE 21: FULL-SCREEN STANDBY WAKE (pic = 21) ====================
const standbyComps = [
  pageRoot('standby'),
  (() => {
    const bgWake = apply(picture(21), { objname: 'btnWake', vscope: 0 });
    event(bgWake, 'codesdown', [AUDIO_TOUCH]);
    event(bgWake, 'codesup', [
      ...resetIdleLines(),
      ...txFixed(0x60, '0002'),
      'page 0'
    ]);
    return bgWake;
  })(),
  ...uartScratchComponents(),
  timer('tmUart', 50, buildUartParserLines([
    `if(${H('gSleep')}<10000000)`, `{`, `page 0`, `}`
  ]))
];
event(standbyComps[0], 'codesloadend', ['recmod=1']);

// ==================== SERIALIZE & SEAL (22 PAGES + 98 ICON SPRITES) ====================
const pageDefs = [
  ['home', homeComps],
  ['menu', menuComps],
  ['network', netComps],
  ['datetime', dtComps],
  ['cal_oper', calOperComps],
  ['cal_sens', calSensComps],
  ['cal_pid', calPidComps],
  ['cal_edit', calEditComps],
  ['rtc_time', rtcTimeComps],
  ['rtc_date', rtcDateComps],
  ['rtc_key', rtcKeyComps],
  ['info', infoComps],
  ['history', histComps],
  ['svc_out', svcOutComps],
  ['svc_sens', svcSensComps],
  ['svc_bus', svcBusComps],
  ['welcome', welcomeComps],
  ['startup', startupComps],
  ['disinfect', disinfectComps],
  ['basic_av', basicAvComps],
  ['err_log', errLogComps],
  ['standby', standbyComps]
];

const pages = pageDefs.map(([pageName, comps], idx) => {
  if (comps.length > 250) {
    throw new Error(`Page ${idx}:${pageName} exceeds Nextion 250-component limit (${comps.length}/250)`);
  }
  return {
    name: `${idx}.pa`,
    pageName,
    data: page(pageName, comps),
    components: comps.length
  };
});

const screenAssets = pageDefs.map(([pageName], idx) => ({
  picId: idx,
  file: path.join(v2Root, 'hmi/assets', `${pageName}.png`)
}));

const iconFiles = [
  ...[0, 1, 2, 3].map(s => `wifi_${s}.png`),
  'usb_unknown.png', 'usb_0.png', 'usb_1.png', 'usb_2.png',
  'wl_unknown.png', 'wl_0_blue.png', 'wl_1_blue.png', 'wl_2_blue.png', 'wl_3_blue.png',
  'led_dim.png', 'led_green.png', 'led_yellow.png', 'led_red.png',
  'chk_wait.png', 'chk_run.png', 'chk_ok.png', 'chk_err.png', 'chk_warn.png',
  'zone_play_ready.png', 'zone_play_down.png', 'zone_play_locked.png', 'zone_stop_up.png', 'zone_done_up.png',
  'zone_done_sm_up.png', 'zone_done_sm_down.png', 'zone_cont_sm_up.png', 'zone_cont_sm_down.png', 'zone_cont_sm_locked.png',
  'save_up.png', 'save_down.png', 'save_wait.png', 'save_ok.png', 'save_ok_dim.png', 'save_err.png', 'save_err_dim.png',
  'logs_normal.png', 'logs_alert.png', 'logs_active.png', 'logs_active_alert.png',
  ...Array.from({ length: 11 }, (_, i) => `av_bar_${i}.png`),
  'av_mute_off.png', 'av_mute_on.png',
  ...['dl_all', 'dl_done', 'dl_stop'].flatMap(n => [`${n}_off.png`, `${n}_on.png`]),
  ...['svc_p1', 'svc_p2', 'svc_p3', 'svc_p4', 'svc_p5', 'svc_fan', 'svc_drn', 'svc_ledg', 'svc_ledr'].flatMap(n => [`${n}_off.png`, `${n}_on.png`]),
  ...['svc_h_off', 'svc_h_25', 'svc_h_50', 'svc_h_75', 'svc_h_100', 'svc_h_dual'].flatMap(n => [`${n}_off.png`, `${n}_on.png`]),
  'svc_arm_off.png', 'svc_arm_on.png', 'svc_dis_off.png', 'svc_dis_on.png',
  'home_stop_all.png', 'home_wake.png'
];
const iconAssets = iconFiles.map((f, idx) => ({
  picId: WIFI_BASE + idx,
  file: path.join(v2Root, 'hmi/assets/icons', f)
}));
const allAssets = [...screenAssets, ...iconAssets];

const imageEntries = [];
for (const s of allAssets) {
  const pair = hmiImages.encodePair(fs.readFileSync(s.file));
  imageEntries.push({ name: `${s.picId}.is`, data: pair.is }, { name: `${s.picId}.i`, data: pair.i });
}

const originals = entries.filter(e => /^(?:0|3|4)\.zi$/.test(e.name)).map(e => ({
  name: e.name,
  data: Buffer.from(blob(e))
}));
const fontEntries = [18, 24, 32, 72, 88, 48].map((size, i) => ({
  name: `${5 + i}.zi`,
  data: fs.readFileSync(path.join(fontsRef, `SegoeUI${size}.zi`))
}));

const packedAudioDir = path.join(v2Root, 'hmi/assets/audio/packed');
const audioEntries = ['0.wav', '1.wav', '2.wav'].map(name => {
  const diskPath = path.join(packedAudioDir, name);
  if (fs.existsSync(diskPath)) {
    return { name, data: fs.readFileSync(diskPath) };
  }
  const existing = entries.find(e => e.name === name);
  if (!existing) throw new Error(`Missing Nextion-packed audio resource ${name}`);
  return { name, data: Buffer.from(blob(existing)) };
});

const refs = [
  ...Array.from({ length: allAssets.length }, (_, i) => ({ type: 'i', name: `${i}.i` })),
  ...['0.zi', '3.zi', '4.zi', ...fontEntries.map(f => f.name)].map(name => ({ type: 'zi', name })),
  ...audioEntries.map(a => ({ type: 'wav', name: a.name })),
  ...pages.map(p => ({ type: 'pa', name: p.name }))
];

const main = Buffer.alloc(96 + refs.length * 16);
blob(entries.find(e => e.name === 'main.HMI')).copy(main, 0, 0, 96);
main.writeUInt32LE(refs.length, 28);
main.writeUInt32LE(pages.length, 36);
refs.forEach((r, i) => {
  main.write(r.type, 96 + i * 16, 8, 'ascii');
  main.write(r.name, 104 + i * 16, 8, 'ascii');
});
crc.sealManifest(main);

// NEVER write rtc0..rtc6 inside Program.s
const program = Buffer.from(
  `// May Ra Dong v2 - 18 Pages (Radiometer Style + Service Mode + Welcome & Startup)\r\nint sys0=0,sys1=0,sys2=0\r\nbaud=115200\r\ndim=100\r\nvolume=${DEFAULT_VOLUME}\r\nrecmod=1\r\npage 16\r\n`,
  'ascii'
);

const all = [
  { name: 'Program.s', data: program },
  { name: 'main.HMI', data: main },
  ...originals,
  ...fontEntries,
  ...imageEntries,
  ...audioEntries,
  ...pages.map(p => ({ name: p.name, data: p.data }))
];

const prefix = Buffer.from(source.subarray(0, 0x700000));
prefix.fill(0, 0, 0x100000);
prefix.writeUInt32LE(all.length, 0);
let offset = prefix.length;
all.forEach((e, i) => {
  const at = 4 + i * 28;
  prefix.write(e.name, at, 16, 'ascii');
  prefix.writeUInt32LE(offset, at + 16);
  prefix.writeUInt32LE(e.data.length, at + 20);
  prefix[at + 25] = (e.data.length >>> 8) & 255;
  prefix[at + 26] = (e.data.length >>> 16) & 255;
  prefix[at + 27] = (e.data.length >>> 24) & 255;
  offset += e.data.length;
});
crc.sealDirectory(prefix);
prefix.copy(prefix, 0x80000, 0, 4 + all.length * 28 + 4);

const output = Buffer.concat([prefix, ...all.map(e => e.data)]);
const validation = crc.validate(output);
if (!validation.valid) throw new Error('CRC validation failed: ' + JSON.stringify(validation));

let outPath = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(v2Root, 'hmi/build/may_ra_dong_v2.HMI');
let lockedFallback = false;
try {
  fs.writeFileSync(outPath, output);
} catch (err) {
  if ((err.code === 'EBUSY' || err.code === 'EPERM') && !process.argv[2]) {
    outPath = path.join(v2Root, 'hmi/build/may_ra_dong_v2_updated.HMI');
    fs.writeFileSync(outPath, output);
    lockedFallback = true;
  } else {
    throw err;
  }
}
console.log(JSON.stringify({
  target: outPath,
  lockedFallback,
  bytes: output.length,
  audioCount: audioEntries.length,
  pages: pages.map(p => ({ name: p.name, pageName: p.pageName, components: p.components })),
  checksumsValid: validation.valid
}, null, 2));
