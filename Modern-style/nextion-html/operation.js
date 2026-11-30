(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.NextionOperation = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Local UI simulation. These methods do not send commands to the controller.
  var SLOT_COUNT = 16;
  var HISTORY_LIMIT = 20;
  var MIN_DURATION_MINUTES = 1;
  var MAX_DURATION_MINUTES = 1440;

  function timestamp(value) {
    var result = value === undefined ? Date.now() : value;
    if (typeof result !== 'number' || !Number.isFinite(result) || result < 0) {
      throw new RangeError('Time must be a finite, non-negative timestamp.');
    }
    return result;
  }

  function createState(options) {
    options = options || {};
    var now = timestamp(options.now);
    return {
      barcodeEnabled: false,
      mode: 'manual',
      durationMinutes: null,
      barcodes: Array(SLOT_COUNT).fill(''),
      scanIndex: 0,
      status: 'idle',
      startedAt: null,
      endedAt: null,
      elapsedMs: 0,
      remainingMs: null,
      createdAt: now,
      history: [],
      lastRecord: null,
      sequence: 0,
      currentId: null,
      startingBarcodes: null
    };
  }

  function requireConfigurable(state) {
    if (state.status === 'running') throw new Error('Stop the current session before changing its configuration.');
  }

  function setBarcodeEnabled(state, enabled) {
    requireConfigurable(state);
    if (typeof enabled !== 'boolean') throw new TypeError('Barcode enabled must be a boolean.');
    state.barcodeEnabled = enabled;
    return state;
  }

  function setMode(state, mode) {
    requireConfigurable(state);
    if (mode !== 'manual' && mode !== 'timed') throw new RangeError('Mode must be manual or timed.');
    state.mode = mode;
    state.remainingMs = mode === 'timed' && validDuration(state.durationMinutes)
      ? state.durationMinutes * 60000 : null;
    return state;
  }

  function validDuration(value) {
    return Number.isInteger(value) && value >= MIN_DURATION_MINUTES && value <= MAX_DURATION_MINUTES;
  }

  function setDurationMinutes(state, value) {
    requireConfigurable(state);
    if (!validDuration(value)) throw new RangeError('Duration must be an integer from 1 to 1440 minutes.');
    state.durationMinutes = value;
    if (state.mode === 'timed') state.remainingMs = value * 60000;
    return state;
  }

  function slotIndex(index) {
    if (!Number.isInteger(index) || index < 0 || index >= SLOT_COUNT) {
      throw new RangeError('Barcode slot must be an integer from 0 to 15.');
    }
    return index;
  }

  function normalizeBarcode(value) {
    if (typeof value !== 'string') throw new TypeError('Barcode must be a string.');
    // Controls cannot enter the barcode. The UI must still use textContent for output.
    var normalized = value.replace(/[ \t\r\n\f\v]+/g, ' ').replace(/^ +| +$/g, '');
    if (/[^\x20-\x7e]/.test(normalized)) {
      throw new RangeError('Barcode must contain printable ASCII characters.');
    }
    if (normalized.length > 32) throw new RangeError('Barcode is limited to 32 characters.');
    return normalized;
  }

  function nextEmptyIndex(state, afterIndex) {
    var start = afterIndex === undefined ? state.scanIndex : (slotIndex(afterIndex) + 1) % SLOT_COUNT;
    if (start === null) start = 0;
    for (var offset = 0; offset < SLOT_COUNT; offset += 1) {
      var index = (start + offset) % SLOT_COUNT;
      if (!state.barcodes[index]) return index;
    }
    return null;
  }

  function recordBarcode(state, index, value) {
    slotIndex(index);
    if (!state.barcodeEnabled) throw new Error('Enable barcode scanning before entering a barcode.');
    var normalized = normalizeBarcode(value);
    // Naming a slot explicitly permits correcting that slot. Automatic scanning never replaces one.
    state.barcodes[index] = normalized;
    state.scanIndex = nextEmptyIndex(state, index);
    return { index: index, value: normalized, nextIndex: state.scanIndex };
  }

  function scanBarcode(state, value) {
    if (!state.barcodeEnabled) throw new Error('Enable barcode scanning before entering a barcode.');
    var normalized = normalizeBarcode(value);
    if (!normalized) throw new RangeError('Scan a non-empty barcode.');
    var index = nextEmptyIndex(state);
    if (index === null) throw new Error('All 16 barcode slots are occupied. Select a slot to replace it.');
    return recordBarcode(state, index, normalized);
  }

  function clearBarcodes(state) {
    if (state.status === 'running') throw new Error('Stop the current session before clearing barcodes.');
    state.barcodes.fill('');
    state.scanIndex = 0;
    return state;
  }

  function temperatureBand(value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return 'unknown';
    if (value < 30) return 'cold';
    if (value > 37) return 'high';
    return 'normal';
  }

  function startSession(state, now) {
    if (state.status === 'running') throw new Error('The session is already running.');
    if (state.status !== 'idle') throw new Error('Reset the finished session before starting another.');
    if (state.mode === 'timed' && !validDuration(state.durationMinutes)) {
      throw new RangeError('Choose a valid duration before starting timed mode.');
    }
    var startedAt = timestamp(now);
    state.status = 'running';
    state.startedAt = startedAt;
    state.endedAt = null;
    state.elapsedMs = 0;
    state.remainingMs = state.mode === 'timed' ? state.durationMinutes * 60000 : null;
    state.currentId = ++state.sequence;
    state.startingBarcodes = state.barcodeEnabled ? state.barcodes.slice() : Array(SLOT_COUNT).fill('');
    state.lastRecord = null;
    return state;
  }

  function finishSession(state, endedAt, reason) {
    var record = {
      id: state.currentId,
      startedAt: state.startedAt,
      endedAt: endedAt,
      mode: state.mode,
      durationMinutes: state.mode === 'timed' ? state.durationMinutes : null,
      elapsedMs: state.elapsedMs,
      reason: reason,
      barcodeEnabled: state.barcodeEnabled,
      startingBarcodes: state.startingBarcodes.slice(),
      barcodes: state.barcodeEnabled ? state.barcodes.slice() : Array(SLOT_COUNT).fill('')
    };
    state.endedAt = endedAt;
    state.status = reason === 'timer-complete' ? 'complete' : 'stopped';
    state.lastRecord = record;
    state.history.unshift(record);
    if (state.history.length > HISTORY_LIMIT) state.history.length = HISTORY_LIMIT;
    return record;
  }

  function tick(state, now) {
    if (state.status !== 'running') return state;
    var current = timestamp(now);
    // A suspended tab catches up from wall time; a backward clock change cannot rewind the counter.
    state.elapsedMs = Math.max(state.elapsedMs, current - state.startedAt, 0);
    if (state.mode === 'timed') {
      var targetMs = state.durationMinutes * 60000;
      state.elapsedMs = Math.min(state.elapsedMs, targetMs);
      state.remainingMs = Math.max(0, targetMs - state.elapsedMs);
      if (state.remainingMs === 0) finishSession(state, state.startedAt + targetMs, 'timer-complete');
    }
    return state;
  }

  function stopSession(state, now, reason) {
    if (state.status !== 'running') return null;
    var current = timestamp(now);
    tick(state, current);
    if (state.status !== 'running') return state.lastRecord;
    var end = Math.max(current, state.startedAt + state.elapsedMs);
    return finishSession(state, end, typeof reason === 'string' && reason.trim() ? reason.trim() : 'manual-stop');
  }

  function resetSession(state) {
    if (state.status === 'running') throw new Error('Stop the current session before resetting it.');
    state.status = 'idle';
    state.startedAt = null;
    state.endedAt = null;
    state.elapsedMs = 0;
    state.remainingMs = state.mode === 'timed' && validDuration(state.durationMinutes)
      ? state.durationMinutes * 60000 : null;
    state.currentId = null;
    state.startingBarcodes = null;
    state.lastRecord = null;
    state.scanIndex = nextEmptyIndex(state);
    return state;
  }

  function formatDuration(ms) {
    if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '--:--';
    var seconds = Math.floor(ms / 1000);
    var minutes = Math.floor(seconds / 60);
    var remainder = String(seconds % 60).padStart(2, '0');
    if (minutes < 60) return String(minutes).padStart(2, '0') + ':' + remainder;
    return String(Math.floor(minutes / 60)).padStart(2, '0') + ':'
      + String(minutes % 60).padStart(2, '0') + ':' + remainder;
  }

  return {
    SLOT_COUNT: SLOT_COUNT,
    HISTORY_LIMIT: HISTORY_LIMIT,
    MIN_DURATION_MINUTES: MIN_DURATION_MINUTES,
    MAX_DURATION_MINUTES: MAX_DURATION_MINUTES,
    createState: createState,
    setBarcodeEnabled: setBarcodeEnabled,
    setMode: setMode,
    setDurationMinutes: setDurationMinutes,
    validDuration: validDuration,
    normalizeBarcode: normalizeBarcode,
    recordBarcode: recordBarcode,
    scanBarcode: scanBarcode,
    nextEmptyIndex: nextEmptyIndex,
    clearBarcodes: clearBarcodes,
    temperatureBand: temperatureBand,
    startSession: startSession,
    tick: tick,
    stopSession: stopSession,
    resetSession: resetSession,
    formatDuration: formatDuration
  };
});
