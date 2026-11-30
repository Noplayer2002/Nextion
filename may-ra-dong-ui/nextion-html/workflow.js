/* Local interaction preview. This module never sends commands to a device. */
(() => {
  'use strict';
  window.NextionWorkflow = { mount };
  function mount({ host, navigate, onHistoryChange = () => {}, getTemperatures, canStart = () => false, onBarcodesChange = () => {} }) {
    const O = window.NextionOperation;
    const session = O.createState();
    const $ = id => document.getElementById(id);
    let selectedSlot = 0, currentPage = '', detailZone = 0, returnTimer, holding = false, durationDraft = '';
    let stopFocus;
    const historyKey = 'may-ra-dong.preview-history.v1';
    try {
      const saved = JSON.parse(localStorage.getItem(historyKey) || '[]');
      if (Array.isArray(saved)) session.history = saved.filter(r => r && Number.isInteger(r.id) && Number.isFinite(r.startedAt) && Number.isFinite(r.endedAt) && Array.isArray(r.barcodes) && r.barcodes.length === 16 && r.barcodes.every(v => typeof v === 'string' && v.length <= 32)).slice(0, 20);
      session.sequence = Math.max(0, ...session.history.map(r => r.id));
    } catch { /* A private browser can refuse local storage. */ }
    const pages = [
      ['setup', 'Prepare run', `<div class="prepare-grid">
        <article class="run-config ui-panel"><p class="ui-eyebrow">01 / OPERATING MODE</p><h2>Choose how to run</h2>
          <div class="mode-switch" role="group" aria-label="Operating mode"><button id="mode-manual" type="button" aria-pressed="true">Manual</button><button id="mode-timed" type="button" aria-pressed="false">Timed</button></div>
          <p id="mode-description" class="ui-muted">Elapsed time is shown until you stop.</p>
          <label id="duration-field" class="duration-field" hidden>Duration <span>minutes</span><input id="run-duration" type="number" min="1" max="1440" step="1" inputmode="numeric" placeholder="Enter minutes" aria-describedby="duration-error"></label>
          <p id="duration-error" class="flow-error" role="alert"></p>
        </article>
        <article class="scan-config ui-panel"><p class="ui-eyebrow">02 / BAG IDENTIFICATION</p><div class="scan-symbol" aria-hidden="true">▥</div><h2>Scan barcodes</h2><p class="ui-muted">Two zones · 8 bags per zone</p>
          <label class="scan-toggle"><span>Use barcode list</span><input id="use-barcodes" type="checkbox" checked><span class="toggle-track" aria-hidden="true"></span></label>
          <p id="barcode-mode-description" class="ui-muted">Review the 16 slots before starting.</p>
        </article>
      </div><div class="flow-bottom"><span id="prepare-summary" class="ui-muted">Manual · Barcode on</span><button id="prepare-next" type="button" class="flow-primary">Next: barcodes <span aria-hidden="true">→</span></button></div>`],
      ['barcode', 'Barcode', `<form id="scan-form" class="scan-input-row"><span id="scan-target">Next · A1</span><input id="scan-input" type="text" maxlength="32" autocomplete="off" spellcheck="false" placeholder="Scan or enter barcode" aria-label="Barcode"><button class="flow-primary" type="submit">Add <span aria-hidden="true">↵</span></button></form>
        <div class="barcode-columns"><article><div class="barcode-zone-heading"><h2>Zone A <small>01–08</small></h2><span id="count-a">0 / 8</span></div><div id="barcode-list-a" class="barcode-list"></div></article><article><div class="barcode-zone-heading"><h2>Zone B <small>09–16</small></h2><span id="count-b">0 / 8</span></div><div id="barcode-list-b" class="barcode-list"></div></article></div>
        <div class="flow-bottom barcode-bottom"><span id="scan-message" class="scan-message" role="status">Select a slot or scan in order.</span><button id="clear-slot" type="button" class="flow-secondary">Clear slot</button><button id="barcode-run" type="button" class="flow-primary">Run preview <span aria-hidden="true">▶</span></button></div>`],
      ['monitor', 'Running', `<div class="monitor-meta"><span id="session-mode" class="run-mode-label">Manual</span><span id="session-phase" class="session-phase">Not running</span><span id="session-timer" class="session-timer">00:00</span></div><div class="zone-cards">
        <button id="zone-a" class="zone-card" data-band="unknown" type="button" aria-label="View eight barcodes in Zone A"><span class="zone-card-top"><span class="zone-name">Zone A <small>01–08</small></span><span id="monitor-count-a" class="zone-bag-count">0 / 8 bags</span></span><span class="zone-reading"><output id="zone-temp-a">—</output><span>°C</span></span><span class="zone-card-link">Bag list <span aria-hidden="true">↗</span></span></button>
        <button id="zone-b" class="zone-card" data-band="unknown" type="button" aria-label="View eight barcodes in Zone B"><span class="zone-card-top"><span class="zone-name">Zone B <small>09–16</small></span><span id="monitor-count-b" class="zone-bag-count">0 / 8 bags</span></span><span class="zone-reading"><output id="zone-temp-b">—</output><span>°C</span></span><span class="zone-card-link">Bag list <span aria-hidden="true">↗</span></span></button>
        </div><div class="monitor-tools"><span id="run-summary" class="ui-muted">Tap a zone to view its 8 bags.</span><button id="monitor-configure" type="button" class="flow-secondary">Run settings</button><button id="monitor-barcodes" type="button" class="flow-secondary">Barcodes</button></div><div class="flow-bottom running-bottom"><nav class="main-screen-nav running-main-nav" aria-label="Main screens"><button id="monitor-menu" type="button" data-main-screen="home">Control</button></nav><button id="stop-run" type="button" class="flow-danger">Stop session</button><button id="new-run" type="button" class="flow-primary" hidden>Prepare session</button></div>`],
      ['detail', 'Zone A', `<div class="zone-detail-meta"><span id="detail-zone-caption">Bags 01–08</span><span id="detail-temperature">— °C</span></div><div class="detail-table-header"><span>Slot</span><span>Barcode</span></div><div id="detail-barcodes" class="detail-barcodes"></div><div class="detail-return"><span>Returns to monitor after 3 seconds without interaction</span><button id="detail-return-now" type="button" class="flow-secondary">Back now</button><span id="detail-timeout-progress" class="detail-timeout-progress" aria-hidden="true"></span></div>`]
    ];
    for (const [id, title, body] of pages) {
      const page = document.createElement('section'); page.id = `${id}-page`; page.className = `hmi-page flow-page ${id}-page`; page.hidden = true; page.setAttribute('aria-label', title);
      page.innerHTML = `<div class="flow-titlebar"><button type="button" class="flow-back" data-flow-back aria-label="Back"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 5L7 12L14 19M7 12H21"/></svg></button><h1>${title}</h1><span class="flow-title-note">${id === 'setup' ? 'START / 01' : id === 'barcode' ? '16 SLOTS' : id === 'monitor' ? 'PROCESS MONITOR' : '8 SLOTS'}</span></div>${body}`;
      host.append(page);
      page.querySelector('[data-flow-back]').addEventListener('click', () => navigate(id === 'detail' ? 'monitor' : id === 'barcode' ? 'setup' : id === 'setup' ? 'monitor' : 'home'));
    }
    for (let i = 0; i < 16; i++) {
      const row = document.createElement('button'); row.type = 'button'; row.className = 'barcode-slot'; row.dataset.index = i;
      const number = document.createElement('span'); number.className = 'barcode-slot-number'; number.textContent = String(i + 1).padStart(2, '0');
      const value = document.createElement('span'); value.className = 'barcode-slot-value';
      const state = document.createElement('span'); state.className = 'barcode-slot-marker'; state.setAttribute('aria-hidden', 'true');
      row.append(number, value, state); $(i < 8 ? 'barcode-list-a' : 'barcode-list-b').append(row);
      row.addEventListener('click', () => { selectedSlot = i; renderBarcode(); $('scan-input').focus(); });
    }
    const notifyBarcodes = () => onBarcodesChange([...session.barcodes]);
    function scanPreparedBarcode(code) {
      if (session.status === 'running') throw Error('The current session is running.');
      if (session.barcodes[selectedSlot]) throw Error('Slot occupied. Choose an empty row.');
      const barcode=O.normalizeBarcode(code);
      if (!barcode) throw Error('Scan or enter a barcode first.');
      if(!session.barcodeEnabled)O.setBarcodeEnabled(session,true);
      const slot=selectedSlot;O.recordBarcode(session,slot,barcode);
      const next=O.nextEmptyIndex(session,slot);if(next!==null)selectedSlot=next;
      notifyBarcodes();renderBarcode();return {slot,next};
    }
    const saveHistory = () => {
      if (session.lastRecord && !session.lastRecord.zones) {
        const record = session.lastRecord, temps = getTemperatures();
        record.bagCount = record.barcodes.filter(Boolean).length;
        record.zones = [{temperature:temps.zoneA,barcodes:record.barcodes.slice(0,8)},{temperature:temps.zoneB,barcodes:record.barcodes.slice(8)}];
      }
      try { localStorage.setItem(historyKey, JSON.stringify(session.history)); } catch { /* Keep history in this tab. */ }
      onHistoryChange(session.history);
    };
    function renderStartPermission() {
      const locked=session.status==='running';
      $('prepare-next').disabled=!locked&&!session.barcodeEnabled&&!canStart();
      $('barcode-run').disabled=!locked&&!canStart();
    }
    function renderSetup() {
      const timed = session.mode === 'timed';
      $('mode-manual').setAttribute('aria-pressed', String(!timed)); $('mode-timed').setAttribute('aria-pressed', String(timed));
      $('mode-description').textContent = timed ? 'The preview ends when the countdown reaches zero.' : 'Elapsed time is shown until you stop.';
      $('duration-field').hidden = !timed;
      $('run-duration').value = durationDraft;
      $('use-barcodes').checked = session.barcodeEnabled;
      $('barcode-mode-description').textContent = session.barcodeEnabled ? 'Review the 16 slots before starting.' : 'Continue directly to the temperature monitor.';
      $('prepare-next').textContent = session.barcodeEnabled ? 'Next: barcodes →' : 'Run preview ▶';
      $('prepare-summary').textContent = `${timed ? 'Timed' : 'Manual'} · Barcode ${session.barcodeEnabled ? 'on' : 'off'}`;
      const locked = session.status === 'running';
      for (const id of ['mode-manual','mode-timed','run-duration','use-barcodes']) $(id).disabled = locked;
      renderStartPermission();
      if (locked) $('prepare-next').textContent = 'Return to monitor →';
    }
    function renderBarcode() {
      document.querySelectorAll('.barcode-slot').forEach((row, i) => {
        const code = session.barcodes[i]; row.classList.toggle('is-selected', i === selectedSlot); row.classList.toggle('is-filled', !!code);
        row.querySelector('.barcode-slot-value').textContent = code || 'Awaiting scan'; row.querySelector('.barcode-slot-marker').textContent = code ? '✓' : '·';
        row.setAttribute('aria-label', `Slot ${i + 1}: ${code || 'empty'}`); row.setAttribute('aria-pressed', String(i === selectedSlot));
      });
      $('count-a').textContent = `${session.barcodes.slice(0, 8).filter(Boolean).length} / 8`; $('count-b').textContent = `${session.barcodes.slice(8).filter(Boolean).length} / 8`;
      $('scan-target').textContent = `Slot · ${selectedSlot < 8 ? 'A' : 'B'}${selectedSlot % 8 + 1}`;
      const locked = session.status === 'running';
      $('scan-input').disabled = locked; $('scan-form').querySelector('button').disabled = locked;
      $('clear-slot').disabled = locked || !session.barcodes[selectedSlot]; $('barcode-run').textContent = locked ? 'View monitor →' : 'Run preview ▶'; renderStartPermission();
    }
    function renderMonitor() {
      const temperatures = getTemperatures();
      for (const [zone, temp] of [['a', temperatures.zoneA], ['b', temperatures.zoneB]]) {
        $(`zone-temp-${zone}`).textContent = Number.isFinite(temp) ? temp.toFixed(1) : '—'; $(`zone-${zone}`).dataset.band = O.temperatureBand(temp);
      }
      $('monitor-count-a').textContent = session.barcodes.slice(0,8).filter(Boolean).length+' / 8 bags';
      $('monitor-count-b').textContent = session.barcodes.slice(8).filter(Boolean).length+' / 8 bags';
      $('session-mode').textContent = session.mode === 'timed' ? 'Timed' : 'Manual';
      const labels = { idle: 'Not running', running: 'Running', complete: 'Time complete', stopped: 'Stopped' };
      $('session-phase').textContent = labels[session.status]; $('session-phase').dataset.status = session.status;
      $('session-timer').textContent = O.formatDuration(session.mode === 'timed' && session.status !== 'idle' ? session.remainingMs : session.elapsedMs);
      $('stop-run').hidden = session.status !== 'running'; $('new-run').hidden = session.status === 'running';
      $('run-summary').textContent = session.status === 'complete' ? 'Preview finished. The device has not been controlled.' : 'Tap a zone to view its 8 bags.';
    }
    function renderDetail() {
      const zone = detailZone ? 'B' : 'A', first = detailZone * 8, temp = getTemperatures()[detailZone ? 'zoneB' : 'zoneA'];
      $('detail-page').querySelector('h1').textContent = `Zone ${zone}`;
      $('detail-zone-caption').textContent = `Bags ${String(first + 1).padStart(2, '0')}–${first + 8}`;
      $('detail-temperature').textContent = `${Number.isFinite(temp) ? temp.toFixed(1) : '—'} °C`;
      $('detail-barcodes').replaceChildren();
      for (let i = first; i < first + 8; i++) {
        const row = document.createElement('div'); row.className = 'detail-barcode-row';
        const number = document.createElement('span'); number.textContent = String(i + 1).padStart(2, '0');
        const code = document.createElement('span'); code.textContent = session.barcodes[i] || 'No barcode'; code.classList.toggle('is-empty', !session.barcodes[i]);
        row.append(number, code); $('detail-barcodes').append(row);
      }
    }
    function resetReturn() {
      clearTimeout(returnTimer);
      const bar = $('detail-timeout-progress'); bar.classList.remove('is-counting');
      if (currentPage !== 'detail' || holding) return;
      void bar.offsetWidth; bar.classList.add('is-counting');
      returnTimer = setTimeout(() => { if (currentPage === 'detail') navigate('monitor'); }, 3000);
    }
    const detail = $('detail-page');
    detail.addEventListener('pointerdown', () => { holding = true; resetReturn(); });
    window.addEventListener('pointerup', () => { if (holding) { holding = false; resetReturn(); } });
    detail.addEventListener('pointercancel', () => { holding = false; resetReturn(); });
    for (const event of ['keydown','wheel','focusin']) detail.addEventListener(event, resetReturn);
    $('detail-return-now').addEventListener('click', () => navigate('monitor'));
    for (const [id, mode] of [['mode-manual','manual'], ['mode-timed','timed']]) $(id).addEventListener('click', () => { O.setMode(session, mode); $('duration-error').textContent = ''; renderSetup(); });
    $('run-duration').addEventListener('input', e => { durationDraft = e.target.value; $('duration-error').textContent = ''; });
    $('use-barcodes').addEventListener('change', e => { O.setBarcodeEnabled(session, e.target.checked); renderSetup(); });
    function validateDuration() {
      if (session.mode !== 'timed') return true;
      try { O.setDurationMinutes(session, Number($('run-duration').value)); $('duration-error').textContent = ''; return true; }
      catch { $('duration-error').textContent = 'Enter a whole number from 1 to 1440 minutes.'; navigate('setup'); $('run-duration').focus(); return false; }
    }
    function run() {
      if (session.status === 'running') return navigate('monitor');
      if (!canStart()) return;
      if (!validateDuration()) return;
      try { if (session.status !== 'idle') O.resetSession(session); O.startSession(session, Date.now()); navigate('monitor'); renderMonitor(); }
      catch (error) { $('duration-error').textContent = error.message; navigate('setup'); }
    }
    $('prepare-next').addEventListener('click', () => {
      if (session.status === 'running') return navigate('monitor');
      if (!validateDuration()) return;
      if (session.barcodeEnabled) { renderBarcode(); navigate('barcode'); $('scan-input').focus(); } else run();
    });
    $('scan-form').addEventListener('submit', event => {
      event.preventDefault();
      if (session.status === 'running') return;
      if (session.barcodes[selectedSlot]) { $('scan-message').textContent = 'Slot occupied. Clear it before scanning again.'; return; }
      try {
        const result=scanPreparedBarcode($('scan-input').value);
        $('scan-input').value='';$('scan-message').textContent=result.next===null?'All 16 slots have barcodes.':`Added to slot ${result.slot+1}. Ready for the next scan.`;$('scan-input').focus();
      } catch (error) { $('scan-message').textContent = error.message; }
    });
    $('clear-slot').addEventListener('click', () => { if (session.status === 'running') return; session.barcodes[selectedSlot] = ''; notifyBarcodes(); renderBarcode(); $('scan-message').textContent = `Slot ${selectedSlot + 1} cleared.`; });
    $('barcode-run').addEventListener('click', run);
    $('zone-a').addEventListener('click', () => { detailZone = 0; navigate('detail'); });
    $('zone-b').addEventListener('click', () => { detailZone = 1; navigate('detail'); });
    $('monitor-menu').addEventListener('click', () => navigate('home'));
    $('monitor-configure').addEventListener('click', () => navigate('setup'));
    $('monitor-barcodes').addEventListener('click', () => navigate('barcode'));
    const dialog = document.createElement('div'); dialog.className = 'flow-stop-overlay'; dialog.id = 'stop-overlay'; dialog.hidden = true;
    dialog.innerHTML = '<div class="flow-stop-dialog" role="dialog" aria-modal="true" aria-labelledby="stop-title"><p class="ui-eyebrow">CURRENT SESSION</p><h2 id="stop-title">Stop this preview?</h2><p>The current session will be saved in local history.</p><div><button id="cancel-stop" type="button" class="flow-secondary">Keep running</button><button id="confirm-stop" type="button" class="flow-danger">Stop preview</button></div></div>';
    host.append(dialog);
    function closeStop() { dialog.hidden = true; document.querySelectorAll('.hmi-page').forEach(p => { p.inert = false; }); $('device-header').inert = false; document.querySelector('.preview-bar').inert = false; stopFocus?.focus(); }
    $('stop-run').addEventListener('click', () => { stopFocus = document.activeElement; dialog.hidden = false; document.querySelectorAll('.hmi-page').forEach(p => { p.inert = true; }); $('device-header').inert = true; document.querySelector('.preview-bar').inert = true; $('cancel-stop').focus(); });
    $('cancel-stop').addEventListener('click', closeStop);
    $('confirm-stop').addEventListener('click', () => { O.stopSession(session, Date.now()); saveHistory(); closeStop(); renderMonitor(); });
    dialog.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeStop(); }
      if (e.key === 'Tab') { e.preventDefault(); (document.activeElement === $('cancel-stop') ? $('confirm-stop') : $('cancel-stop')).focus(); }
    });
    $('new-run').addEventListener('click', () => { O.resetSession(session); navigate('setup'); });
    const ticker = setInterval(() => {
      const was = session.status; O.tick(session, Date.now());
      if (session.status !== was && session.status === 'complete') saveHistory();
      if (currentPage === 'monitor') renderMonitor();
    }, 250);
    return {
      session,
      scanPreparedBarcode,
      get selectedSlot(){return selectedSlot;},
      selectBarcodeSlot(index){if(!Number.isInteger(index)||index<0||index>=16)return false;selectedSlot=index;notifyBarcodes();renderBarcode();return true;},
      receiveBarcodes(barcodes) {
        if (!Array.isArray(barcodes) || barcodes.length !== 16 || !barcodes.every(code => typeof code === 'string' && /^[\x20-\x7e]{0,32}$/.test(code))) return false;
        // Hardware events update their designated slots even during a preview
        // session; manual form validation and its lock remain independent.
        session.barcodes.splice(0, 16, ...barcodes);
        if(session.barcodes[selectedSlot]){const next=O.nextEmptyIndex(session,selectedSlot);if(next!==null)selectedSlot=next;}
        notifyBarcodes();
        if (currentPage === 'barcode') renderBarcode();
        if (currentPage === 'detail') renderDetail();
        return true;
      },
      beforeNavigate(page) { if (!dialog.hidden) closeStop(); currentPage = page; resetReturn(); if (page === 'setup') renderSetup(); if (page === 'barcode') renderBarcode(); if (page === 'monitor') renderMonitor(); if (page === 'detail') renderDetail(); },
      begin() { if (session.status === 'running') navigate('monitor'); else { if (session.status !== 'idle') O.resetSession(session); navigate('setup'); } },
      openBarcodes() { if (session.status !== 'running') O.setBarcodeEnabled(session, true); navigate('barcode'); },
      renderStartPermission,
      renderTemperatures() { if (currentPage === 'monitor') renderMonitor(); if (currentPage === 'detail') renderDetail(); },
      getHistory: () => session.history,
      clearHistory() { session.history.length = 0; saveHistory(); },
      destroy() { clearInterval(ticker); clearTimeout(returnTimer); }
    };
  }
})();
