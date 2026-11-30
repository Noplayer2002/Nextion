// Browser flow check. Requires serve.cjs on 4173 and a separate Edge CDP session on 9227.
// Uses an isolated browser context, never changes the user's preview storage.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const output = path.resolve(__dirname, '../analysis/ui-complete-qa');

function connect(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const pending = new Map();
    const exceptions = [];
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
    socket.addEventListener('open', () => resolve({
      socket, exceptions,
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
  const metadata = await fetch('http://127.0.0.1:9227/json/version').then(response => response.json());
  const browser = await connect(metadata.webSocketDebuggerUrl);
  let context, client;
  const checks = [];
  const screenshots = [];
  try {
    context = (await browser.send('Target.createBrowserContext', { disposeOnDetach: true })).browserContextId;
    const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank', browserContextId: context });
    const targets = await fetch('http://127.0.0.1:9227/json/list').then(response => response.json());
    client = await connect(targets.find(target => target.id === targetId).webSocketDebuggerUrl);
    const send = client.send.bind(client);
    const evaluate = async expression => {
      const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails));
      return result.result.value;
    };
    const visiblePage = () => evaluate(`document.querySelector('.hmi-page:not([hidden])')?.id`);
    const expectPage = async name => assert.equal(await visiblePage(), name + '-page');
    const text = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).textContent`);
    const click = async selector => {
      const position = await evaluate(`(() => {const element=document.querySelector(${JSON.stringify(selector)});if(!element)throw Error('Missing '+${JSON.stringify(selector)});element.scrollIntoView({block:'nearest',inline:'nearest'});const r=element.getBoundingClientRect();if(!r.width||!r.height)throw Error('Hidden '+${JSON.stringify(selector)});return{x:r.x+r.width/2,y:r.y+r.height/2};})()`);
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...position });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...position });
      await delay(35);
    };
    const input = async (selector, value, event = 'input') => evaluate(`(() => {const element=document.querySelector(${JSON.stringify(selector)});element.value=${JSON.stringify(String(value))};element.dispatchEvent(new Event(${JSON.stringify(event)},{bubbles:true}));})()`);
    const escape = async () => {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      await delay(25);
    };
    const screenshot = async name => {
      await evaluate(`document.getAnimations().filter(animation=>animation.effect?.target?.classList.contains('device-status-dot')).forEach(animation=>{animation.pause();animation.currentTime=0})`);
      const clip = await evaluate(`(() => {const r=document.querySelector('.display-shell').getBoundingClientRect();return{x:r.x+scrollX,y:r.y+scrollY,width:r.width,height:r.height,scale:800/r.width};})()`);
      const result = await send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: true });
      fs.writeFileSync(path.join(output, name + '.png'), Buffer.from(result.data, 'base64'));
      screenshots.push(name + '.png');
    };
    const home = async () => {
      if (await visiblePage() !== 'home-page') await escape();
      await expectPage('home');
    };
    await send('Runtime.enable');
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 864, height: 920, deviceScaleFactor: 1, mobile: false });
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__qaClockOffset=0;{const originalNow=Date.now.bind(Date);Date.now=()=>originalNow()+window.__qaClockOffset;}` });
    await send('Page.navigate', { url: 'http://127.0.0.1:4173/' });
    await delay(600);
    await expectPage('boot');
    assert.equal(await text('#boot-page [data-support-version="overall"]'), 'Not received');
    await screenshot('01-startup');
    await delay(1500);
    await expectPage('home');
    assert.equal(await evaluate(`document.querySelectorAll('#home-page button[id^="open-"]').length`), 7);
    assert.equal(await evaluate(`[...document.images].every(image=>image.complete&&image.naturalWidth>0)`), true);
    await screenshot('02-menu');
    for (const [control, page] of [['open-info','info'],['open-network','network'],['open-calib','calib'],['open-datetime','datetime'],['open-history','history'],['open-barcode','barcode'],['open-start','setup']]) {
      await click('#' + control);
      await expectPage(page);
      assert.equal(await evaluate(`getComputedStyle(document.querySelector('#device-header')).display!=='none'`), true);
      await home();
    }
    checks.push('Startup and all seven menu hotspots; shared telemetry header persists.');

    await click('#open-info');
    assert.deepEqual(await evaluate(`[...document.querySelectorAll('#info-page [data-support-version]')].map(field=>field.textContent)`), Array(4).fill('Not received'));
    await screenshot('03-info');
    await home();
    await click('#open-network');
    assert.equal(await text('#network-local-ip'), '—');
    await input('#network-preset', 'online', 'change');
    assert.equal(await text('#network-local-ip'), '192.168.1.88');
    assert.equal(await text('#network-server-port'), '5000');
    await screenshot('04-network');
    await input('#network-preset', 'offline', 'change');
    assert.equal(await text('#network-wifi-status'), 'Disconnected');
    await input('#network-preset', 'online', 'change');
    await home();
    await click('#open-calib');
    assert.equal(await evaluate(`document.querySelectorAll('#calib-page output').length`), 16);
    assert.equal(await text('#calib-sp_t_operator'), '—');
    await input('#calib-preset', 'demo', 'change');
    assert.equal(await text('#calib-sp_t_operator'), '37.0');
    for (const group of ['operating','sensors','pid']) {
      await click(`[data-calib-tab="${group}"]`);
      assert.equal(await evaluate(`document.querySelector('#calib-${group}').hidden`), false);
      await screenshot('05-calib-' + group);
    }
    checks.push('Unknown firmware versions stay explicit; network presets and all 16 calibration readouts display.');
    await home();

    await click('#open-start');
    await click('#mode-manual');
    if (await evaluate(`document.querySelector('#use-barcodes').checked`)) await click('#use-barcodes');
    await screenshot('06-prepare-manual');
    await click('#prepare-next');
    await expectPage('monitor');
    assert.equal(await text('#session-phase'), 'Running');
    assert.equal(await text('#session-mode'), 'Manual');
    await screenshot('07-monitor');
    await click('#zone-a');
    await expectPage('detail');
    assert.equal(await evaluate(`document.querySelectorAll('.detail-barcode-row').length`), 8);
    await screenshot('08-zone-detail');
    await delay(3200);
    await expectPage('monitor');
    await click('#zone-b');
    await delay(1800);
    await click('#detail-barcodes');
    await delay(1700);
    await expectPage('detail');
    await delay(1550);
    await expectPage('monitor');
    checks.push('Manual run skips scanning; zone detail shows eight bags, returns at three seconds, and interaction resets the timeout.');

    await click('#stop-run');
    assert.equal(await evaluate(`document.querySelector('#stop-overlay').hidden`), false);
    await click('#cancel-stop');
    assert.equal(await text('#session-phase'), 'Running');
    await click('#stop-run');
    await click('#confirm-stop');
    assert.equal(await text('#session-phase'), 'Stopped');
    await click('#monitor-menu');
    await click('#open-history');
    assert.equal(await text('.support-history-count'), '1 record');
    assert.equal(await text('.support-history-row .support-result'), 'Stopped');
    await click('.support-history-row');
    assert.equal(await evaluate(`document.querySelector('.support-overlay').hidden`), false);
    await escape();
    await expectPage('history');
    assert.equal(await evaluate(`document.querySelector('.support-overlay').hidden`), true);
    checks.push('Stop cancel keeps running; confirm stops and records history; history details close with Escape without leaving history.');
    await home();

    await click('#open-start');
    await click('#mode-timed');
    for (const value of ['', '0', '1.5', '1441']) {
      await input('#run-duration', value);
      await click('#prepare-next');
      await expectPage('setup');
      assert.ok((await text('#duration-error')).length);
    }
    await input('#run-duration', '1');
    if (!(await evaluate(`document.querySelector('#use-barcodes').checked`))) await click('#use-barcodes');
    await screenshot('09-prepare-timed');
    await click('#prepare-next');
    await expectPage('barcode');
    const unsafeText = '<img src=x onerror=alert(1)>';
    for (let index = 0; index < 16; index++) {
      await input('#scan-input', index ? 'BAG-' + String(index + 1).padStart(3, '0') : unsafeText);
      await click('#scan-form button');
    }
    assert.equal(await text('#count-a'), '8 / 8');
    assert.equal(await text('#count-b'), '8 / 8');
    assert.equal(await text('.barcode-slot[data-index="0"] .barcode-slot-value'), unsafeText);
    assert.equal(await evaluate(`document.querySelectorAll('#barcode-page img').length`), 0);
    const before = await evaluate(`[...document.querySelectorAll('.barcode-slot-value')].map(value=>value.textContent)`);
    await input('#scan-input', 'EXTRA-BAG');
    await click('#scan-form button');
    assert.deepEqual(await evaluate(`[...document.querySelectorAll('.barcode-slot-value')].map(value=>value.textContent)`), before);
    assert.match(await text('#scan-message'), /occupied/i);
    await click('.barcode-slot[data-index="0"]');
    await click('#clear-slot');
    assert.equal(await text('#count-a'), '7 / 8');
    await input('#scan-input', 'BAG-001');
    await click('#scan-form button');
    assert.equal(await text('#count-a'), '8 / 8');
    assert.equal(await text('.barcode-slot[data-index="0"] .barcode-slot-value'), 'BAG-001');
    await screenshot('10-barcode-16');
    await click('#barcode-run');
    await expectPage('monitor');
    assert.equal(await text('#session-mode'), 'Timed');
    assert.match(await text('#session-timer'), /^0[01]:[0-5]\d$/);
    for (const [value, band] of [['29.9','cold'],['30','normal'],['37','normal'],['37.1','high'],['','unknown']]) {
      await input('#preview-zone-a', value);
      assert.equal(await evaluate(`document.querySelector('#zone-a').dataset.band`), band);
    }
    await input('#preview-zone-a', '37.1');
    await input('#preview-zone-b', '30');
    await screenshot('11-temperature-bands');
    await evaluate(`window.__qaClockOffset+=61000`);
    await delay(500);
    assert.equal(await text('#session-phase'), 'Time complete');
    assert.equal(await text('#session-timer'), '00:00');
    await screenshot('12-time-complete');
    await click('#monitor-menu');
    await click('#open-history');
    assert.equal(await text('.support-history-count'), '2 records');
    assert.equal(await text('.support-history-row .support-result'), 'Completed');
    await screenshot('13-history');
    await send('Page.reload', { ignoreCache: true });
    await delay(500);
    await expectPage('history');
    assert.equal(await text('.support-history-count'), '2 records');
    checks.push('Timed duration validation; all 16 barcodes scan as safe text without overwriting; 30/37/37.1 color boundaries; timed completion and history survive reload.');
    await home();

    await click('#open-datetime');
    await click('#edit-date');
    await input('[name="year"]', '2025');
    await input('[name="month"]', '2');
    await input('[name="day"]', '29');
    await evaluate(`document.querySelector('#rtc-editor').requestSubmit()`);
    assert.equal(await evaluate(`document.querySelector('#editor-overlay').hidden`), false);
    assert.ok((await text('#editor-error')).length);
    await input('[name="year"]', '2028');
    await evaluate(`document.querySelector('#rtc-editor').requestSubmit()`);
    assert.equal(await evaluate(`document.querySelector('#editor-overlay').hidden`), true);
    assert.equal(await text('#date-date'), '2028 - 02 - 29');
    await click('#edit-time');
    await input('[name="hour"]', '14');
    await input('[name="minute"]', '30');
    await input('[name="second"]', '25');
    await evaluate(`document.querySelector('#rtc-editor').requestSubmit()`);
    assert.match(await text('#date-time'), /^14 : 30 : 2[5-9]$/);
    await screenshot('14-date-time');
    await send('Page.reload', { ignoreCache: true });
    await delay(450);
    assert.equal(await text('#date-date'), '2028 - 02 - 29');
    assert.match(await text('#home-clock'), /29\/02\/2028$/);
    checks.push('RTC rejects an invalid leap date, accepts 29 February 2028, saves time and restores browser preview RTC after reload.');

    await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 900, deviceScaleFactor: 1, mobile: false });
    await delay(200);
    assert.ok(await evaluate(`document.documentElement.scrollWidth <= innerWidth`), 'Narrow viewport has horizontal overflow');
    await home();
    const mobile = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    fs.writeFileSync(path.join(output, '15-mobile-375.png'), Buffer.from(mobile.data, 'base64'));
    screenshots.push('15-mobile-375.png');
    checks.push('375 px viewport has no horizontal page overflow.');
    assert.deepEqual(client.exceptions, [], 'Browser runtime exceptions occurred');
    const report = { passed: true, checks, screenshots, runtimeExceptions: client.exceptions };
    fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report, null, 2));
  } catch (error) {
    fs.writeFileSync(path.join(output, 'failure.json'), JSON.stringify({ message: error.message, stack: error.stack, checks }, null, 2) + '\n');
    throw error;
  } finally {
    if (client) client.socket.close();
    if (context) await browser.send('Target.disposeBrowserContext', { browserContextId: context });
    browser.socket.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
