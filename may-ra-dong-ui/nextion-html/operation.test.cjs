'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const op = require('./operation.js');

test('temperature colors include both exact boundaries and never interpret missing data as cold', () => {
  assert.equal(op.temperatureBand(29.999), 'cold');
  assert.equal(op.temperatureBand(30), 'normal');
  assert.equal(op.temperatureBand(37), 'normal');
  assert.equal(op.temperatureBand(37.001), 'high');
  for (const value of [null, undefined, '', NaN, Infinity]) assert.equal(op.temperatureBand(value), 'unknown');
});

test('automatic barcode scans fill 16 slots without overwriting and explicit corrections choose next empty slot', () => {
  const state = op.createState({ now: 0 });
  assert.equal(state.barcodes.length, 16);
  assert.throws(() => op.scanBarcode(state, 'BAG'), /Enable/);
  op.setBarcodeEnabled(state, true);
  for (let index = 0; index < 16; index++) {
    assert.equal(op.scanBarcode(state, 'BAG-' + index).index, index);
  }
  const before = state.barcodes.slice();
  assert.throws(() => op.scanBarcode(state, 'EXTRA'), /occupied/);
  assert.deepEqual(state.barcodes, before);
  op.recordBarcode(state, 8, 'CORRECTION');
  assert.equal(state.barcodes[8], 'CORRECTION');
  op.recordBarcode(state, 3, '');
  assert.equal(state.scanIndex, 3);
  assert.equal(op.scanBarcode(state, 'REPLACEMENT').index, 3);
  assert.equal(state.barcodes[4], 'BAG-4');
});

test('barcode indices, normalization and length checks reject malformed scans without mutating data', () => {
  const state = op.createState({ now: 0 });
  op.setBarcodeEnabled(state, true);
  for (const index of [-1, 16, 1.5, '0']) assert.throws(() => op.recordBarcode(state, index, 'X'), RangeError);
  assert.equal(op.recordBarcode(state, 0, '  BAG\t123\r\n  ').value, 'BAG 123');
  assert.throws(() => op.scanBarcode(state, '  '), /non-empty/);
  assert.throws(() => op.scanBarcode(state, 'X'.repeat(33)), /32/);
  assert.throws(() => op.scanBarcode(state, 'bad\u0000code'), /ASCII/);
  assert.throws(() => op.scanBarcode(state, 'BAG-\u00e9'), /ASCII/);
  assert.throws(() => op.scanBarcode(state, '\u00a0BAG'), /ASCII/);
  assert.equal(state.barcodes.filter(Boolean).length, 1);
  // Barcode content stays data. Browser rendering uses textContent, never innerHTML.
  assert.equal(op.normalizeBarcode('<img src=x onerror=alert(1)>'), '<img src=x onerror=alert(1)>');
});

test('timed mode requires an explicitly chosen valid duration and cannot change configuration during a run', () => {
  const state = op.createState({ now: 0 });
  op.setMode(state, 'timed');
  assert.equal(state.durationMinutes, null);
  assert.throws(() => op.startSession(state, 1000), /duration/);
  for (const duration of [null, 0, -1, 1.2, 1441, '5', NaN, Infinity]) {
    assert.throws(() => op.setDurationMinutes(state, duration), RangeError);
  }
  op.setDurationMinutes(state, 2);
  op.startSession(state, 1000);
  assert.throws(() => op.startSession(state, 1001), /already/);
  assert.throws(() => op.setMode(state, 'manual'), /Stop/);
  assert.throws(() => op.setDurationMinutes(state, 10), /Stop/);
  assert.throws(() => op.resetSession(state), /Stop/);
  assert.throws(() => op.clearBarcodes(state), /Stop/);
  assert.equal(state.remainingMs, 120000);
});

test('a late timer tick completes exactly at its deadline, captures history once, and never sends device effects', () => {
  const state = op.createState({ now: 0 });
  op.setMode(state, 'timed');
  op.setDurationMinutes(state, 1);
  op.startSession(state, 1000);
  op.tick(state, 31000);
  assert.equal(state.remainingMs, 30000);
  op.tick(state, 90000);
  assert.equal(state.status, 'complete');
  assert.equal(state.endedAt, 61000);
  assert.equal(state.elapsedMs, 60000);
  assert.equal(state.remainingMs, 0);
  assert.equal(state.history[0].reason, 'timer-complete');
  op.tick(state, 120000);
  assert.equal(op.stopSession(state, 150000), null);
  assert.equal(state.history.length, 1);
});

test('manual mode counts elapsed wall time without rewinding and stopping captures exact timestamps', () => {
  const state = op.createState({ now: 0 });
  op.startSession(state, 5000);
  op.tick(state, 65000);
  op.tick(state, 60000);
  assert.equal(state.elapsedMs, 60000);
  assert.equal(state.remainingMs, null);
  const record = op.stopSession(state, 70000);
  assert.equal(state.status, 'stopped');
  assert.equal(record.startedAt, 5000);
  assert.equal(record.endedAt, 70000);
  assert.equal(record.elapsedMs, 65000);
  assert.equal(record.reason, 'manual-stop');
  assert.equal(record.durationMinutes, null);
  assert.throws(() => op.startSession(state, 80000), /Reset/);
  op.resetSession(state);
  assert.equal(state.status, 'idle');
  assert.equal(state.history.length, 1);
});

test('barcodes can be added after starting, are snapshotted in history, and survive a session reset', () => {
  const state = op.createState({ now: 0 });
  op.setBarcodeEnabled(state, true);
  op.startSession(state, 100);
  op.scanBarcode(state, 'BAG-01');
  const record = op.stopSession(state, 300);
  assert.equal(record.startingBarcodes[0], '');
  assert.equal(record.barcodes[0], 'BAG-01');
  op.resetSession(state);
  assert.equal(state.barcodes[0], 'BAG-01');
  op.recordBarcode(state, 0, 'BAG-CORRECTED');
  assert.equal(record.barcodes[0], 'BAG-01');
  op.clearBarcodes(state);
  assert.equal(state.barcodes.filter(Boolean).length, 0);
  assert.equal(record.barcodes[0], 'BAG-01');
});

test('barcode-off sessions record empty slots while preserving drafts, and barcode mode is locked during a run', () => {
  const state = op.createState({ now: 0 });
  op.setBarcodeEnabled(state, true);
  op.scanBarcode(state, 'PREVIOUS-DRAFT');
  op.setBarcodeEnabled(state, false);
  op.startSession(state, 100);
  assert.deepEqual(state.startingBarcodes, Array(16).fill(''));
  assert.equal(state.barcodes[0], 'PREVIOUS-DRAFT');
  assert.throws(() => op.setBarcodeEnabled(state, true), /Stop/);
  assert.equal(state.barcodeEnabled, false);
  const record = op.stopSession(state, 300);
  assert.equal(record.barcodeEnabled, false);
  assert.deepEqual(record.startingBarcodes, Array(16).fill(''));
  assert.deepEqual(record.barcodes, Array(16).fill(''));
  op.resetSession(state);
  op.setBarcodeEnabled(state, true);
  assert.equal(state.barcodes[0], 'PREVIOUS-DRAFT');
});

test('history retains the newest 20 complete records and supports restarting without discarding history', () => {
  const state = op.createState({ now: 0 });
  for (let index = 0; index < 25; index++) {
    op.startSession(state, index * 1000);
    op.stopSession(state, index * 1000 + 100);
    op.resetSession(state);
  }
  assert.equal(state.history.length, 20);
  assert.equal(state.history[0].id, 25);
  assert.equal(state.history[19].id, 6);
  assert.ok(state.history.every(record => record.endedAt - record.startedAt === 100));
});

test('duration formatting and timestamp validation handle zero, long sessions, and invalid input', () => {
  assert.equal(op.formatDuration(0), '00:00');
  assert.equal(op.formatDuration(61000), '01:01');
  assert.equal(op.formatDuration(3661000), '01:01:01');
  assert.equal(op.formatDuration(null), '--:--');
  assert.throws(() => op.createState({ now: NaN }), RangeError);
  const state = op.createState({ now: 0 });
  assert.throws(() => op.startSession(state, -1), RangeError);
  assert.equal(state.status, 'idle');
});
