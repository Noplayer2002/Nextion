(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.NextionSupport = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  var icons = {
    back: '<path d="M13 5L6 12L13 19M6 12H21"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11V17M12 7V7.1"/>',
    history: '<path d="M4 9A9 9 0 1 1 4 16M4 3V9H10M12 7V12L16 14"/>',
    chevron: '<path d="M9 5L16 12L9 19"/>',
    check: '<path d="M5 12L10 17L20 7"/>',
    chip: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2V6M15 2V6M9 18V22M15 18V22M2 9H6M2 15H6M18 9H22M18 15H22"/>',
    close: '<path d="M6 6L18 18M18 6L6 18"/>',
    bin: '<path d="M4 7H20M9 7V4H15V7M7 7L8 21H16L17 7M10 11V17M14 11V17"/>',
    replay: '<path d="M4 9A9 9 0 1 1 4 16M4 3V9H10"/>'
  };
  function icon(name, cls) {
    return '<svg class="support-icon ' + (cls || '') + '" viewBox="0 0 24 24" fill="none" aria-hidden="true">' + (icons[name] || icons.info) + '</svg>';
  }
  function element(doc, tag, cls, text) {
    var el = doc.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  }
  function defaultTimestamp(value) {
    var date = new Date(value);
    if (value === null || value === undefined || value === '' || Number.isNaN(date.getTime())) return '—';
    var pad = function (n) { return String(n).padStart(2, '0'); };
    return pad(date.getDate()) + '/' + pad(date.getMonth() + 1) + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes());
  }
  function recordState(record) {
    var status = String(record.status || record.reason || '').toLowerCase();
    return /^(completed|complete|finished|timer|timer-complete|timer-expired|timeout)$/.test(status) ? 'completed' : 'stopped';
  }
  function mount(options) {
    options = options || {};
    var host = options.host;
    if (!host || !host.ownerDocument) throw new Error('NextionSupport.mount requires a DOM host.');
    var doc = host.ownerDocument;
    var navigate = typeof options.navigate === 'function' ? options.navigate : function () {};
    var timestamp = typeof options.formatTimestamp === 'function' ? options.formatTimestamp : defaultTimestamp;
    var listeners = [];
    var records = [];
    var filter = 'all';
    var page = 0;
    var pageSize = 5;
    var versions = { overall: 'Not received', esp32: 'Not received', lpc: 'Not received', hmi: 'Not received' };

    function on(target, event, handler) {
      target.addEventListener(event, handler);
      listeners.push(function () { target.removeEventListener(event, handler); });
    }
    function createPage(name, label) {
      var section = element(doc, 'section', 'hmi-page support-page support-' + name);
      section.id = name + '-page';
      section.hidden = true;
      section.setAttribute('aria-label', label);
      host.appendChild(section);
      return section;
    }
    function addTitle(section, title, symbol) {
      var bar = element(doc, 'div', 'support-titlebar');
      bar.innerHTML = '<div class="support-title-icon">' + icon(symbol) + '</div><h1>' + title + '</h1><button class="support-back" type="button">' + icon('back') + '<span>Settings</span></button>';
      on(bar.querySelector('button'), 'click', function () { closeOverlay(); navigate('home'); });
      section.appendChild(bar);
    }

    var boot = createPage('boot', 'Startup');
    boot.innerHTML = '<div class="support-boot-topline"><span>PLASMA THAWING SYSTEM</span><span class="support-build-label">UI preview · 0.4</span></div>' +
      '<div class="support-boot-mark" aria-hidden="true"><svg viewBox="0 0 180 180" fill="none"><path class="support-mark-outer" d="M48 16H132L174 90L132 164H48L6 90Z"/><path class="support-mark-inner" d="M53 25H127L164 90L127 155H53L16 90Z"/><path class="support-mark-drop" d="M90 46C77 65 62 78 62 96A28 28 0 0 0 118 96C118 78 103 65 90 46Z"/><path class="support-mark-wave" d="M44 110H67L78 88L92 124L105 103H137"/></svg></div>' +
      '<div class="support-boot-copy"><p class="support-eyebrow">16 BAGS · 2 ZONES</p><h1>Plasma thawing<br><span>Control interface</span></h1><dl class="support-boot-version"><dt>System software</dt><dd data-support-version="overall">Not received</dd></dl><p class="support-boot-caption">Touchscreen interface · 800 × 480</p></div>' +
      '<div class="support-boot-bottom"><div class="support-progress-heading"><span id="support-boot-label" role="status">Preparing interface</span><span id="support-boot-percent">0%</span></div><div class="support-progress-track" role="progressbar" aria-label="Interface startup" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span class="support-progress-fill"></span></div><button class="support-primary support-open-menu" type="button">Open menu' + icon('chevron') + '</button></div>';
    on(boot.querySelector('.support-open-menu'), 'click', function () { navigate('home'); });

    var info = createPage('info', 'System information');
    addTitle(info, 'System information', 'info');
    var infoBody = element(doc, 'div', 'support-info-body');
    infoBody.innerHTML = '<article class="support-device-card support-panel"><div class="support-device-symbol">' + icon('chip') + '</div><p class="support-eyebrow">DEVICE OVERVIEW</p><h2>Plasma thawing<br>system</h2><p class="support-device-description">Two process zones.<br>Eight bag positions per zone.</p><dl class="support-device-specs"><div><dt>Display</dt><dd>NX8048P050_011</dd></div><div><dt>Resolution</dt><dd>800 × 480</dd></div></dl><span class="support-local-build">UI preview · 0.4</span></article>' +
      '<article class="support-version-card support-panel"><div class="support-card-heading"><h2>Software versions</h2><span>DEVICE DATA</span></div><dl class="support-version-list"><div><dt><span class="support-version-marker"></span>System software</dt><dd data-support-version="overall">Not received</dd></div><div><dt><span class="support-version-marker"></span>ESP32</dt><dd data-support-version="esp32">Not received</dd></div><div><dt><span class="support-version-marker"></span>LPC controller</dt><dd data-support-version="lpc">Not received</dd></div><div><dt><span class="support-version-marker"></span>HMI project</dt><dd data-support-version="hmi">Not received</dd></div></dl><div class="support-version-footer"><span>Versions supplied by the device</span><button class="support-secondary support-replay" type="button">' + icon('replay') + 'Startup</button></div></article>';
    info.appendChild(infoBody);
    on(info.querySelector('.support-replay'), 'click', function () {
      if (typeof options.replayBoot === 'function') options.replayBoot();
      else showBoot();
    });

    var history = createPage('history', 'Run history');
    addTitle(history, 'Run history', 'history');
    var historyBody = element(doc, 'div', 'support-history-body');
    historyBody.innerHTML = '<div class="support-history-toolbar"><div class="support-history-filters" role="group" aria-label="Filter run history"><button class="is-active" type="button" data-history-filter="all" aria-pressed="true">All</button><button type="button" data-history-filter="completed" aria-pressed="false">Completed</button><button type="button" data-history-filter="stopped" aria-pressed="false">Stopped</button></div><span class="support-history-count">0 records</span></div>' +
      '<div class="support-history-columns" aria-hidden="true"><span>DATE / TIME</span><span>MODE</span><span>BAGS</span><span>RESULT</span></div><div class="support-history-rows"></div>' +
      '<div class="support-history-empty" hidden><span class="support-empty-icon">' + icon('history') + '</span><h2>No runs recorded</h2><p>Completed or stopped preview runs appear here.</p></div>' +
      '<div class="support-history-footer"><div class="support-history-storage"><span class="support-storage-dot"></span><div>Local preview records<small>Last 20 runs · this browser</small></div></div><button class="support-history-clear" type="button">' + icon('bin') + '<span>Clear</span></button><div class="support-history-pagination"><button type="button" class="support-previous" aria-label="Previous history page">' + icon('chevron') + '</button><span class="support-history-page">1 / 1</span><button type="button" class="support-next" aria-label="Next history page">' + icon('chevron') + '</button></div></div>';
    history.appendChild(historyBody);

    var overlay = element(doc, 'div', 'support-overlay');
    overlay.hidden = true;
    history.appendChild(overlay);
    var restoreFocus = null;
    function closeOverlay() {
      if (overlay.hidden) return;
      overlay.hidden = true;
      overlay.replaceChildren();
      if (restoreFocus && restoreFocus.isConnected) restoreFocus.focus();
      restoreFocus = null;
    }
    function showOverlay(title, className) {
      restoreFocus = doc.activeElement;
      overlay.replaceChildren();
      var modal = element(doc, 'section', 'support-dialog support-panel ' + (className || ''));
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-label', title);
      var heading = element(doc, 'div', 'support-dialog-heading');
      heading.appendChild(element(doc, 'h2', '', title));
      var close = element(doc, 'button', 'support-dialog-close');
      close.type = 'button';
      close.setAttribute('aria-label', 'Close');
      close.innerHTML = icon('close');
      close.addEventListener('click', closeOverlay);
      heading.appendChild(close);
      modal.appendChild(heading);
      overlay.appendChild(modal);
      overlay.hidden = false;
      close.focus();
      return modal;
    }
    on(overlay, 'click', function (event) { if (event.target === overlay) closeOverlay(); });
    on(overlay, 'keydown', function (event) {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeOverlay(); return; }
      if (event.key !== 'Tab') return;
      var items = Array.from(overlay.querySelectorAll('button:not([disabled]),[tabindex="0"]'));
      if (!items.length) return;
      var first = items[0], last = items[items.length - 1];
      if (event.shiftKey && doc.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && doc.activeElement === last) { event.preventDefault(); first.focus(); }
    });

    function showRecord(record) {
      var completed = recordState(record) === 'completed';
      var modal = showOverlay('Run details', 'support-run-dialog');
      var summary = element(doc, 'div', 'support-run-summary');
      var badge = element(doc, 'span', 'support-result', completed ? 'Completed' : 'Stopped');
      badge.dataset.state = completed ? 'completed' : 'stopped';
      summary.appendChild(badge);
      summary.appendChild(element(doc, 'span', 'support-run-id', record.id ? 'Run ' + record.id : 'Local preview record'));
      modal.appendChild(summary);
      var facts = element(doc, 'dl', 'support-run-facts');
      var count = Number.isFinite(Number(record.bagCount)) ? String(record.bagCount) : '—';
      [ ['Started', timestamp(record.startedAt)], ['Ended', timestamp(record.endedAt)], ['Mode', record.mode || '—'], ['Bags', count] ].forEach(function (pair) {
        var item = element(doc, 'div');
        item.appendChild(element(doc, 'dt', '', pair[0]));
        item.appendChild(element(doc, 'dd', '', pair[1]));
        facts.appendChild(item);
      });
      modal.appendChild(facts);
      var zones = element(doc, 'div', 'support-run-zones');
      var zoneData = Array.isArray(record.zones) ? record.zones : [];
      for (var index = 0; index < 2; index++) {
        var zone = zoneData[index] || {};
        var zoneCard = element(doc, 'div', 'support-run-zone');
        zoneCard.appendChild(element(doc, 'span', 'support-run-zone-label', 'ZONE ' + (index + 1)));
        var temperature = zone.temperature !== undefined ? zone.temperature : zone.endTemperature;
        zoneCard.appendChild(element(doc, 'strong', '', temperature === undefined || temperature === null ? '— °C' : temperature + ' °C'));
        var bagCount = zone.bagCount;
        if (bagCount === undefined && Array.isArray(zone.barcodes)) bagCount = zone.barcodes.filter(Boolean).length;
        zoneCard.appendChild(element(doc, 'span', 'support-run-zone-bags', bagCount === undefined ? 'Bag details not recorded' : bagCount + ' bags recorded'));
        zones.appendChild(zoneCard);
      }
      modal.appendChild(zones);
      var barcodeValues = [];
      if (Array.isArray(record.barcodes)) barcodeValues = record.barcodes.flat().filter(Boolean);
      else zoneData.forEach(function (zone) { if (Array.isArray(zone.barcodes)) barcodeValues = barcodeValues.concat(zone.barcodes.filter(Boolean)); });
      var barcodeLine = element(doc, 'p', 'support-run-barcodes');
      barcodeLine.textContent = barcodeValues.length ? 'Barcodes: ' + barcodeValues.map(function (value) { return typeof value === 'object' ? value.code || value.barcode || '—' : value; }).join(' · ') : 'No barcode details recorded.';
      barcodeLine.title = barcodeLine.textContent;
      modal.appendChild(barcodeLine);
    }

    function renderHistory(nextRecords) {
      if (nextRecords !== undefined) records = Array.isArray(nextRecords) ? nextRecords.slice(0, 20).filter(function (item) { return item && typeof item === 'object'; }) : [];
      else if (typeof options.getHistory === 'function') {
        var stored = options.getHistory();
        records = Array.isArray(stored) ? stored.slice(0, 20).filter(function (item) { return item && typeof item === 'object'; }) : [];
      }
      var shown = records.filter(function (record) { return filter === 'all' || recordState(record) === filter; });
      var maxPages = Math.max(1, Math.ceil(shown.length / pageSize));
      page = Math.max(0, Math.min(page, maxPages - 1));
      var rows = history.querySelector('.support-history-rows');
      rows.replaceChildren();
      shown.slice(page * pageSize, (page + 1) * pageSize).forEach(function (record) {
        var state = recordState(record);
        var row = element(doc, 'button', 'support-history-row');
        row.type = 'button';
        row.appendChild(element(doc, 'span', 'support-row-time', timestamp(record.startedAt)));
        row.appendChild(element(doc, 'span', 'support-row-mode', record.mode || '—'));
        row.appendChild(element(doc, 'span', 'support-row-bags', Number.isFinite(Number(record.bagCount)) ? String(record.bagCount) : '—'));
        var result = element(doc, 'span', 'support-result', state === 'completed' ? 'Completed' : 'Stopped');
        result.dataset.state = state;
        row.appendChild(result);
        var arrow = element(doc, 'span', 'support-row-arrow');
        arrow.innerHTML = icon('chevron');
        row.appendChild(arrow);
        row.addEventListener('click', function () { showRecord(record); });
        rows.appendChild(row);
      });
      var empty = history.querySelector('.support-history-empty');
      empty.hidden = shown.length > 0;
      empty.querySelector('h2').textContent = records.length ? 'No ' + filter + ' runs' : 'No runs recorded';
      empty.querySelector('p').textContent = records.length ? 'Choose another filter to see more records.' : 'Completed or stopped preview runs appear here.';
      history.querySelector('.support-history-count').textContent = shown.length + (shown.length === 1 ? ' record' : ' records');
      history.querySelector('.support-history-page').textContent = (page + 1) + ' / ' + maxPages;
      history.querySelector('.support-previous').disabled = page === 0;
      history.querySelector('.support-next').disabled = page >= maxPages - 1;
      history.querySelector('.support-history-clear').disabled = !records.length;
      history.querySelectorAll('[data-history-filter]').forEach(function (button) {
        var active = button.dataset.historyFilter === filter;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-pressed', String(active));
      });
      return records.slice();
    }
    on(history.querySelector('.support-history-filters'), 'click', function (event) {
      var button = event.target.closest('[data-history-filter]');
      if (!button) return;
      filter = button.dataset.historyFilter;
      page = 0;
      renderHistory(records);
    });
    on(history.querySelector('.support-previous'), 'click', function () { page--; renderHistory(records); });
    on(history.querySelector('.support-next'), 'click', function () { page++; renderHistory(records); });
    on(history.querySelector('.support-history-clear'), 'click', function () {
      if (!records.length) return;
      var modal = showOverlay('Clear local records?', 'support-confirm-dialog');
      modal.appendChild(element(doc, 'p', '', 'Remove the saved preview runs from this browser?'));
      var actions = element(doc, 'div', 'support-confirm-actions');
      var cancel = element(doc, 'button', 'support-secondary', 'Cancel');
      cancel.type = 'button';
      cancel.addEventListener('click', closeOverlay);
      var confirm = element(doc, 'button', 'support-danger', 'Clear records');
      confirm.type = 'button';
      confirm.addEventListener('click', function () {
        if (typeof options.clearHistory === 'function') options.clearHistory();
        records = [];
        page = 0;
        closeOverlay();
        renderHistory(records);
      });
      actions.appendChild(cancel);
      actions.appendChild(confirm);
      modal.appendChild(actions);
      cancel.focus();
    });

    function setBootProgress(value, label) {
      var percent = Number.isFinite(Number(value)) ? Math.min(100, Math.max(0, Math.round(Number(value)))) : 0;
      boot.querySelector('.support-progress-fill').style.width = percent + '%';
      boot.querySelector('.support-progress-track').setAttribute('aria-valuenow', String(percent));
      boot.querySelector('#support-boot-percent').textContent = percent + '%';
      if (label !== undefined) boot.querySelector('#support-boot-label').textContent = String(label);
    }
    function setVersions(values) {
      values = values || {};
      Object.keys(versions).forEach(function (key) {
        if (Object.prototype.hasOwnProperty.call(values, key)) versions[key] = values[key] === null || values[key] === '' || values[key] === undefined ? 'Not received' : String(values[key]);
      });
      [boot, info].forEach(function (section) {
        section.querySelectorAll('[data-support-version]').forEach(function (field) { field.textContent = versions[field.dataset.supportVersion]; });
      });
    }
    function showBoot() {
      closeOverlay();
      setBootProgress(0, 'Preparing interface');
      navigate('boot');
    }
    renderHistory([]);
    return {
      pages: { boot: boot, info: info, history: history },
      setBootProgress: setBootProgress,
      setVersions: setVersions,
      showBoot: showBoot,
      renderHistory: renderHistory,
      hasOverlay: function () { return !overlay.hidden; },
      closeOverlay: closeOverlay,
      destroy: function () {
        listeners.forEach(function (remove) { remove(); });
        [boot, info, history].forEach(function (section) { section.remove(); });
      }
    };
  }
  return { mount: mount };
});
