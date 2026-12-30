'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const v2Root = path.resolve(__dirname, '../..');
const toolsRef = path.join(v2Root, 'hmi/lib');
const crc = require(path.join(toolsRef, 'hmi-crc.cjs'));
const { readHmi } = require(path.join(toolsRef, 'read-hmi.cjs'));
const proto = require(path.join(toolsRef, 'protocol.js'));
const { createMachine, register } = require(path.join(toolsRef, 'nextion-script-vm.cjs'));

const WIFI_BASE = 22;
const USB_BASE = 26;
const WL_BASE = 30;
const LED_BASE = 35;
const CHK_BASE = 39;
const PLAY_BASE = 44;
const SAVE_BASE = 54;
const LOGS_BASE = 61;
const AV_BAR_BASE = 65;
const AV_MUTE_BASE = 76;
const DL_TAB_BASE = 78;
const SVC_OUT_BASE = 84;
const SVC_HEAT_BASE = 102;
const SVC_P25_BASE = 114;
const HOME_STOP_BASE = 118;

const defaultPrimary = path.join(v2Root, 'hmi/build/may_ra_dong_v2.HMI');
const defaultFallback = path.join(v2Root, 'hmi/build/may_ra_dong_v2_updated.HMI');
const hmiPath = process.argv[2]
  ? path.resolve(process.argv[2])
  : (fs.existsSync(defaultFallback) && fs.statSync(defaultFallback).mtimeMs > (fs.existsSync(defaultPrimary) ? fs.statSync(defaultPrimary).mtimeMs : 0)
      ? defaultFallback
      : defaultPrimary);

const raw = fs.readFileSync(hmiPath);
const crcRes = crc.validate(raw);
assert.equal(crcRes.valid, true, 'HMI CRC validation failed: ' + JSON.stringify(crcRes));

const hmi = readHmi(hmiPath);
assert.equal(hmi.pages.length, 22, 'Expected 22 pages');
for (const p of hmi.pages) {
  assert.ok(p.components.length <= 250, `Page ${p.name} exceeds 250 components (${p.components.length})`);
}
assert.ok(hmi.pages[0].components.length <= 160, `home should stay well below 250 components, got ${hmi.pages[0].components.length}`);
assert.deepEqual(
  hmi.pages.map(p => p.name),
  ['home', 'menu', 'network', 'datetime', 'cal_oper', 'cal_sens', 'cal_pid', 'cal_edit', 'rtc_time', 'rtc_date', 'rtc_key', 'info', 'history', 'svc_out', 'svc_sens', 'svc_bus', 'welcome', 'startup', 'disinfect', 'basic_av', 'err_log', 'standby']
);
for (let pg = 0; pg <= 6; pg++) {
  assert.equal(
    hmi.pages[pg].components.find(c => c.attributes.objname === 'btnBarc'),
    undefined,
    `btnBarc footer button must be removed from page ${pg}`
  );
}

// 1. Audit Program.s (volume=100, NEVER write rtc0..rtc6) and all events for unsafe RTC writes
const programTxt = hmi.program.toString('latin1');
assert.equal(/\brtc[0-6]\s*=/.test(programTxt), false, 'Program.s must NEVER write rtc0..rtc6');
assert.equal(/\bvolume=100\b/.test(programTxt), true, 'Program.s must set default volume=100');
const rawEntries = crc.parseDirectory(raw).filter(e => !e.deleted);
for (const wavName of ['0.wav', '1.wav', '2.wav']) {
  const wavEntry = rawEntries.find(e => e.name === wavName);
  assert.ok(wavEntry, `Missing embedded audio resource ${wavName}`);
  const wavBuf = raw.subarray(wavEntry.offset, wavEntry.offset + wavEntry.size);
  assert.equal(wavBuf.subarray(0, 4).toString('ascii'), 'RIFF', `${wavName} must start with RIFF`);
  assert.equal(wavBuf.subarray(8, 12).toString('ascii'), 'WAVE', `${wavName} must contain WAVE`);
  assert.equal(wavBuf.includes(Buffer.from('hmic', 'ascii')), true, `${wavName} must preserve Nextion hmic chunk`);
}
const mainEntry = rawEntries.find(e => e.name === 'main.HMI');
assert.ok(mainEntry, 'Missing main.HMI manifest entry');
const mainBuf = raw.subarray(mainEntry.offset, mainEntry.offset + mainEntry.size);
const refCount = mainBuf.readUInt32LE(28);
const manifestRefs = Array.from({ length: refCount }, (_, i) => ({
  type: mainBuf.subarray(96 + i * 16, 104 + i * 16).toString('ascii').replace(/\0.*$/s, ''),
  name: mainBuf.subarray(104 + i * 16, 112 + i * 16).toString('ascii').replace(/\0.*$/s, '')
}));
for (const wavName of ['0.wav', '1.wav', '2.wav']) {
  assert.ok(
    manifestRefs.some(r => r.type === 'wav' && r.name === wavName),
    `main.HMI refs must include { type: 'wav', name: '${wavName}' }`
  );
}
const picRefs = manifestRefs.filter(r => r.type === 'i');
assert.equal(picRefs.length, 120, 'Expected exactly 120 pictures (0.i..119.i = 22 screens + 98 sprites)');
const rtcWriters = [];
for (const p of hmi.pages) {
  for (const c of p.components) {
    for (const ev of c.events) {
      if (ev.lines.some(l => /\brtc[0-6]\s*=/.test(l))) {
        rtcWriters.push(`${p.name}.${c.attributes.objname}.${ev.kind}`);
      }
    }
  }
}
assert.deepEqual(rtcWriters.sort(), ['rtc_date.save.codesup', 'rtc_time.save.codesup']);

// 2. Build VM from actual compiled HMI definitions across all pages
const globalDefs = hmi.pages.flatMap(p =>
  p.components
    .filter(c => c.attributes.vscope === 1)
    .map(c => c.attributes.sta === 1
      ? { page: p.name, kind: 'text', name: c.attributes.objname, txt: c.attributes.txt || '', txt_maxl: c.attributes.txt_maxl || 48 }
      : { page: p.name, kind: 'number', name: c.attributes.objname, value: (c.attributes.val || 0) | 0 })
);

const vm = createMachine(globalDefs, {});
vm.context.recmod = 1;
vm.context.sys0 = 0;
vm.context.dim = 100;
vm.context.volume = 100;
vm.context.rtc0 = 2026; vm.context.rtc1 = 11; vm.context.rtc2 = 23;
vm.context.rtc3 = 16; vm.context.rtc4 = 55; vm.context.rtc5 = 0;

function runVm(lines) {
  const logicLines = lines.filter(l => !/^(?:xpic|picq|fill|draw|line|cir|xstr)\s+/.test(String(l).trim()));
  if (logicLines.length) vm.run(logicLines);
}

function bindPage(pageIdx) {
  const p = hmi.pages[pageIdx];
  vm.context.page = pageIdx;
  for (const c of p.components) {
    if (c.index > 0 && c.attributes.vscope !== 1) {
      if (c.attributes.type === 52 && c.attributes.sta === 0) {
        vm.context[c.attributes.objname] = register((c.attributes.val || 0) | 0);
      } else if (c.attributes.type === 116 || (c.attributes.type === 52 && c.attributes.sta === 1)) {
        vm.context[c.attributes.objname] = { txt: c.attributes.txt || '', pco: c.attributes.pco || 0, bco: c.attributes.bco || 0, pic: c.attributes.pic || 0 };
      } else if (c.attributes.pic !== undefined && c.index > 1) {
        vm.context[c.attributes.objname] = { pic: c.attributes.pic || 0 };
      } else if (c.attributes.type === 109 && c.index > 1) {
        vm.context[c.attributes.objname] = { touchEnabled: true };
      }
    }
  }
  const root = p.components[0];
  const load = root.events.find(e => e.kind === 'codesloadend');
  if (load) runVm(load.lines);
}

const findComp = (pageIdx, name) => hmi.pages[pageIdx].components.find(c => c.attributes.objname === name);
const pressDown = (pageIdx, name) => {
  const c = findComp(pageIdx, name);
  assert.ok(c, `Missing component ${name} on page ${pageIdx}`);
  const ev = c.events.find(e => e.kind === 'codesdown');
  assert.ok(ev && ev.lines.length, `Missing codesdown press effect on ${name}`);
  runVm(ev.lines);
};
const clickHotspot = (pageIdx, name) => {
  const c = findComp(pageIdx, name);
  assert.ok(c, `Missing component ${name} on page ${pageIdx}`);
  const ev = c.events.find(e => e.kind === 'codesup') || c.events.find(e => e.kind === 'codesdown');
  assert.ok(ev && ev.lines.length, `Missing click handler on ${name}`);
  runVm(ev.lines);
};
const runTimer = (pageIdx, name) => {
  const c = findComp(pageIdx, name);
  assert.ok(c, `Missing timer ${name} on page ${pageIdx}`);
  const ev = c.events.find(e => e.lines.length > 0);
  assert.ok(ev, `Missing timer event lines on ${name}`);
  runVm(ev.lines);
};

// Page 0: Home shortcuts & icon/UART ingestion
bindPage(0);
assert.equal(findComp(0, 'btnSet'), undefined, 'btnSet (S) must be removed from home');
assert.equal(findComp(0, 'btnStatus'), undefined, 'btnStatus must be removed from home');
assert.equal(findComp(0, 'btnStart'), undefined, 'btnStart must be removed from home');
assert.equal(findComp(0, 'btnInfo'), undefined, 'btnInfo must be removed from home');
assert.equal(findComp(0, 'tempZoneA'), undefined, 'tempZoneA must be removed from home');
assert.equal(findComp(0, 'tempZoneB'), undefined, 'tempZoneB must be removed from home');
assert.ok(findComp(0, 'barA'), 'barA barcode shortcut must exist on home');
assert.ok(findComp(0, 'barB'), 'barB barcode shortcut must exist on home');
assert.ok(findComp(0, 'btnOp'), 'btnOp operator barcode shortcut must exist on home');
assert.ok(findComp(0, 'opTxt'), 'opTxt operator label must exist on home');
assert.ok(findComp(0, 'btnPlayA'), 'btnPlayA must exist on home');
assert.ok(findComp(0, 'btnPlayB'), 'btnPlayB must exist on home');
assert.ok(findComp(0, 'btnDoneA'), 'btnDoneA must exist on home');
assert.ok(findComp(0, 'btnContA'), 'btnContA must exist on home');
assert.ok(findComp(0, 'btnDoneB'), 'btnDoneB must exist on home');
assert.ok(findComp(0, 'btnContB'), 'btnContB must exist on home');
assert.equal(vm.context.btnDoneA.visible, false, 'btnDoneA must start hidden');
assert.equal(vm.context.btnContA.visible, false, 'btnContA must start hidden');
assert.equal(vm.context.btnDoneB.visible, false, 'btnDoneB must start hidden');
assert.equal(vm.context.btnContB.visible, false, 'btnContB must start hidden');
assert.ok(findComp(0, 'btnLogs'), 'btnLogs (Data logs) must exist on header');
assert.ok(findComp(0, 'stLed'), 'stLed status lamp widget must exist next to stDev');
assert.equal(vm.context.stLed.pic, LED_BASE + 3, 'Initial Error state must show red status LED');
assert.equal(vm.context.tempMain.txt, '--');
assert.equal(vm.context.fNet.txt, 'Cloud: Waiting');
assert.equal(vm.context.wifi.pic, WIFI_BASE);
assert.equal(vm.context.usba.pic, USB_BASE);
assert.equal(vm.context.wl.pic, WL_BASE);

// Menu 2x3 must have navNet, navDate, navCal, navSvc, navInfo, navDis (no navHist or navBarc)
assert.ok(findComp(1, 'navInfo'), 'navInfo must exist on 2x3 menu');
assert.ok(findComp(1, 'navDis'), 'navDis must exist on 2x3 menu');
assert.equal(findComp(1, 'navHist'), undefined, 'navHist must not be on menu');
assert.equal(findComp(1, 'navBarc'), undefined, 'navBarc must be replaced on menu');
assert.ok(findComp(1, 'navSvc'), 'navSvc must exist on menu');

vm.push([
  proto.encode(0x31, '0000'),
  proto.encode(0x11, '425'),
  proto.encode(0x12, '368'), // 35..37 -> green
  proto.encode(0x14, '368'),
  proto.encode(0x15, '372'),
  proto.encode(0x1E, '03'),
  proto.encode(0x32, 'E003'),
  proto.encode(0x33, '3'),
  proto.encode(0x1A, '192.168.1.45'),
  proto.encode(0x1B, '255.255.255.0'),
  proto.encode(0x1C, '10.0.0.12'),
  proto.encode(0x1D, '5020'),
  proto.encode(0x20, '13'),
  proto.encode(0x30, '12'),
  proto.encode(0x40, '0370'),
  proto.encode(0x41, '0650'),
  proto.encode(0x42, '0400'),
  proto.encode(0x43, '0420'),
  proto.encode(0x44, '0350'),
  proto.encode(0x45, '0001'),
  proto.encode(0x46, '10025'),
  proto.encode(0x4D, '0050'),
  proto.encode(0x4E, '39605'),
  proto.encode(0x4F, '0000'),
  proto.encode(0x01, 'BAG-A01'.padEnd(32, ' ')),
  proto.encode(0x09, 'BAG-B09'.padEnd(32, ' '))
].join(''));
for (let i = 0; i < 4; i++) runTimer(0, 'tmUart');

assert.equal(vm.context.tempMain.txt, '36.8');
assert.equal(vm.context.spVal.txt, '37.0');
assert.equal(vm.context.bagsA.txt, '1/8');
assert.equal(vm.context.bagsB.txt, '1/8');
assert.equal(findComp(0, 'metrics'), undefined, 'Header metrics (Lv text) must be removed');
assert.equal(findComp(0, 'stZoneA'), undefined, 'stZoneA status line under Start button must be removed');
assert.equal(findComp(0, 'stZoneB'), undefined, 'stZoneB status line under Start button must be removed');
assert.equal(vm.context.stDev.txt, 'READY', 'Header status for W31=0000 must be uppercase READY');
assert.equal(vm.context.wifi.pic, WIFI_BASE + 3, 'Wi-Fi sprite should be Online');
assert.equal(vm.context.usba.pic, USB_BASE + 2, 'USB 1 sprite should be Flash (usb_1)');
assert.equal(vm.context.usbb.pic, USB_BASE + 3, 'USB 2 sprite should be Scanner (usb_2)');
assert.equal(vm.context.wl.pic, WL_BASE + 1 + 3, 'Water level 3 should always use blue lvl 3 sprite');
assert.equal(vm.context.stLed.pic, LED_BASE + 1, 'Ready (W31=0000) must show green status LED');
runTimer(0, 'tmLed');
assert.equal(vm.context.stLed.pic, LED_BASE + 1);
runTimer(0, 'tmLed');
assert.equal(vm.context.stLed.pic, LED_BASE, 'tmLed blink must alternate to dim LED sprite');

// Test independent Zone A & Zone B Play -> Stop -> Done + W67/W17/W18 + >35C lock/unlock + barA/barB
vm.push(proto.encode(0x12, '350')); // 35.0C must lock both Start buttons even when W31==0000
runTimer(0, 'tmUart');
assert.equal(vm.context.btnPlayA.touchEnabled, false, 'btnPlayA must lock at <=35.0C');
assert.equal(vm.context.btnPlayB.touchEnabled, false, 'btnPlayB must lock at <=35.0C');
vm.push(proto.encode(0x12, '351')); // >35.0C unlocks Start
runTimer(0, 'tmUart');
assert.equal(vm.context.btnPlayA.touchEnabled, true, 'btnPlayA must unlock when W31==0000 and temp > 35.0C');
assert.equal(vm.context.btnPlayB.touchEnabled, true, 'btnPlayB must unlock when W31==0000 and temp > 35.0C');
assert.equal(vm.context.btnPlayA.pic, PLAY_BASE, 'btnPlayA must rest at Play Ready sprite');
vm.push(proto.encode(0x12, '368')); // restore 36.8C
runTimer(0, 'tmUart');
pressDown(0, 'btnPlayA');
assert.equal(vm.context.btnPlayA.pic, PLAY_BASE + 1, 'btnPlayA press-down must swap to sunken sprite');
for (const [pg, name] of [[0, 'barA'], [0, 'barB'], [0, 'btnOp'], [0, 'upA'], [0, 'upB'], [0, 'btnSave'], [0, 'btnLogs'], [1, 'navNet'], [4, 'edit0'], [12, 'btnClr']]) {
  const evDown = findComp(pg, name).events.find(e => e.kind === 'codesdown');
  assert.ok(evDown && evDown.lines.length > 0, `Hotspot ${name} on page ${pg} must have sunken codesdown effect`);
}
vm.push(proto.encode(0x31, '0005')); // Warming locks both zones
runTimer(0, 'tmUart');
assert.equal(vm.context.stDev.txt, 'WARM UP', 'Header status for W31=0005 must be WARM UP');
assert.equal(vm.context.btnPlayA.touchEnabled, false, 'btnPlayA must lock when W31==0005 (WARM UP)');
assert.equal(vm.context.btnPlayB.touchEnabled, false, 'btnPlayB must lock when W31==0005 (WARM UP)');
vm.push(proto.encode(0x31, '0001')); // Initializing
runTimer(0, 'tmUart');
assert.equal(vm.context.stDev.txt, 'INITIALIZING', 'Header status for W31=0001 must be INITIALIZING');
vm.push(proto.encode(0x31, '0003')); // Error
runTimer(0, 'tmUart');
assert.equal(vm.context.stDev.txt, 'ERROR', 'Header status for W31=0003 must be ERROR');
vm.push(proto.encode(0x31, '0000')); // Ready unlocks again
runTimer(0, 'tmUart');
assert.equal(vm.context.stDev.txt, 'READY');
assert.equal(vm.context.btnPlayA.touchEnabled, true);
assert.equal(vm.context.btnPlayB.touchEnabled, true);

clickHotspot(0, 'upA'); // Zone A target -> 01:00 (60s)
assert.equal(vm.home.gZoneA.val, 60);
assert.equal(vm.context.capA.txt, 'TIME');
assert.equal(vm.context.tmA.txt, '01:00');
assert.equal(vm.context.tmA.visible, true);
vm.tx.length = 0;
clickHotspot(0, 'btnPlayA'); // Start Zone A -> transmits W67 A1 + W17 A<14B>, resets count-up to 00:00
assert.equal(
  Buffer.from(vm.tx).toString('latin1'),
  proto.encode(0x67, 'A1') + proto.encode(0x17, 'A20261123165500')
);
assert.equal(vm.home.gRunA.val, 1);
assert.equal(vm.home.gElapA.val, 0, 'Start Zone A must reset elapsed count-up to 0');
assert.equal(vm.context.capA.txt, 'TARGET 01:00', 'Running Zone A must display target duration in capA');
assert.equal(vm.context.tmA.txt, '00:00', 'Running Zone A must count up from 00:00');
assert.equal(vm.context.tmA.visible, true, 'Running Zone A must keep tmA visible (no progress fill)');
assert.equal(vm.context.btnPlayA.pic, PLAY_BASE + 3, 'Running Zone A must show Stop sprite');
{
  const tmClkEv = findComp(0, 'tmClk').events.find(e => e.kind === 'codestimer');
  assert.equal(tmClkEv.lines.some(l => l.startsWith('fill 84,306,')), false, 'Green progress fill must be removed');
  assert.equal(tmClkEv.lines.some(l => l.startsWith('xstr 84,324,')), false, 'xstr overlay must be removed');
}
clickHotspot(0, 'upA'); // Adjusting target mid-run updates target immediately without resetting elapsed
assert.equal(vm.home.gZoneA.val, 120);
assert.equal(vm.context.capA.txt, 'TARGET 02:00', 'Mid-run +1m must update TARGET caption to new target');
assert.equal(vm.home.gElapA.val, 0);
clickHotspot(0, 'dnA'); // Back to 01:00 target
assert.equal(vm.home.gZoneA.val, 60);
assert.equal(vm.context.capA.txt, 'TARGET 01:00');
clickHotspot(0, 'dnA'); // Blocked: cannot reduce target to 00:00 (<= elapsed 00:00) while running
assert.equal(vm.home.gZoneA.val, 60, 'dnA while Running must not drop target to <= elapsed');
assert.equal(vm.context.capA.txt, 'TARGET 01:00');
vm.push(proto.encode(0x31, '0002')); // LPC enters RUNNING; Zone B remains unlocked
runTimer(0, 'tmUart');
assert.equal(vm.context.stDev.txt, 'RUNNING', 'Header status for W31=0002 must be RUNNING');
assert.equal(vm.context.btnPlayB.touchEnabled, true, 'Zone B must stay unlocked while LPC is Running');
assert.equal(vm.context.btnPlayB.pic, PLAY_BASE, 'Idle Zone B must keep Play Ready sprite');

vm.home.gZoneB.val = 2; // 2s target on Zone B
vm.tx.length = 0;
clickHotspot(0, 'btnPlayB'); // Start Zone B independently -> transmits W67 B1 + W17 B<14B>
assert.equal(
  Buffer.from(vm.tx).toString('latin1'),
  proto.encode(0x67, 'B1') + proto.encode(0x17, 'B20261123165500')
);
assert.equal(vm.home.gRunB.val, 1);
assert.equal(vm.home.gElapB.val, 0);
assert.equal(vm.context.tmB.txt, '00:00');
assert.equal(vm.context.btnPlayB.pic, PLAY_BASE + 3);

// Tick 1s -> both zones count UP to 00:01 (midpoint on Zone B)
vm.context.rtc5 = 54;
runTimer(0, 'tmClk');
assert.equal(vm.home.gElapA.val, 1, 'Zone A must count up to 1s');
assert.equal(vm.context.tmA.txt, '00:01');
assert.equal(vm.home.gElapB.val, 1, 'Zone B must count up to 1s midpoint');
assert.equal(vm.context.tmB.txt, '00:01');
assert.equal(vm.home.gRunB.val, 1, 'Zone B must remain Running at 1/2s');

// Stop -> Paused (Done left + blue Continue right) -> Continue -> Stop -> Done (resets goal & elapsed to 00:00)
vm.tx.length = 0;
clickHotspot(0, 'btnPlayA'); // Stop -> Paused on Zone A
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x67, 'A0'));
assert.equal(vm.home.gRunA.val, 3);
assert.equal(vm.home.gZoneA.val, 60, 'Stop -> Paused must preserve Zone A target');
assert.equal(vm.home.gElapA.val, 1, 'Stop -> Paused must preserve Zone A elapsed time');
assert.equal(vm.context.tmA.txt, '00:01');
assert.equal(vm.context.btnPlayA.visible, false, 'btnPlayA must hide while Zone A is Paused');
assert.equal(vm.context.btnDoneA.visible, true, 'btnDoneA must show while Zone A is Paused');
assert.equal(vm.context.btnDoneA.pic, PLAY_BASE + 5);
assert.equal(vm.context.btnContA.visible, true, 'btnContA must show while Zone A is Paused');
assert.equal(vm.context.btnContA.pic, PLAY_BASE + 7);
{
  const dA = findComp(0, 'btnDoneA').attributes;
  const cA = findComp(0, 'btnContA').attributes;
  const dB = findComp(0, 'btnDoneB').attributes;
  const cB = findComp(0, 'btnContB').attributes;
  assert.equal(dA.w, 112); assert.equal(dA.h, 112);
  assert.equal(cA.w, 112); assert.equal(cA.h, 112);
  assert.equal(dA.y, 151); assert.equal(cA.y, 151);
  assert.ok(dA.x < cA.x && dA.x === 38 && cA.x === 172, 'Zone A Pause Done (left) & Continue (right) must sit side by side');
  assert.equal(dB.w, 112); assert.equal(dB.h, 112);
  assert.equal(cB.w, 112); assert.equal(cB.h, 112);
  assert.equal(dB.y, 151); assert.equal(cB.y, 151);
  assert.ok(dB.x < cB.x && dB.x === 516 && cB.x === 650, 'Zone B Pause Done (left) & Continue (right) must sit side by side');
}

pressDown(0, 'btnContA');
assert.equal(vm.context.btnContA.pic, PLAY_BASE + 8, 'btnContA press-down must swap to sunken blue Continue sprite');
vm.tx.length = 0;
clickHotspot(0, 'btnContA'); // Continue on Zone A -> sends ONLY W67 A1 (never W17)
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x67, 'A1'));
assert.equal(vm.home.gRunA.val, 1);
assert.equal(vm.home.gZoneA.val, 60);
assert.equal(vm.home.gElapA.val, 1);
assert.equal(vm.context.btnDoneA.visible, false);
assert.equal(vm.context.btnContA.visible, false);
assert.equal(vm.context.btnPlayA.visible, true);
assert.equal(vm.context.btnPlayA.pic, PLAY_BASE + 3);

vm.tx.length = 0;
clickHotspot(0, 'btnPlayA'); // Stop -> Paused again
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x67, 'A0'));
assert.equal(vm.home.gRunA.val, 3);
pressDown(0, 'btnDoneA');
assert.equal(vm.context.btnDoneA.pic, PLAY_BASE + 6, 'btnDoneA press-down must swap to sunken Done sprite');
vm.tx.length = 0;
clickHotspot(0, 'btnDoneA'); // Done on Zone A while Zone B still running -> immediately sends W18 A<14B>S
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x18, 'A20261123165554S'));
assert.equal(vm.home.gRunA.val, 0);
assert.equal(vm.home.gZoneA.val, 0, 'Done on Zone A must reset target to 0');
assert.equal(vm.home.gElapA.val, 0, 'Done on Zone A must reset elapsed to 0');
assert.equal(vm.context.capA.txt, 'TIME', 'Idle Zone A must reset capA to TIME');
assert.equal(vm.context.tmA.txt, '00:00');
assert.equal(vm.context.tmA.visible, true);
assert.equal(vm.context.btnDoneA.visible, false);
assert.equal(vm.context.btnContA.visible, false);
assert.equal(vm.context.btnPlayA.visible, true);

// Tick 1s: Zone B counts up to 00:02 target -> transmits W67 B0 (Pump 3+4 OFF) + Done chime + enters Done
vm.context.rtc5 = 55;
vm.tx.length = 0;
vm.sounds.length = 0;
runTimer(0, 'tmClk');
assert.equal(vm.home.gElapB.val, 2);
assert.equal(vm.context.tmB.txt, '00:02');
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x67, 'B0'));
assert.equal(vm.home.gRunB.val, 2, 'Zone B reaching target must enter Done state');
assert.equal(vm.context.btnPlayB.pic, PLAY_BASE + 4);
assert.ok(vm.sounds.some(s => s.ch === 1 && s.id === 1), 'Zone B reaching target must emit ch1 done chime');
vm.tx.length = 0;
clickHotspot(0, 'btnPlayB'); // Done on Zone B after reaching target -> transmits W18 B<14B>D
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x18, 'B20261123165555D'));
assert.equal(vm.home.gRunB.val, 0);
assert.equal(vm.home.gZoneB.val, 0);
assert.equal(vm.home.gElapB.val, 0);
assert.equal(vm.context.tmB.txt, '00:00');
assert.equal(vm.context.tmB.visible, true);
assert.equal(vm.home.gRun.val, 0);

// Duplicate W31=0002 while already in gState==2 and gRun==0 must NOT falsely resurrect gRunA
vm.push(proto.encode(0x31, '0002'));
runTimer(0, 'tmUart');
assert.equal(vm.home.gRunA.val, 0, 'Duplicate W31=0002 must not restart Zone A');

// Return LPC to Ready 0000 & test mid-run no-timer -> timer snap (02:15 -> TARGET 03:00)
vm.push(proto.encode(0x31, '0000'));
runTimer(0, 'tmUart');
assert.equal(vm.context.bcOpenA.val, 0);
assert.equal(vm.context.bcAHdr.visible, false);
assert.equal(vm.context.btnPlayA.visible, true);

vm.tx.length = 0;
clickHotspot(0, 'btnPlayA'); // Start Zone A with no target (gZoneA=0)
assert.equal(vm.home.gRunA.val, 1);
assert.equal(vm.context.capA.txt, 'ELAPSED');
vm.home.gElapA.val = 135; // 02:15 elapsed
clickHotspot(0, 'upA'); // First +1m tap snaps directly to 03:00 (180s), not 01:00
assert.equal(vm.home.gZoneA.val, 180, 'No-timer -> timer snap at 02:15 must jump to 03:00');
assert.equal(vm.context.capA.txt, 'TARGET 03:00');
assert.equal(vm.home.gElapA.val, 135);
clickHotspot(0, 'upA'); // 03:00 -> 04:00 (240s)
assert.equal(vm.home.gZoneA.val, 240);
clickHotspot(0, 'dnA'); // 04:00 -> 03:00 (180s > 135s allowed)
assert.equal(vm.home.gZoneA.val, 180);
clickHotspot(0, 'dnA'); // Blocked: 02:00 (120s) <= 02:15 (135s)
assert.equal(vm.home.gZoneA.val, 180, 'Target must remain strictly in the future (> elapsed)');
assert.equal(vm.context.capA.txt, 'TARGET 03:00');
clickHotspot(0, 'btnPlayA'); // Stop -> Paused
clickHotspot(0, 'btnDoneA'); // Done -> Idle clean reset
assert.equal(vm.home.gRunA.val, 0);
assert.equal(vm.home.gZoneA.val, 0);
assert.equal(vm.home.gElapA.val, 0);
assert.equal(vm.context.capA.txt, 'TIME');

clickHotspot(0, 'barA'); // 1st tap -> opens Zone A barcode overlay
assert.equal(vm.context.page, 0, 'barA must stay on Home page');
assert.equal(vm.context.bcOpenA.val, 1);
assert.equal(vm.context.bcAHdr.visible, true);
assert.equal(vm.context.bcAHdr.txt, 'ZONE A - SCAN READY');
assert.equal(vm.context.bcA0.visible, true);
assert.equal(vm.context.bcA0.txt, ' 01: BAG-A01');
assert.equal(vm.context.bcA1.txt, ' 02: --');
assert.equal(vm.context.btnPlayA.visible, false, 'PlayA must hide while Zone A barcode list is shown');
assert.equal(vm.context.tmA.visible, false, 'tmA must hide while Zone A barcode list is shown');
assert.equal(vm.context.btnPlayB.visible, true, 'Zone B must stay normal while Zone A shows barcodes');

for (let t = 0; t < 10; t++) runTimer(0, 'tmClk'); // Must NEVER auto-close on timer
assert.equal(vm.context.bcOpenA.val, 1, 'Barcode overlay must stay open without timeout');
assert.equal(vm.context.bcAHdr.visible, true);
assert.equal(vm.context.bcA0.visible, true);

clickHotspot(0, 'barA'); // 2nd tap -> closes Zone A barcode overlay
assert.equal(vm.context.bcOpenA.val, 0);
assert.equal(vm.context.bcAHdr.visible, false);
assert.equal(vm.context.bcA0.visible, false);
assert.equal(vm.context.btnPlayA.visible, true);
assert.equal(vm.context.tmA.visible, true);

// Zone B toggle overlay check + 32-space FC01 clear
clickHotspot(0, 'barB');
assert.equal(vm.context.bcOpenB.val, 1);
assert.equal(vm.context.bcBHdr.txt, 'ZONE B - SCAN READY');
assert.equal(vm.context.bcB0.visible, true);
assert.equal(vm.context.bcB0.txt, ' 09: BAG-B09');
assert.equal(vm.context.btnPlayB.visible, false);
for (let t = 0; t < 10; t++) runTimer(0, 'tmClk');
assert.equal(vm.context.bcOpenB.val, 1, 'Zone B barcode overlay must remain open until tapped again');
clickHotspot(0, 'barB');
assert.equal(vm.context.bcOpenB.val, 0);
assert.equal(vm.context.bcB0.visible, false);
assert.equal(vm.context.btnPlayB.visible, true);

vm.push(proto.encode(0x01, ' '.repeat(32)));
runTimer(0, 'tmUart');
assert.equal(vm.context.bagsA.txt, '0/8', 'Clearing FC01 with 32 spaces must update Zone A count');

// Test Operator ID card & W68 Barcode FSM signaling + exact FC01..10/W16 routing
assert.equal(vm.home.bcTarget.val, 0, 'Initial bcTarget must be 0 (disarmed)');
assert.equal(vm.context.opTxt.txt, 'Operator: --', 'Initial opTxt must show placeholder');
vm.tx.length = 0;
clickHotspot(0, 'btnOp'); // Arm Operator target (3) -> sends W68=3
assert.equal(vm.home.bcTarget.val, 3);
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x68, '3'));
assert.equal(vm.context.opTxt.txt, 'SCAN OPERATOR...');
vm.push(proto.encode(0x16, 'NV-00482'.padEnd(32, ' '))); // W16 updates Operator and disarms
runTimer(0, 'tmUart');
assert.equal(vm.home.bcOp.txt, 'NV-00482');
assert.equal(vm.home.bc0.txt, '', 'W16 must NOT overwrite Zone A slot 0');
assert.equal(vm.home.bcTarget.val, 0, 'W16 Operator scan must auto-disarm bcTarget');
assert.equal(vm.context.opTxt.txt, 'OP: NV-00482');
vm.tx.length = 0;
clickHotspot(0, 'btnOp'); // Toggle arm ON -> W68=3
assert.equal(vm.home.bcTarget.val, 3);
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x68, '3'));
vm.tx.length = 0;
clickHotspot(0, 'btnOp'); // Toggle arm OFF -> W68=0
assert.equal(vm.home.bcTarget.val, 0);
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x68, '0'));
assert.equal(vm.context.opTxt.txt, 'OP: NV-00482');

// Arm Zone A -> sends W68=1; exact FC09 goes to Zone B slot 8 (no dumb-overwrite across zones)
vm.tx.length = 0;
clickHotspot(0, 'barA');
assert.equal(vm.home.bcTarget.val, 1);
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x68, '1'));
assert.equal(vm.context.bcAHdr.txt, 'ZONE A - SCAN READY');
vm.push(proto.encode(0x09, 'EXACT-B09'.padEnd(32, ' ')));
runTimer(0, 'tmUart');
assert.equal(vm.home.bc8.txt, 'EXACT-B09', 'FC09 must always route to Zone B slot 0');
assert.equal(vm.home.bc0.txt, '', 'FC09 must NOT overwrite Zone A slot 0');
vm.tx.length = 0;
clickHotspot(0, 'barA'); // Close Zone A -> disarm + W68=0
assert.equal(vm.home.bcTarget.val, 0);
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x68, '0'));

// Arm Zone B -> sends W68=2; exact FC01 goes to Zone A slot 0
vm.tx.length = 0;
clickHotspot(0, 'barB');
assert.equal(vm.home.bcTarget.val, 2);
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x68, '2'));
assert.equal(vm.context.bcBHdr.txt, 'ZONE B - SCAN READY');
vm.push(proto.encode(0x01, 'EXACT-A01'.padEnd(32, ' ')));
runTimer(0, 'tmUart');
assert.equal(vm.home.bc0.txt, 'EXACT-A01', 'FC01 must always route to Zone A slot 0');
vm.tx.length = 0;
clickHotspot(0, 'barB'); // Close Zone B -> disarm + W68=0
assert.equal(vm.home.bcTarget.val, 0);
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x68, '0'));

// Disarmed FC16 (0x16) direct Operator update
vm.push(proto.encode(0x16, 'OP-DIRECT'.padEnd(32, ' ')));
runTimer(0, 'tmUart');
assert.equal(vm.home.bcOp.txt, 'OP-DIRECT');
assert.equal(vm.context.opTxt.txt, 'OP: OP-DIRECT');

// Reset Zone A/B slots used by test back to empty
vm.push(proto.encode(0x01, ' '.repeat(32)));
runTimer(0, 'tmUart');
vm.push(proto.encode(0x09, ' '.repeat(32)));
runTimer(0, 'tmUart');

// Single-zone Pause + W31=0000 (Standby) + Toggle Barcode overlay while Paused -> Done W18 & timer reset
clickHotspot(0, 'upA'); // Zone A -> 01:00 (60s)
vm.tx.length = 0;
clickHotspot(0, 'btnPlayA'); // Start Zone A
vm.push(proto.encode(0x31, '0002'));
runTimer(0, 'tmUart');
clickHotspot(0, 'btnPlayA'); // Stop -> Paused
assert.equal(vm.home.gRunA.val, 3);
vm.push(proto.encode(0x31, '0000')); // LPC returns to Standby after W67 A0
runTimer(0, 'tmUart');
assert.equal(vm.home.gRunA.val, 3, 'W31=0000 must keep Zone A Paused with Done/Continue visible');
assert.equal(vm.home.gZoneA.val, 60);
assert.equal(vm.context.btnDoneA.visible, true);
assert.equal(vm.context.btnContA.visible, true);
assert.equal(vm.context.btnPlayA.visible, false);

clickHotspot(0, 'barA'); // Toggle open barcode overlay while Paused must hide Done & Continue
assert.equal(vm.context.bcOpenA.val, 1);
assert.equal(vm.context.btnDoneA.visible, false);
assert.equal(vm.context.btnContA.visible, false);
assert.equal(vm.context.btnPlayA.visible, false);
clickHotspot(0, 'barA'); // Toggle close barcode overlay while Paused must restore Done & Continue
assert.equal(vm.context.bcOpenA.val, 0);
assert.equal(vm.context.btnDoneA.visible, true, 'Closing barcode overlay while Paused must restore btnDoneA');
assert.equal(vm.context.btnContA.visible, true, 'Closing barcode overlay while Paused must restore btnContA');
assert.equal(vm.context.btnPlayA.visible, false, 'Closing barcode overlay while Paused must keep btnPlayA hidden');

vm.tx.length = 0;
clickHotspot(0, 'btnDoneA'); // Done on paused Zone A -> transmits W18 A<14B>S and resets gZoneA=0
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x18, 'A20261123165555S'));
assert.equal(vm.home.gRunA.val, 0);
assert.equal(vm.home.gRun.val, 0);
assert.equal(vm.home.gZoneA.val, 0);
assert.equal(vm.context.tmA.txt, '00:00');
assert.equal(vm.context.btnDoneA.visible, false);
assert.equal(vm.context.btnContA.visible, false);
assert.equal(vm.context.btnPlayA.visible, true);

// Test Home Save W40 guard (must adjust SP first) + 2s green tick / red X flash inside btnSave
assert.equal(vm.context.btnSave.pic, SAVE_BASE, 'btnSave must rest at Save Up sprite');
pressDown(0, 'btnSave');
assert.equal(vm.context.btnSave.pic, SAVE_BASE + 1, 'btnSave press-down must swap to sunken sprite');
vm.tx.length = 0;
clickHotspot(0, 'btnSave');
assert.equal(vm.tx.length, 0, 'btnSave must NOT transmit before SP is edited');
assert.equal(vm.pages.cal_oper.cfgResult.val, 4);
assert.equal(vm.home.saveFlashKind.val, 2, 'Unconfirmed/error Save must trigger red X flash');
assert.equal(vm.home.saveFlashSec.val, 2, 'Red X flash duration must be 2 seconds');
assert.equal(vm.context.btnSave.pic, SAVE_BASE + 5, 'btnSave must show red X sprite on error');
runTimer(0, 'tmLed');
assert.equal(vm.context.btnSave.pic, SAVE_BASE + 6, 'tmLed must blink red X to dim sprite');
runTimer(0, 'tmLed');
assert.equal(vm.context.btnSave.pic, SAVE_BASE + 5, 'tmLed must blink red X back to bright sprite');

clickHotspot(0, 'tmpUp'); // 37.0 -> 37.1 clears error flash
assert.equal(vm.home.saveFlashSec.val, 0);
assert.equal(vm.context.btnSave.pic, SAVE_BASE, 'Adjusting SP must restore btnSave to normal Save sprite');
assert.equal(vm.context.spVal.txt, '37.1');
assert.equal(vm.context.tempMain.txt, '36.8', 'Editing SP must NOT overwrite read-only Bath Temp W12');
clickHotspot(0, 'btnSave');
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x40, '0371'));
assert.equal(vm.context.btnSave.pic, SAVE_BASE + 2, 'Pending W40 save must show waiting sprite');
vm.push(proto.encode(0x40, '0371'));
runTimer(0, 'tmUart');
assert.equal(vm.pages.cal_oper.cfgPending.val, 0);
assert.equal(vm.pages.cal_oper.cfgResult.val, 1);
assert.equal(vm.home.saveFlashKind.val, 1, 'Confirmed W40 must trigger green tick flash');
assert.equal(vm.home.saveFlashSec.val, 2, 'Green tick flash duration must be 2 seconds');
assert.equal(vm.context.btnSave.pic, SAVE_BASE + 3, 'Confirmed W40 must show green tick sprite');
runTimer(0, 'tmLed');
assert.equal(vm.context.btnSave.pic, SAVE_BASE + 4, 'tmLed must blink green tick to dim sprite');
for (let k = 0; k < 2; k++) {
  vm.context.rtc5 = (vm.context.rtc5 + 1) % 60;
  runTimer(0, 'tmClk');
}
assert.equal(vm.home.saveFlashSec.val, 0, 'Green tick flash must expire after 2s');
assert.equal(vm.home.saveFlashKind.val, 0);
assert.equal(vm.context.btnSave.pic, SAVE_BASE, 'btnSave must return to normal Save sprite after 2s');

// Test unconfirmed W40 (3s timeout) -> 2s red X flash -> return to normal Save sprite
clickHotspot(0, 'tmpUp'); // 37.1 -> 37.2
vm.tx.length = 0;
clickHotspot(0, 'btnSave');
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x40, '0372'));
assert.equal(vm.context.btnSave.pic, SAVE_BASE + 2);
for (let k = 0; k < 3; k++) {
  vm.context.rtc5 = (vm.context.rtc5 + 1) % 60;
  runTimer(0, 'tmClk');
}
assert.equal(vm.pages.cal_oper.cfgPending.val, 0);
assert.equal(vm.pages.cal_oper.cfgResult.val, 2, 'No readback for 3s must set cfgResult=2');
assert.equal(vm.home.saveFlashKind.val, 2, 'W40 timeout must trigger red X flash');
assert.equal(vm.home.saveFlashSec.val, 2);
assert.equal(vm.context.btnSave.pic, SAVE_BASE + 5);
runTimer(0, 'tmLed');
assert.equal(vm.context.btnSave.pic, SAVE_BASE + 6);
for (let k = 0; k < 2; k++) {
  vm.context.rtc5 = (vm.context.rtc5 + 1) % 60;
  runTimer(0, 'tmClk');
}
assert.equal(vm.home.saveFlashSec.val, 0);
assert.equal(vm.context.btnSave.pic, SAVE_BASE, 'btnSave must return to normal Save sprite after 2s red X flash');

// Info page (11) live diagnostics (Board temp only; no Error/Mask rows)
bindPage(11);
assert.equal(vm.context.infBoard.txt, '42.5 C');
assert.equal(findComp(11, 'infErr'), undefined, 'infErr must be removed from info page');
assert.equal(findComp(11, 'infMask'), undefined, 'infMask must be removed from info page');
assert.equal(vm.home.errHex.txt, 'E003');
assert.equal(vm.home.rxMask.val, 3);

// Test Water Level red >40C sprite (W12 = 415 -> 41.5C)
vm.push(proto.encode(0x12, '415'));
runTimer(11, 'tmUart');
assert.equal(vm.context.wl.pic, WL_BASE + 1 + 3, 'Water level 3 should always use blue lvl 3 sprite regardless of temp');

// Test Menu -> Network + telemetry persistence across >8s without timeout reset
bindPage(1);
clickHotspot(1, 'navNet');
assert.equal(vm.context.page, 2);
bindPage(2);
assert.equal(vm.context.netIp.txt, '192.168.1.45');
assert.equal(vm.context.stWifi.txt, 'Connected');
assert.equal(vm.context.stTcp.txt, 'Connected');
assert.equal(vm.context.stCld.txt, 'Online');

for (let s = 1; s <= 15; s++) {
  vm.context.rtc5 = s;
  runTimer(2, 'tmClk');
}
assert.equal(vm.context.stWifi.txt, 'Connected', 'Received W20 must persist without timeout');
assert.equal(vm.context.stTcp.txt, 'Connected', 'Received W20 must persist without timeout');
assert.equal(vm.context.stCld.txt, 'Online', 'Received W20 must persist without timeout');
assert.equal(vm.context.fNet.txt, 'Cloud: Online');
assert.equal(vm.context.wifi.pic, WIFI_BASE + 3, 'Wi-Fi sprite must persist without timeout');
assert.equal(vm.context.usba.pic, USB_BASE + 2, 'USB 1 sprite must persist without timeout');
assert.equal(vm.context.usbb.pic, USB_BASE + 3, 'USB 2 sprite must persist without timeout');
assert.equal(vm.context.wl.pic, WL_BASE + 1 + 3, 'Water Level sprite must persist without timeout');

// Confirm home & info telemetry persist after 15s and updating one FC preserves all others
bindPage(0);
assert.equal(vm.context.tempMain.txt, '41.5');
assert.equal(vm.home.tempZoneAVal.val, 368);
assert.equal(vm.home.tempZoneBVal.val, 372);
vm.push(proto.encode(0x14, '380'));
runTimer(0, 'tmUart');
assert.equal(vm.home.tempZoneAVal.val, 380, 'Updating W14 must update Zone A cache');
assert.equal(vm.context.tempMain.txt, '41.5', 'Updating W14 must preserve Bath Temp W12');
assert.equal(vm.home.tempZoneBVal.val, 372, 'Updating W14 must preserve Zone B W15');

bindPage(11);
assert.equal(vm.context.infBoard.txt, '42.5 C', 'Info board temp W11 must persist without timeout');

// Test Calibration pages (4, 5, 6, 7) including W43=Max / W44=Min and Save+readback on W41
bindPage(4);
assert.equal(vm.context.v3.txt, '35.0', 'Tile 3 must display W44 Minimum');
assert.equal(vm.context.v4.txt, '42.0', 'Tile 4 must display W43 Maximum');

clickHotspot(4, 'edit1');
assert.equal(vm.context.page, 7);
bindPage(7);
vm.tx.length = 0;
clickHotspot(7, 'clear');
clickHotspot(7, 'key5'); // 6
clickHotspot(7, 'key7'); // 8
clickHotspot(7, 'key11'); // .
clickHotspot(7, 'key4'); // 5
clickHotspot(7, 'send');
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x41, '0685'));
vm.push(proto.encode(0x41, '0685'));
runTimer(7, 'tmUart');
assert.equal(vm.pages.cal_oper.cfgPending.val, 0);
assert.equal(vm.pages.cal_oper.cfgResult.val, 1);
assert.equal(vm.context.confirmed.txt, '68.5');

bindPage(5);
assert.equal(vm.context.s1Off.txt, '0.1');
assert.equal(vm.context.s1R.txt, '1002.5');
bindPage(6);
assert.equal(vm.context.pidKp.txt, '0.50');
assert.equal(vm.context.pidTi.txt, '3960.5');
assert.equal(vm.context.pidTd.txt, '0.0');

// Test RTC editor + val0 tap to keypad (no overlapping tap0..tap2) + leap-year validation
bindPage(3);
clickHotspot(3, 'edDate');
assert.equal(vm.context.page, 9);
bindPage(9);
assert.equal(findComp(8, 'tap0'), undefined, 'tap0 must be removed from rtc_time to prevent overlap');
assert.equal(findComp(9, 'tap0'), undefined, 'tap0 must be removed from rtc_date to prevent overlap');
pressDown(9, 'val0');
clickHotspot(9, 'val0');
assert.equal(vm.context.page, 10, 'Tapping val0 directly must open rtc_key');
assert.equal(vm.pages.datetime.edSel.val, 0);
bindPage(9);
// Date wrap-around (Year 2099<->2000, Month 12<->1, Day 1<->maxDay) + day clamp on month change
vm.pages.datetime.edYear.val = 2099; vm.pages.datetime.edMonth.val = 12; vm.pages.datetime.edDay.val = 31;
clickHotspot(9, 'up1');
assert.equal(vm.pages.datetime.edMonth.val, 1, 'Month 12 + 1 must wrap to 1');
clickHotspot(9, 'dn1');
assert.equal(vm.pages.datetime.edMonth.val, 12, 'Month 1 - 1 must wrap to 12');
clickHotspot(9, 'up0');
assert.equal(vm.pages.datetime.edYear.val, 2000, 'Year 2099 + 1 must wrap to 2000');
clickHotspot(9, 'dn0');
assert.equal(vm.pages.datetime.edYear.val, 2099, 'Year 2000 - 1 must wrap to 2099');
vm.pages.datetime.edYear.val = 2025; vm.pages.datetime.edMonth.val = 2; vm.pages.datetime.edDay.val = 28;
clickHotspot(9, 'up2');
assert.equal(vm.pages.datetime.edDay.val, 1, 'Feb 28 (non-leap) + 1 must wrap to 1');
clickHotspot(9, 'dn2');
assert.equal(vm.pages.datetime.edDay.val, 28, 'Feb 1 (non-leap) - 1 must wrap to 28');
vm.pages.datetime.edYear.val = 2024; vm.pages.datetime.edDay.val = 1;
clickHotspot(9, 'dn2');
assert.equal(vm.pages.datetime.edDay.val, 29, 'Feb 1 (leap 2024) - 1 must wrap to 29');
vm.pages.datetime.edYear.val = 2025; vm.pages.datetime.edMonth.val = 1; vm.pages.datetime.edDay.val = 31;
clickHotspot(9, 'up1');
assert.equal(vm.pages.datetime.edMonth.val, 2);
assert.equal(vm.pages.datetime.edDay.val, 28, 'Jan 31 -> Feb must clamp day to 28');

// Time wrap-around (Hour 23<->0, Minute 59<->0, Second 59<->0)
bindPage(8);
vm.pages.datetime.edHour.val = 23; vm.pages.datetime.edMinute.val = 59; vm.pages.datetime.edSecond.val = 59;
clickHotspot(8, 'up0'); assert.equal(vm.pages.datetime.edHour.val, 0, 'Hour 23 + 1 must wrap to 0');
clickHotspot(8, 'dn0'); assert.equal(vm.pages.datetime.edHour.val, 23, 'Hour 0 - 1 must wrap to 23');
clickHotspot(8, 'up1'); assert.equal(vm.pages.datetime.edMinute.val, 0, 'Minute 59 + 1 must wrap to 0');
clickHotspot(8, 'dn1'); assert.equal(vm.pages.datetime.edMinute.val, 59, 'Minute 0 - 1 must wrap to 59');
clickHotspot(8, 'up2'); assert.equal(vm.pages.datetime.edSecond.val, 0, 'Second 59 + 1 must wrap to 0');
clickHotspot(8, 'dn2'); assert.equal(vm.pages.datetime.edSecond.val, 59, 'Second 0 - 1 must wrap to 59');

bindPage(9);
vm.pages.datetime.edYear.val = 2025; vm.pages.datetime.edMonth.val = 2; vm.pages.datetime.edDay.val = 29;
clickHotspot(9, 'save');
assert.equal(vm.context.page, 9);
vm.pages.datetime.edYear.val = 2024;
clickHotspot(9, 'save');
assert.equal(vm.context.page, 3);
assert.equal(vm.context.rtc0, 2024);

// Test Data logs / History auto-recording (W31 Running -> Ready Completed -> Done W18) & STANDBY (0004)
bindPage(0);
vm.push(proto.encode(0x31, '0002') + proto.encode(0x31, '0000'));
runTimer(0, 'tmUart');
assert.equal(vm.home.gRun.val, 2, 'W31 0002->0000 must transition Running -> Done');
assert.equal(vm.context.btnPlayA.pic, PLAY_BASE + 4);
assert.equal(vm.context.btnPlayA.touchEnabled, true, 'Done must stay clickable on READY');
vm.tx.length = 0;
clickHotspot(0, 'btnPlayA');
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x18, 'A20240229165515D'));
assert.equal(vm.home.gRun.val, 0);
assert.equal(vm.context.btnPlayA.pic, PLAY_BASE);
assert.equal(vm.context.btnPlayA.touchEnabled, true, 'After Done on W31==0000 (READY), Play is unlocked');
// Test Home STOP ALL -> W60 0000 -> STANDBY (0004) -> WAKE UP -> W60 0002
assert.equal(vm.context.btnStopAll.pic, HOME_STOP_BASE, 'Ready state must show red STOP ALL button');
vm.tx.length = 0;
clickHotspot(0, 'btnStopAll');
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x60, '0000'), 'STOP ALL must transmit W60=0000');
vm.push(proto.encode(0x31, '0004'));
runTimer(0, 'tmUart');
assert.equal(vm.context.stDev.txt, 'STANDBY', 'W31=0004 must display STANDBY');
assert.equal(vm.context.stLed.pic, LED_BASE, 'W31=0004 must show dim/neutral LED');
assert.equal(vm.context.btnStopAll.pic, HOME_STOP_BASE + 1, 'STANDBY must show green WAKE UP button');
assert.equal(vm.context.btnPlayA.touchEnabled, false, 'STANDBY (0004) must lock Start button');
vm.tx.length = 0;
clickHotspot(0, 'btnStopAll');
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x60, '0002'), 'WAKE UP must transmit W60=0002');
vm.push(proto.encode(0x31, '0000'));
runTimer(0, 'tmUart');
clickHotspot(0, 'btnLogs');
assert.equal(vm.context.page, 12);
bindPage(12);
assert.equal(vm.context.hCount.txt, '3 records');
assert.match(vm.context.log0.txt, /Completed/);
// Test History filter tabs: initially 3 Completed, 0 Stopped
clickHotspot(12, 'fltDone');
assert.equal(vm.context.hFlt.val, 1);
assert.equal(vm.context.fltDone.pic, DL_TAB_BASE + 3);
assert.equal(vm.context.fltAll.pic, DL_TAB_BASE);
assert.equal(vm.context.hCount.txt, '3 records');
assert.match(vm.context.log0.txt, /Completed/);
clickHotspot(12, 'fltStop');
assert.equal(vm.context.hFlt.val, 2);
assert.equal(vm.context.fltStop.pic, DL_TAB_BASE + 5);
assert.equal(vm.context.hCount.txt, '0 records');
assert.match(vm.context.log0.txt, /No runs recorded/);
// Record 1 Stopped run (W31 0002 -> 0003) and re-check both filter tabs
vm.push(proto.encode(0x31, '0002') + proto.encode(0x31, '0003'));
runTimer(12, 'tmUart');
assert.equal(vm.context.hCount.txt, '1 records');
assert.match(vm.context.log0.txt, /Stopped/);
clickHotspot(12, 'fltDone');
assert.equal(vm.context.hCount.txt, '3 records');
assert.match(vm.context.log0.txt, /Completed/);
clickHotspot(12, 'fltAll');
assert.equal(vm.context.hFlt.val, 0);
assert.equal(vm.context.fltAll.pic, DL_TAB_BASE + 1);
assert.equal(vm.context.hCount.txt, '4 records');
vm.push(proto.encode(0x31, '0000'));
runTimer(12, 'tmUart');
// Test Error Log tab (page 20): session-persistent list with timestamps, dedup on repeat W32, & Clear logs
clickHotspot(12, 'tabErr');
assert.equal(vm.context.page, 20, 'tabErr must open err_log (page 20)');
bindPage(20);
// Earlier page 0 test already received W32=E003 -> preserved in session list until Clear
assert.equal(vm.pages.err_log.elCnt.val, 1, 'Earlier W32=E003 must persist in session error log');
assert.equal(vm.context.eCount.txt, '1 fault');
assert.equal(vm.context.eCode0.txt, 'E003');
// Clear session error list & clear active W32
clickHotspot(20, 'btnClr');
vm.push(proto.encode(0x32, '0000'));
runTimer(20, 'tmUart');
assert.equal(vm.pages.err_log.elCnt.val, 0);
assert.equal(vm.context.eCount.txt, '0 faults');
assert.match(vm.context.eDesc0.txt, /No errors or warnings/);
// 1. Fatal bitmask 0400 (WL) + STATE_ERROR at 16:55:10
vm.context.rtc3 = 16; vm.context.rtc4 = 55; vm.context.rtc5 = 10;
vm.push(proto.encode(0x31, '0003') + proto.encode(0x32, '0400'));
runTimer(20, 'tmUart');
assert.equal(vm.context.btnLogs.pic, LOGS_BASE + 3, 'Error state on Data logs page must show active alert badge (!)');
assert.equal(vm.context.eCount.txt, '1 fault');
assert.equal(vm.context.eTime0.txt, '29/02 16:55:10');
assert.equal(vm.context.eCode0.txt, '0400');
assert.match(vm.context.eDesc0.txt, /WL/);
// Repeating the SAME W32=0400 at 16:55:15 must NOT add a duplicate row or overwrite original timestamp
vm.context.rtc5 = 15;
vm.push(proto.encode(0x32, '0400'));
runTimer(20, 'tmUart');
assert.equal(vm.pages.err_log.elCnt.val, 1, 'Duplicate W32 resend must NOT append duplicate log row');
assert.equal(vm.context.eTime0.txt, '29/02 16:55:10', 'Original fault timestamp must stay preserved');
// 2. Redundant pair both set (0003 = T1+T2) at 16:55:20 -> prepended to row 0, pushing 0400 to row 1
vm.context.rtc5 = 20;
vm.push(proto.encode(0x32, '0003'));
runTimer(20, 'tmUart');
assert.equal(vm.pages.err_log.elCnt.val, 2);
assert.equal(vm.context.eCount.txt, '2 faults');
assert.equal(vm.context.eTime0.txt, '29/02 16:55:20');
assert.equal(vm.context.eCode0.txt, '0003');
assert.match(vm.context.eDesc0.txt, /T1\+T2/);
assert.equal(vm.context.eCode1.txt, '0400');
assert.equal(vm.context.eTime1.txt, '29/02 16:55:10');
// 3. Warning state (W31=0006) + non-fatal mask 2010 (ESP32 + T5) at 16:55:30 -> row 0 (amber), pushing 0003->1, 0400->2
vm.context.rtc5 = 30;
vm.push(proto.encode(0x31, '0006') + proto.encode(0x32, '2010'));
runTimer(20, 'tmUart');
assert.equal(vm.context.stDev.txt, 'WARNING', 'Header status for W31=0006 must be WARNING');
assert.equal(vm.context.stLed.pic, LED_BASE + 2, 'Warning (W31=0006) must show yellow/amber status LED');
assert.equal(vm.context.btnLogs.pic, LOGS_BASE + 3, 'Warning state must show active alert badge (!)');
assert.equal(vm.pages.err_log.elCnt.val, 3);
assert.equal(vm.context.eCount.txt, '3 faults');
assert.equal(vm.context.eTime0.txt, '29/02 16:55:30');
assert.equal(vm.context.eCode0.txt, '2010');
assert.match(vm.context.eDesc0.txt, /T5/);
assert.match(vm.context.eDesc0.txt, /ESP32/);
assert.equal(vm.context.eCode1.txt, '0003');
assert.equal(vm.context.eCode2.txt, '0400');
// Verify WARNING allows Start on home when bath temp > 35.0C
clickHotspot(20, 'btnHome');
bindPage(0);
vm.push(proto.encode(0x12, '370'));
runTimer(0, 'tmUart');
assert.equal(vm.context.stDev.txt, 'WARNING');
assert.equal(vm.context.btnPlayA.touchEnabled, true, 'btnPlayA must unlock in WARNING (W31=0006) when temp > 35.0C');
clickHotspot(0, 'btnLogs');
bindPage(12);
clickHotspot(12, 'tabErr');
bindPage(20);
// Clearing active fault on LPC (W31=0000 + W32=0000) clears (!) badge but PRESERVES all 3 session entries!
vm.push(proto.encode(0x31, '0000') + proto.encode(0x32, '0000'));
runTimer(20, 'tmUart');
assert.equal(vm.context.btnLogs.pic, LOGS_BASE + 2, 'Clearing active fault must remove alert badge (!)');
assert.equal(vm.pages.err_log.elCnt.val, 3, 'Session error log must persist after fault clears');
assert.equal(vm.context.eCount.txt, '3 faults');
assert.equal(vm.context.eCode0.txt, '2010');
assert.equal(vm.context.eCode1.txt, '0003');
assert.equal(vm.context.eCode2.txt, '0400');
clickHotspot(20, 'btnClr');
assert.equal(vm.pages.err_log.elCnt.val, 0, 'btnClr must wipe session error log');
assert.equal(vm.context.eCount.txt, '0 faults');
clickHotspot(20, 'tabDone');
assert.equal(vm.context.page, 12);
bindPage(12);
assert.equal(vm.context.hFlt.val, 1, 'err_log tabDone must jump into Completed filter via sys0');
assert.equal(vm.context.fltDone.pic, DL_TAB_BASE + 3);
assert.equal(vm.context.hCount.txt, '3 records');
clickHotspot(12, 'fltAll');
assert.equal(vm.context.btnLogs.pic, LOGS_BASE + 2, 'Clearing ERROR must remove active alert badge (!)');
clickHotspot(12, 'btnClr');
assert.equal(vm.context.hCount.txt, '0 records');
assert.match(vm.context.log0.txt, /No runs recorded/);

// Test Menu 2x3 navigation: Information (11), Disinfection (18), Basic Settings (3 <-> 19)
bindPage(1);
clickHotspot(1, 'navInfo');
assert.equal(vm.context.page, 11, 'Menu Information tile must open info (page 11)');
bindPage(1);
clickHotspot(1, 'navDis');
assert.equal(vm.context.page, 18, 'Menu Disinfection tile must open disinfect (page 18)');
bindPage(18);
assert.equal(vm.context.disHold.txt, '15 min');
clickHotspot(18, 'disUp');
assert.equal(vm.context.disHold.txt, '20 min');
clickHotspot(18, 'disDn');
assert.equal(vm.context.disHold.txt, '15 min');
clickHotspot(18, 'btnDisAct');
assert.equal(vm.context.disRun.val, 1);
assert.equal(vm.context.btnDisAct.txt, 'Stop Disinfection');
clickHotspot(18, 'btnDisAct');
assert.equal(vm.context.disRun.val, 0);

bindPage(1);
clickHotspot(1, 'navDate');
assert.equal(vm.context.page, 3, 'Menu Basic Settings tile must open datetime (page 3)');
bindPage(3);
clickHotspot(3, 'tabAv');
assert.equal(vm.context.page, 19, 'tabAv must open basic_av (page 19)');
bindPage(19);
assert.equal(findComp(19, 'dimVal'), undefined, 'dimVal % label must be removed');
assert.equal(findComp(19, 'volVal'), undefined, 'volVal % label must be removed');
assert.equal(vm.context.dimBar.pic, AV_BAR_BASE + 10);
assert.equal(vm.context.volBar.pic, AV_BAR_BASE + 10);
assert.equal(vm.context.volMute.pic, AV_MUTE_BASE);
clickHotspot(19, 'dimDn');
assert.equal(vm.context.dim, 90);
assert.equal(vm.context.dimBar.pic, AV_BAR_BASE + 9);
for (let i = 0; i < 12; i++) clickHotspot(19, 'dimDn');
assert.equal(vm.context.dim, 10, 'dim must clamp at 10%');
assert.equal(vm.context.dimBar.pic, AV_BAR_BASE + 1);
clickHotspot(19, 'dimUp');
assert.equal(vm.context.dim, 20);
assert.equal(vm.context.dimBar.pic, AV_BAR_BASE + 2);
clickHotspot(19, 'dS5');
assert.equal(vm.context.dim, 50);
assert.equal(vm.context.dimBar.pic, AV_BAR_BASE + 5);
clickHotspot(19, 'volMute');
assert.equal(vm.context.volume, 0);
assert.equal(vm.context.volBar.pic, AV_BAR_BASE);
assert.equal(vm.context.volMute.pic, AV_MUTE_BASE + 1);
clickHotspot(19, 'volMute');
assert.equal(vm.context.volume, 100);
assert.equal(vm.context.volBar.pic, AV_BAR_BASE + 10);
assert.equal(vm.context.volMute.pic, AV_MUTE_BASE);
clickHotspot(19, 'vS4');
assert.equal(vm.context.volume, 40);
assert.equal(vm.context.volBar.pic, AV_BAR_BASE + 4);
vm.sounds.length = 0;
clickHotspot(19, 'volTest');
assert.deepEqual(vm.sounds, [{ ch: 1, id: 1, loop: 0 }], 'volTest must emit ready chime');
// Test Auto-Sleep (T1) "- xxx +" stepping, auto-dim on expiry, & dim restore on wake
assert.equal(vm.context.slpVal.txt, 'OFF');
clickHotspot(19, 'slpUp');
assert.equal(vm.context.slpVal.txt, '5 min');
clickHotspot(19, 'slpUp');
clickHotspot(19, 'slpUp');
assert.equal(vm.home.gSleep.val, 150000, '3x slpUp must set Auto-Sleep T1 to 15 min');
assert.equal(vm.context.slpVal.txt, '15 min');
clickHotspot(19, 'slpDn');
assert.equal(vm.context.slpVal.txt, '10 min');
clickHotspot(19, 'slpUp');
assert.equal(vm.context.slpVal.txt, '15 min');
vm.context.dim = 80;
vm.push(proto.encode(0x31, '0000'));
runTimer(19, 'tmUart');
vm.home.gRun.val = 0;
vm.home.gSleep.val = 150000 + 899;
vm.context.rtc5 = (vm.home.rxSecond.val + 1) % 60;
vm.tx.length = 0;
runTimer(19, 'tmClk');
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x60, '0000'), 'Auto-Sleep T1 expiry must send W60=0000');
assert.equal(vm.context.dim, 15, 'Auto-Sleep T1 expiry must dim screen to 15%');
assert.equal(vm.home.gSleep.val, 80150000, 'Auto-Sleep T1 expiry must pack savedDim10=8 and T1=15');
assert.equal(vm.context.page, 21, 'Auto-Sleep T1 expiry must jump to full-screen sleep page 21');
// On sleep page 21: W31=0004 keeps sleep dimmed; full-screen btnWake (800x480) wakes & restores brightness
bindPage(21);
const wakeComp = findComp(21, 'btnWake');
assert.ok(wakeComp && wakeComp.attributes.x === 0 && wakeComp.attributes.y === 0 && wakeComp.attributes.w === 800 && wakeComp.attributes.h === 480, 'btnWake must cover entire 800x480 screen');
vm.push(proto.encode(0x31, '0004'));
runTimer(21, 'tmUart');
assert.equal(vm.context.page, 21, 'W31=0004 must keep device on sleep page 21');
assert.equal(vm.context.dim, 15, 'Dim must remain 15% while sleeping');
vm.tx.length = 0;
pressDown(21, 'btnWake');
clickHotspot(21, 'btnWake');
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x60, '0002'), 'Full-screen tap on sleep must send W60=0002');
assert.equal(vm.context.dim, 80, 'Full-screen tap on sleep must restore saved brightness 80%');
assert.equal(vm.home.gSleep.val, 150000, 'Wake from sleep must preserve Auto-Sleep T1=15 min');
assert.equal(vm.context.page, 0, 'Wake from sleep must return to Home (page 0)');
// Verify incoming fatal ERROR (W31=0003) auto-wakes sleep page 21 back to Home
vm.home.gSleep.val = 80150000;
vm.context.dim = 15;
bindPage(21);
vm.push(proto.encode(0x31, '0003'));
runTimer(21, 'tmUart');
assert.equal(vm.context.dim, 80, 'Fatal ERROR during sleep must restore brightness');
assert.equal(vm.context.page, 0, 'Fatal ERROR during sleep must wake back to Home (page 0)');
bindPage(0);
vm.push(proto.encode(0x31, '0000'));
runTimer(0, 'tmUart');
clickHotspot(0, 'btnMenu');
bindPage(1);
clickHotspot(1, 'navDate');
bindPage(3);
clickHotspot(3, 'tabAv');
bindPage(19);
clickHotspot(19, 'slpDn');
clickHotspot(19, 'slpDn');
clickHotspot(19, 'slpDn');
assert.equal(vm.home.gSleep.val, 0);
assert.equal(vm.context.slpVal.txt, 'OFF');
clickHotspot(19, 'tabDt');
assert.equal(vm.context.page, 3);

// Test Menu -> Service (13..15) and Service Mode RX/TX + W60 0001 / 0000 takeover
bindPage(1);
vm.tx.length = 0;
clickHotspot(1, 'navSvc');
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x60, '0001'), 'Entering Service must transmit W60=0001');
assert.equal(vm.context.page, 13, 'Menu Service tile must open svc_out (page 13)');
bindPage(13);
vm.push([
  proto.encode(0x50, '101001010105001'),
  proto.encode(0x51, '1,368,11429,0'),
  proto.encode(0x52, '1,369,11432,0'),
  proto.encode(0x53, '1,367,11425,0'),
  proto.encode(0x54, '0,0,0,0'),
  proto.encode(0x55, '1,85,170,0,62'),
  proto.encode(0x56, '2,425,12,1'),
  proto.encode(0x57, '3,0,0,0'),
  proto.encode(0x58, '2048,1650'),
  proto.encode(0x59, '1,80,1,1,1,24'),
  proto.encode(0x5A, '1,0,1,1,0,0'),
  proto.encode(0x5B, '128,14,0,1'),
  proto.encode(0x5C, '4,0,0,1')
].join(''));
for (let i = 0; i < 4; i++) runTimer(13, 'tmUart');
assert.equal(vm.context.p1Btn.pic, SVC_OUT_BASE + 1);
assert.equal(vm.context.p2Btn.pic, SVC_OUT_BASE + 2);
assert.equal(vm.context.p3Btn.pic, SVC_OUT_BASE + 5);
assert.equal(vm.context.fanBtn.pic, SVC_OUT_BASE + 11);
assert.equal(vm.context.ledGBtn.pic, SVC_OUT_BASE + 15);
assert.equal(vm.context.h50.pic, SVC_HEAT_BASE + 5);
assert.equal(vm.context.hOff.pic, SVC_HEAT_BASE);
assert.equal(vm.context.hStat.txt, 'Mode: Direct PWM | Duty: 50%');

vm.tx.length = 0;
pressDown(13, 'p2Btn');
clickHotspot(13, 'p2Btn');
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x61, '21'));
assert.equal(vm.context.p2Btn.pic, SVC_OUT_BASE + 3);

vm.tx.length = 0;
clickHotspot(13, 'hDual');
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x62, '20500100000500'));
assert.equal(vm.context.hDual.pic, SVC_HEAT_BASE + 11);
assert.equal(vm.context.h50.pic, SVC_HEAT_BASE + 4);
assert.match(vm.context.hStat.txt, /Dual/);

vm.tx.length = 0;
clickHotspot(13, 'btnStop');
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x60, '0000'));
assert.equal(vm.context.p1Btn.pic, SVC_OUT_BASE);
assert.equal(vm.context.p2Btn.pic, SVC_OUT_BASE + 2);
assert.equal(vm.context.fanBtn.pic, SVC_OUT_BASE + 10);
assert.equal(vm.context.hOff.pic, SVC_HEAT_BASE + 1);
assert.equal(vm.context.hDual.pic, SVC_HEAT_BASE + 10);
assert.equal(vm.context.hStat.txt, 'Mode: OFF | Duty: 0%');

// Test W5D Dual T / Ton RX + hDual + perUp / tonDn / perDn clamp TX
vm.push(proto.encode(0x5D, '0200000800'));
runTimer(13, 'tmUart');
assert.equal(vm.context.perVal.txt, '2000ms');
assert.equal(vm.context.tonVal.txt, '800ms');

vm.tx.length = 0;
clickHotspot(13, 'hDual');
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x62, '20500200000800'));
assert.equal(vm.context.hStat.txt, 'Mode: Dual | 50% | 2000/800ms');

vm.tx.length = 0;
clickHotspot(13, 'perUp');
assert.equal(vm.context.perVal.txt, '2100ms');
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x62, '20500210000800'));

vm.tx.length = 0;
clickHotspot(13, 'tonDn');
assert.equal(vm.context.tonVal.txt, '700ms');
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x62, '20500210000700'));

vm.pages.svc_out.svcHPer.val = 500;
vm.pages.svc_out.svcHTon.val = 500;
vm.tx.length = 0;
clickHotspot(13, 'perDn');
assert.equal(vm.pages.svc_out.svcHPer.val, 400);
assert.equal(vm.pages.svc_out.svcHTon.val, 400);
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x62, '20500040000400'));

vm.tx.length = 0;
clickHotspot(13, 'btnStop');
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x60, '0000'));
assert.equal(vm.context.hStat.txt, 'Mode: OFF | Duty: 0%');

clickHotspot(13, 'tabSens');
assert.equal(vm.context.page, 14);
bindPage(14);
assert.equal(vm.context.pt0.txt, '36.8 C | 1142.9 R | OK');
assert.equal(vm.context.spiVal.txt, 'SPI:OK(55/AA) DRDY:OK 62ms');
assert.equal(vm.context.dsVal.txt, '42.5 C | 12bit | CRC:OK');
assert.equal(vm.context.wlVal.txt, 'Lv 3 [P2.7:0 P2.8:0 P2.9:0]');
assert.equal(vm.context.p130Val.txt, 'ADC:2048 (1650mV / 1.65V)');
assert.equal(findComp(14, 'mDs28'), undefined, 'DS28 mode button must be removed from svc_sens');
assert.equal(findComp(14, 'mAdc'), undefined, 'P1.30 is ADC-only without mode toggle');

clickHotspot(14, 'tabBus');
assert.equal(vm.context.page, 15);
bindPage(15);
assert.equal(vm.context.eepVal.txt, '0x50 ACK | Bus:1/1 | RW:PASS');
assert.equal(vm.context.p25Val.txt, 'ARM Up L:1/1 IRQ:0 OK');
assert.equal(vm.context.p25Arm.pic, SVC_P25_BASE + 1);
assert.equal(vm.context.p25Dis.pic, SVC_P25_BASE + 2);
assert.equal(vm.context.u1Val.txt, 'TX:128 RX:14 ERR:0 OK');
assert.equal(vm.context.u2Val.txt, 'TX:4 RX:0 ERR:0 OK');
vm.tx.length = 0;
clickHotspot(15, 'eepRun');
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x64, '1'));
vm.tx.length = 0;
clickHotspot(15, 'p25Dis');
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x65, '0'));
assert.equal(vm.context.p25Arm.pic, SVC_P25_BASE);
assert.equal(vm.context.p25Dis.pic, SVC_P25_BASE + 3);
vm.tx.length = 0;
clickHotspot(15, 'p25Arm');
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x65, '1'));
assert.equal(vm.context.p25Arm.pic, SVC_P25_BASE + 1);
assert.equal(vm.context.p25Dis.pic, SVC_P25_BASE + 2);
vm.tx.length = 0;
clickHotspot(15, 'p25Clr');
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x65, '2'));
vm.tx.length = 0;
clickHotspot(15, 'uPing');
assert.equal(Buffer.from(vm.tx).toString('latin1'), proto.encode(0x66, '1'));

// Robustness checks: codesloadend recmod=1, garbage + bad-LRC + split-frame recovery, CSV edge cases, W33 mask
for (const pgIdx of [0, 13, 14, 15, 16, 17, 21]) {
  vm.context.recmod = 0;
  bindPage(pgIdx);
  assert.equal(vm.context.recmod, 1, `codesloadend on page ${pgIdx} must set recmod=1`);
}

// Page 16: Welcome Splash (expanded logo + name only, no Skip button, auto-advance to startup page 17)
assert.ok(/\bpage\s+16\b/.test(programTxt), 'Program.s must boot into welcome page 16');
assert.equal(findComp(16, 'btnNext'), undefined, 'Skip button (btnNext) must be removed from welcome page');
bindPage(16);
vm.push(proto.encode(0x5E, '14,100,14079,2304'));
runTimer(16, 'tmUart');
assert.equal(vm.pages.startup.bootLive.val, 1, 'Welcome W5E must mark bootLive=1');
assert.equal(vm.pages.startup.bootTarget.val, 14, 'Welcome W5E must set bootTarget=14');
assert.equal(vm.pages.startup.bootPass.val, 14079, 'Welcome W5E must store 14-bit pass mask');
assert.equal(vm.pages.startup.bootFail.val, 2304, 'Welcome W5E must store Pump 2+5 fail mask');
for (let t = 0; t < 10; t++) runTimer(16, 'tmWel');
assert.equal(vm.context.page, 17, 'Welcome splash must advance to startup page 17 after 2.5s');

// Page 17: Startup Hardware Self-Check (PC-installer 7-row scrollable viewport + 14 checks)
bindPage(17);
assert.equal(vm.context.bootPct.txt, '0%');
assert.equal(vm.context.scrollTop.val, 0, 'Startup must initialize scrollTop=0');
assert.equal(vm.context.rowT0.txt, 'Temperature Sensors');
assert.equal(vm.context.rowS0.txt, 'CHECKING...');
assert.equal(vm.context.rowS6.txt, 'WAITING');
assert.equal(vm.context.scrollInfo.txt, 'Items 1-7 / 14');
assert.equal(vm.context.chkI0.pic, CHK_BASE + 1, 'Slot 0 must start in CHECK sprite');
assert.equal(vm.context.chkI6.pic, CHK_BASE, 'Slot 6 must start in WAIT sprite');
for (let step = 0; step < 14; step++) runTimer(17, 'tmBoot');
assert.equal(vm.context.bootPct.txt, '100%', 'Startup progress must reach 100% after 14 steps');
assert.equal(vm.context.scrollTop.val, 7, 'Viewport must auto-scroll down to items 7..13 (8-14)');
assert.equal(vm.context.scrollInfo.txt, 'Items 8-14 / 14');
assert.equal(vm.context.rowT0.txt, 'Pump 1');
assert.equal(vm.context.chkI0.pic, CHK_BASE + 2, 'Pump 1 must show green checkmark');
assert.equal(vm.context.rowS0.txt, 'PASS');
assert.equal(vm.context.chkI1.pic, CHK_BASE + 3, 'Pump 2 (bit 8) must show red cross');
assert.equal(vm.context.rowS1.txt, 'FAIL');
assert.equal(vm.context.chkI4.pic, CHK_BASE + 3, 'Pump 5 (bit 11) must show red cross');
assert.equal(vm.context.rowS4.txt, 'FAIL');
assert.equal(vm.context.chkI5.pic, CHK_BASE + 2, 'Heater soft check must auto-pass');
assert.equal(vm.context.rowS5.txt, 'PASS');
assert.equal(vm.context.chkI6.pic, CHK_BASE + 2, 'Communication Bus must pass');
assert.equal(vm.context.rowS6.txt, 'PASS');
assert.equal(vm.context.bootMsg.txt, 'Pump FAULT: P2 P5', 'Failed pumps must be reported explicitly');

// Manual PC-installer scrollbar Up/Down must pause auto-exit and shift viewport
clickHotspot(17, 'btnUp');
assert.equal(vm.context.userScroll.val, 1);
assert.equal(vm.context.scrollTop.val, 6);
assert.equal(vm.context.rowT0.txt, 'Cooling Fan');
assert.equal(vm.context.scrollInfo.txt, 'Items 7-13 / 14');
for (let t = 0; t < 20; t++) runTimer(17, 'tmBoot');
assert.equal(vm.context.page, 17, 'Manual scroll must hold on Startup until Enter >');
clickHotspot(17, 'btnDn');
assert.equal(vm.context.scrollTop.val, 7);
assert.equal(vm.context.rowT0.txt, 'Pump 1');

// Clean 14/14 pass must auto-enter Home after hold
vm.push(proto.encode(0x5E, '14,100,16383,0'));
bindPage(17);
runTimer(17, 'tmUart');
for (let step = 0; step < 14; step++) runTimer(17, 'tmBoot');
assert.equal(vm.context.bootMsg.txt, 'All 14 hardware checks PASSED');
for (let t = 0; t < 6; t++) runTimer(17, 'tmBoot');
assert.equal(vm.context.page, 0, 'Startup must auto-enter Home (page 0) after clean pass');

// Without MCU W5E (bootLive=0), Startup must stay waiting at 0% and never auto-pass
vm.pages.startup.bootLive.val = 0;
vm.pages.startup.bootTarget.val = 0;
vm.pages.startup.bootPass.val = 0;
vm.pages.startup.bootFail.val = 0;
bindPage(17);
for (let t = 0; t < 25; t++) runTimer(17, 'tmBoot');
assert.equal(vm.context.page, 17, 'Startup must not auto-exit when MCU W5E is absent');
assert.equal(vm.context.bootStep.val, 0, 'Startup must not auto-advance without W5E');
assert.equal(vm.context.bootPct.txt, '0%', 'Startup progress must stay at 0% without W5E');
assert.equal(vm.context.chkI0.pic, CHK_BASE, 'Items must remain WAIT sprite without W5E');
assert.equal(vm.context.rowS0.txt, 'WAITING');
assert.equal(vm.context.bootMsg.txt, 'Waiting for self-test...');

// Manual btnSkip must immediately jump to Home
bindPage(17);
clickHotspot(17, 'btnSkip');
assert.equal(vm.context.page, 0, 'btnSkip must jump directly to Home');
bindPage(0);

// Invalid IPv4 must be rejected without overwriting existing valid netLocal
vm.push(proto.encode(0x1A, '999.168.1.1') + proto.encode(0x1A, '10.0.0.'));
runTimer(0, 'tmUart');
assert.equal(vm.pages.info.netLocal.txt, '192.168.1.45', 'Invalid IPv4 must not overwrite netLocal');

// Edge cases for W51..W5A CSV formatting (negative temp, 2-digit mV frac, NO ACK, RW:WAIT/FAIL, DIS Dn FLT)
bindPage(14);
const badLrcFrame = ':W510D1,250,10973,000\r\n';
const splitW59 = proto.encode(0x59, '0,80,1,1,0,32');
const halfAt = Math.floor(splitW59.length / 2);
vm.push('NOISE\r\n' + badLrcFrame + splitW59.slice(0, halfAt));
runTimer(14, 'tmUart');
vm.push([
  splitW59.slice(halfAt),
  proto.encode(0x51, '1,-5,9980,0'),
  proto.encode(0x56, '2,-125,12,1'),
  proto.encode(0x58, '1300,1050'),
  proto.encode(0x5A, '0,2,0,1,1,7'),
  proto.encode(0x33, '2')
].join(''));
runTimer(14, 'tmUart');
assert.equal(vm.context.pt0.txt, '-0.5 C | 998.0 R | OK', 'Negative sub-zero W51 temp must format as -0.5');
assert.equal(vm.context.dsVal.txt, '-12.5 C | 12bit | CRC:OK', 'Negative W56 temp must format cleanly');
assert.equal(vm.context.p130Val.txt, 'ADC:1300 (1050mV / 1.05V)', 'W58 mV fraction < 10 must zero-pad to 1.05V');
assert.equal(vm.pages.svc_out.svcEep.txt, 'NO ACK | Bus:1/1 | St:20', 'Split W59 NO ACK must reassemble and format hex status');
assert.equal(vm.pages.svc_out.svcP25.txt, 'DIS Dn L:0/1 IRQ:7 FLT', 'W5A DIS/Dn/FLT edge state must format cleanly');
assert.equal(vm.home.seenMask.val, 1, 'W33 mask must mark seenMask=1');
assert.equal(vm.home.rxMask.val, 2, 'W33 mask payload 2 must update rxMask=2');

// Verify Box Speaker audio triggers (ch0 touch click, ch1 ready/done chime & error alarm)
bindPage(0);
vm.sounds.length = 0;
pressDown(0, 'btnPlayA');
pressDown(0, 'upA');
bindPage(13);
pressDown(13, 'p1Btn');
bindPage(8);
pressDown(8, 'val0');
assert.deepEqual(
  vm.sounds,
  Array.from({ length: 4 }, () => ({ ch: 0, id: 0, loop: 0 })),
  'Pressing PlayA, Hotspot, Service toggle, and RTC val must emit ch0 touch click'
);

bindPage(0);
vm.home.gState.val = 5; // Warming
vm.sounds.length = 0;
vm.push(proto.encode(0x31, '0000')); // Warming -> Ready
runTimer(0, 'tmUart');
assert.deepEqual(vm.sounds, [{ ch: 1, id: 1, loop: 0 }], 'Warming->Ready must emit ch1 ready chime');

vm.sounds.length = 0;
vm.push(proto.encode(0x31, '0004')); // STANDBY must NOT play completion chime
runTimer(0, 'tmUart');
assert.deepEqual(vm.sounds, [], 'Transition to STANDBY (0004) must stay silent');
assert.equal(vm.context.stDev.txt, 'STANDBY');

vm.sounds.length = 0;
vm.push(proto.encode(0x31, '0003')); // Error
runTimer(0, 'tmUart');
assert.deepEqual(vm.sounds, [{ ch: 1, id: 2, loop: 0 }], 'Transition to Error must emit ch1 alarm');
assert.equal(vm.context.btnLogs.pic, LOGS_BASE + 1, 'ERROR state on Home must show Data logs alert badge (!)');

vm.home.gRun.val = 1;
vm.home.gRunA.val = 1;
vm.home.gHadTimerA.val = 1;
vm.home.gZoneA.val = 1;
vm.home.gZoneB.val = 0;
vm.context.rtc5 = (vm.home.rxSecond.val + 1) % 60;
vm.sounds.length = 0;
runTimer(0, 'tmClk');
assert.deepEqual(vm.sounds, [{ ch: 1, id: 1, loop: 0 }], 'Timer reaching 00:00 must emit ch1 done chime');

bindPage(17);
vm.pages.startup.bootLive.val = 1;
vm.pages.startup.bootFail.val = 0;
vm.pages.startup.bootTarget.val = 14;
vm.context.bootStep.val = 14;
vm.context.bootDone.val = 0;
vm.sounds.length = 0;
runTimer(17, 'tmBoot');
assert.deepEqual(vm.sounds, [{ ch: 1, id: 1, loop: 0 }], 'Startup POST pass must emit ch1 ready chime');

vm.pages.startup.bootFail.val = 1;
vm.context.bootDone.val = 0;
vm.sounds.length = 0;
runTimer(17, 'tmBoot');
assert.deepEqual(vm.sounds, [{ ch: 1, id: 2, loop: 0 }], 'Startup POST fault must emit ch1 alarm');

// Verify all HTML presets pass protocol.decode
const htmlTxt = fs.readFileSync(path.join(v2Root, 'html/index.html'), 'utf8');
const presets = [...htmlTxt.matchAll(/data-rx="([^"]+)"/g)].map(m => m[1]);
assert.ok(presets.length >= 26, 'Expected >=26 HTML preset frames');
for (const f of presets) {
  assert.ok(proto.decode(f + '\r\n'), 'Invalid HTML preset frame LRC/syntax: ' + f);
}

console.log(JSON.stringify({
  hmiPath,
  crcValid: crcRes.valid,
  pages: hmi.pages.length,
  rtcWriters,
  presetsVerified: presets.length,
  vmTestsPassed: true
}, null, 2));
