// Protocol-to-DOM regression check. Uses a private CDP browser context on 9227.
// Requires the local preview server on 4173. Does not navigate any existing tab.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const protocol = require('./protocol.js');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const output = path.resolve(__dirname, '../analysis/protocol-integration-qa');

function connect(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url), pending = new Map(), exceptions = [];
    let id = 0;
    socket.addEventListener('error', reject, { once: true });
    socket.addEventListener('message', event => {
      const message = JSON.parse(event.data);
      if (message.method === 'Runtime.exceptionThrown') exceptions.push(message.params.exceptionDetails);
      if (!message.id) return;
      const entry = pending.get(message.id);
      if (!entry) return;
      pending.delete(message.id);
      message.error ? entry.reject(Error(JSON.stringify(message.error))) : entry.resolve(message.result);
    });
    socket.addEventListener('open', () => resolve({ socket, exceptions,
      send(method, params = {}) {
        return new Promise((resolveCommand, rejectCommand) => {
          const key = ++id;
          pending.set(key, { resolve: resolveCommand, reject: rejectCommand });
          socket.send(JSON.stringify({ id: key, method, params }));
        });
      }
    }), { once: true });
  });
}

(async () => {
  fs.mkdirSync(output, { recursive: true });
  const metadata = await fetch('http://127.0.0.1:9227/json/version').then(r => r.json());
  const browser = await connect(metadata.webSocketDebuggerUrl);
  let context, client;
  const checks = [], screenshots = [];
  try {
    context = (await browser.send('Target.createBrowserContext', { disposeOnDetach: true })).browserContextId;
    const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank', browserContextId: context });
    const targets = await fetch('http://127.0.0.1:9227/json/list').then(r => r.json());
    client = await connect(targets.find(target => target.id === targetId).webSocketDebuggerUrl);
    const send = client.send.bind(client);
    const evaluate = async expression => {
      const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails));
      return result.result.value;
    };
    const text = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).textContent`);
    const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
    const submitRaw = raw => evaluate(`(() => {
      document.getElementById('uart-input').value=${JSON.stringify(raw.replace(/\r/g, '\\r').replace(/\n/g, '\\n'))};
      document.getElementById('uart-form').requestSubmit();
    })()`);
    const frames = entries => submitRaw(entries.map(([fc, payload]) => protocol.encode(fc, payload)).join(''));
    const screenshot = async name => {
      await evaluate(`document.getAnimations().filter(a=>a.effect?.target?.classList.contains('device-status-dot')).forEach(a=>{a.pause();a.currentTime=0})`);
      const clip = await evaluate(`(() => {const r=document.querySelector('.display-shell').getBoundingClientRect();return{x:r.x+scrollX,y:r.y+scrollY,width:r.width,height:r.height,scale:800/r.width};})()`);
      const result = await send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: true });
      fs.writeFileSync(path.join(output, name + '.png'), Buffer.from(result.data, 'base64'));
      screenshots.push(name + '.png');
    };
    await send('Runtime.enable');
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 864, height: 820, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: 'http://127.0.0.1:4173/#network' });
    await delay(400);

    assert.equal(await text('#network-local-ip'), '—');
    for (const key of ['wifi', 'tcp', 'cloud']) assert.equal(await text('#network-' + key + '-status'), 'Waiting');
    assert.equal(await text('#water-temperature'), '—');
    assert.equal(await text('#device-status-text'), 'Error');
    checks.push('Private-context cold start shows unknown values and does not invent Ready.');
    await screenshot('01-waiting');
    for(const port of ['native','ch376'])assert.equal(await evaluate(`document.getElementById('usb-${port}').dataset.state`),'unknown');
    await frames([[0x31,'0000']]);
    assert.equal(await text('#device-status-text'), 'Ready', 'Standby FSM alone is sufficient');
    for(let a=0;a<3;a++)for(let b=0;b<3;b++){
      await frames([[0x30,''+a+b]]);
      assert.equal(await evaluate(`document.getElementById('usb-native').dataset.state`),['empty','flash','barcode'][a]);
      assert.equal(await evaluate(`document.getElementById('usb-ch376').dataset.state`),['empty','flash','barcode'][b]);
    }
    await frames([[0x30,'12']]);await screenshot('06-usb-flash-barcode');
    await frames([[0x30,'30']]);assert.equal(await evaluate(`document.getElementById('usb-native').dataset.state`),'flash');
    await frames([[0x30,'00']]);for(const port of ['native','ch376'])assert.equal(await evaluate(`document.getElementById('usb-${port}').dataset.state`),'empty');
    checks.push('Both USB ports switch independently between socket/flash/barcode from all nine FC30 pairs; detach restores sockets and malformed states are ignored.');
    await evaluate(`{const input=document.getElementById('device-status-preview');input.value='ready';input.dispatchEvent(new Event('change'));}`);
    assert.equal(await text('#device-status-text'), 'Ready');
    await frames([[0x32, '0001']]);
    assert.equal(await text('#device-status-text'), 'Ready');
    await frames([[0x32, '0000']]);
    assert.equal(await text('#device-status-text'), 'Ready');
    checks.push('W32 is a readout and cannot override accepted Standby FSM.');

    await frames([[0x1a, '192.168.1.88'], [0x1b, '255.255.255.0'], [0x1c, '192.168.1.100'], [0x1d, '5000'], [0x20, '13'],[0x31,'0000']]);
    for (const [key, value] of [['local-ip','192.168.1.88'],['subnet-mask','255.255.255.0'],['server-ip','192.168.1.100'],['server-port','5000'],['wifi-status','Connected'],['tcp-status','Connected'],['cloud-status','Online']]) {
      assert.equal(await text('#network-' + key), value);
    }
    assert.equal(await text('#device-status-text'), 'Ready');
    checks.push('Validated ESP network frames update IP/mask/server/port without changing device Ready/Error.');
    await frames([[0x31,'0000']]);
    assert.equal(await text('#device-status-text'),'Ready','FSM alone marks Ready before W12');
    await frames([[0x12,'500']]);
    assert.equal(await text('#device-status-text'),'Ready','W12 validity does not gate FSM status');
    await frames([[0x33,'1']]);
    assert.equal(await text('#device-status-text'),'Ready','sensor mask does not gate FSM status');
    await frames([[0x33,'3']]);
    assert.equal(await text('#device-status-text'),'Ready');
    await frames([[0x12,'501']]);
    assert.equal(await text('#device-status-text'),'Ready','W12 over50 is checked by LPC, not the display');
    await frames([[0x31,'0003'],[0x12,'490']]);
    assert.equal(await text('#device-status-text'),'Error','lower temperature must not override latched FSM error');
    await frames([[0x31,'0000']]);
    assert.equal(await text('#device-status-text'),'Ready');
    for(const [fsm,expected]of [['0001','Error'],['0002','Ready'],['0003','Error'],['0004','Ready'],['0000','Ready']]){await frames([[0x31,fsm]]);assert.equal(await text('#device-status-text'),expected);}
    for(const raw of [protocol.encode(0x31,'0005'),protocol.encode(0x31,'0003').replace(/..\r\n$/,'00\r\n')]){await submitRaw(raw);assert.equal(await text('#device-status-text'),'Ready');}
    checks.push('Ready/Error follows only valid W31: Standby/Run/End Ready; Init/Error Error. Missing, hot or invalid board data and invalid W31 frames do not override the last FSM.');
    await screenshot('02-network-online');

    await frames([[0x20, '02']]);
    assert.equal(await text('#network-wifi-status'), 'Connected');
    assert.equal(await text('#network-tcp-status'), 'Disconnected');
    assert.equal(await text('#network-cloud-status'), 'Error');
    await frames([[0x20, '00']]);
    assert.equal(await text('#network-wifi-status'), 'Disconnected');
    assert.equal(await text('#network-cloud-status'), 'Offline');
    await frames([[0x20, '11']]);
    assert.equal(await text('#network-tcp-status'), 'Connected');
    assert.equal(await text('#network-cloud-status'), 'Waiting');
    checks.push('TCP and network/cloud digits retain independent meanings across states.');

    await click('#network-home');
    await click('#open-calib');
    const calibEntries = protocol.keys.map((key, i) => [0x40 + i, String(100 + i).padStart(4, '0')]);
    calibEntries[5] = [0x45, '-012'];
    await frames(calibEntries);
    for (let i = 0; i < protocol.keys.length; i++) {
      assert.equal(await text('#calib-' + protocol.keys[i]), i === 5 ? '-1.2' : ((100 + i) / 10).toFixed(1));
    }
    await click('[data-calib-tab="sensors"]');
    await screenshot('03-calibration-signed');
    checks.push('All 16 calibration FCs map to the correct field, including negative offset and FC43/44 ordering.');

    await click('#calib-home');
    await click('#open-datetime');
    await frames([[0x12, '371'], [0x13, '-1'], [0x31, '0002'], [0x32, '0000']]);
    assert.equal(await text('#water-temperature'), '37.1');
    assert.equal(await text('#device-status-text'), 'Ready');
    const invalid = protocol.encode(0x12, '999').replace(/..\r\n$/, '00\r\n');
    await submitRaw(invalid);
    assert.equal(await text('#water-temperature'), '37.1');
    await frames([[0x32, '0001']]);
    assert.equal(await text('#device-status-text'), 'Ready');
    await frames([[0x32, '0000'], [0x31, '0000']]);
    assert.equal(await text('#device-status-text'), 'Ready');
    for(const value of ['00','01','02','03']){await frames([[0x1e,value]]);assert.equal(await evaluate(`document.getElementById('water-level').dataset.state`),String(Number(value)));}
    await frames([[0x1e,'04'],[0x1e,'1']]);assert.equal(await evaluate(`document.getElementById('water-level').dataset.state`),'3');
    checks.push('W1E level accepts two-digit 00..03 and rejects invalid payloads.');
    checks.push('Frames received on Date & Time update the shared header; bad LRC leaves the last valid temperature intact and W32 does not override W31.');

    const punctuation='  A"\\:W0010/xyz';
    await frames([[0x01,punctuation.padEnd(32)],[0x10,'LAST-SLOT'.padEnd(32)]]);
    await click('#date-home');
    await click('#open-barcode');
    assert.equal(await text('.barcode-slot[data-index="0"] .barcode-slot-value'),punctuation);
    assert.equal(await text('.barcode-slot[data-index="15"] .barcode-slot-value'),'LAST-SLOT');
    assert.equal(await text('#count-a'),'1 / 8');assert.equal(await text('#count-b'),'1 / 8');
    await frames([[0x10,' '.repeat(32)]]);assert.equal(await text('#count-b'),'0 / 8');
    await frames([[0x10,'short']]);assert.equal(await text('#count-b'),'0 / 8');
    await click('[data-page="home"]');
    assert.match(await evaluate(`document.getElementById('wifi-picture').getAttribute('src')`), /wifi-on\.png$/);
    await click('#open-start');
    await evaluate(`{const input=document.getElementById('use-barcodes');input.checked=false;input.dispatchEvent(new Event('change',{bubbles:true}));}`);
    await click('#prepare-next');
    assert.equal(await text('#zone-temp-a'), '—');
    assert.equal(await text('#zone-temp-b'), '—');
    assert.match(await text('#zone-a .zone-name'), /^Zone A/);
    assert.match(await text('#zone-b .zone-name'), /^Zone B/);
    await screenshot('04-monitor-live');
    await click('#zone-a');
    assert.match(await text('#detail-temperature'), /^— °C/);
    checks.push('Monitor restores Zone A/B labels and independent unknown values: W12 tank and ignored W13 cannot become Zone A/B data.');
    const fullBarcode='0123456789ABCDEF0123456789ABCDEF';
    await frames([[0x01,fullBarcode]]);
    assert.equal(await text('#detail-barcodes .detail-barcode-row:first-child span:last-child'),fullBarcode);
    checks.push('All 16 UART barcode slots stay live across RTC, barcode and running details; 32-byte punctuation is literal, short frames are ignored and spaces clear a slot.');
    await frames([[0x12, '362']]);
    assert.match(await text('#detail-temperature'), /^— °C/);
    await click('#detail-return-now');
    assert.equal(await text('#zone-temp-b'), '—');
    await click('#monitor-menu');
    await click('#open-network');
    assert.equal(await text('#network-server-ip'), '192.168.1.100');
    assert.equal(await text('#network-tcp-status'), 'Connected');
    checks.push('Cached data survives navigation; tank updates cannot overwrite Zone A/B cards or bag detail temperatures.');

    await evaluate(`{const original=Date.now.bind(Date);window.__protocolQaNow=original;Date.now=()=>original()+9000;}`);
    await delay(1100);
    assert.equal(await text('#device-status-text'), 'Ready');
    assert.equal(await text('#water-temperature'), '—');
    for (const key of ['wifi', 'tcp', 'cloud']) assert.equal(await text('#network-' + key + '-status'), 'Waiting');
    assert.equal(await text('#network-server-ip'), '192.168.1.100');
    await screenshot('05-stale-connection');
    for(const port of ['native','ch376'])assert.equal(await evaluate(`document.getElementById('usb-${port}').dataset.state`),'unknown');
    await frames([[0x20,'13'],[0x30,'12'],[0x12,'300']]);
    assert.equal(await text('#device-status-text'),'Ready','network, USB and W12 do not override retained FSM');
    await frames([[0x31, '0002'], [0x12, '367'],[0x13,'300'],[0x33,'3']]);
    assert.equal(await text('#device-status-text'), 'Ready');
    assert.equal(await text('#water-temperature'), '36.7');
    assert.equal(await text('#network-tcp-status'), 'Connected');
    await evaluate(`{const original=window.__protocolQaNow;Date.now=()=>original()+18000;}`);
    await frames([[0x31,'0002']]);
    assert.equal(await text('#device-status-text'),'Ready','fresh FSM is sufficient even with stale board data');
    await frames([[0x12,'300']]);
    assert.equal(await text('#device-status-text'),'Ready');
    await frames([[0x33,'1']]);assert.equal(await text('#device-status-text'),'Ready');
    await frames([[0x33,'3']]);assert.equal(await text('#device-status-text'),'Ready');
    checks.push('Only validated W31 sets Ready/Error; W12 freshness controls tank availability; W33 masks do not suppress it.');
    checks.push('An eight-second protocol timeout clears live data indicators while retaining the last accepted FSM and cached configuration.');
    await evaluate(`{const input=document.getElementById('device-status-preview');input.value='ready';input.dispatchEvent(new Event('change'));const original=window.__protocolQaNow;Date.now=()=>original()+90000;}`);
    await delay(1100);
    assert.equal(await text('#device-status-text'), 'Ready');
    checks.push('Explicit manual preview controls remain available without incoming protocol traffic.');

    assert.deepEqual(client.exceptions, []);
    const report = { passed: true, checks, screenshots, runtimeExceptions: client.exceptions };
    fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report, null, 2));
  } finally {
    client?.socket.close();
    if (context) await browser.send('Target.disposeBrowserContext', { browserContextId: context });
    browser.socket.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
