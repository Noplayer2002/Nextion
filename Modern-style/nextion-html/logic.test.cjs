'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const logic = require('./logic.js');

test('split UART frames survive between 50 ms ticks; noise and CRLF are discarded', () => {
  const state = logic.createState();
  logic.receive(state, 'noise\r\n:W11');
  assert.equal(logic.tickUart(state), null);
  assert.equal(String.fromCharCode(...state.buffer), ':W11');
  logic.receive(state, new Uint8Array([48, 52, 48, 51, 55, 53, 13, 10]));
  assert.equal(logic.tickUart(state).value, 375);
  assert.equal(state.temperature, 375); // Original vvs1=0, not 37.5.
  assert.deepEqual(state.buffer, [13, 10]);
  assert.equal(logic.tickUart(state), null);
  assert.deepEqual(state.buffer, []);
});

test('exactly one complete packet is processed each tick', () => {
  const state = logic.createState();
  logic.receive(state, ':W11040042:W11040987');
  assert.equal(logic.tickUart(state).value, 42);
  assert.equal(state.buffer.length, 10);
  assert.equal(logic.tickUart(state).value, 987);
  assert.equal(state.buffer.length, 0);
});

test('a bad header deletes only the colon and consumes one tick', () => {
  const state = logic.createState();
  logic.receive(state, ':X11040001:W11041234');
  assert.equal(logic.tickUart(state), null);
  assert.equal(String.fromCharCode(...state.buffer), 'X11040001:W11041234');
  assert.equal(logic.tickUart(state).value, 1234);
});

test('data bytes keep the original unchecked subtract-48 arithmetic', () => {
  const state = logic.createState();
  logic.receive(state, ':W1104/09A');
  assert.equal(logic.tickUart(state).value, -893);
  assert.equal(state.temperature, -893);
});

test('other pages pause tm0; home reload resets local values and retains global UART bytes', () => {
  for (const page of ['datetime', 'network', 'calib']) {
  const state = logic.createState();
  logic.receive(state, ':W11040750');
  logic.tickUart(state);
  assert.equal(logic.toggleWifi(state), 2);
  logic.navigate(state, page);
  logic.receive(state, ':W11040250');
  assert.equal(logic.tickUart(state), null);
  assert.equal(state.buffer.length, 10);
  assert.equal(logic.toggleWifi(state), 2);
  logic.navigate(state, 'home');
  assert.equal(state.temperature, 0);
  assert.equal(state.wifiPicture, 1);
  assert.equal(logic.tickUart(state).value, 250);
  }
});

test('strict calendar validation enforces RTC years and real month lengths', () => {
  assert.equal(logic.validateDate({ year: 2000, month: 2, day: 29 }), true);
  assert.equal(logic.validateDate({ year: 2024, month: 2, day: 29 }), true);
  assert.equal(logic.validateDate({ year: 2025, month: 2, day: 29 }), false);
  assert.equal(logic.validateDate({ year: 2026, month: 4, day: 31 }), false);
  assert.equal(logic.validateDate({ year: 1999, month: 12, day: 31 }), false);
  assert.equal(logic.validateDate({ year: 2100, month: 1, day: 1 }), false);
  assert.equal(logic.validateDate({ year: 2099, month: 12, day: 31 }), true);
  assert.equal(logic.validateDate({ year: 2026, month: 0, day: 1 }), false);
  assert.equal(logic.validateDate({ year: '2026', month: 10, day: 21 }), false);
  assert.equal(logic.validateDate({ year: 2026, month: 10, day: 1.5 }), false);
});

test('RTC time validation rejects invalid or missing seconds', () => {
  assert.equal(logic.validateTime({ hour: 0, minute: 0, second: 0 }), true);
  assert.equal(logic.validateTime({ hour: 23, minute: 59, second: 59 }), true);
  assert.equal(logic.validateTime({ hour: 24, minute: 0, second: 0 }), false);
  assert.equal(logic.validateTime({ hour: 12, minute: 60, second: 0 }), false);
  assert.equal(logic.validateTime({ hour: 12, minute: 0, second: 60 }), false);
  assert.equal(logic.validateTime({ hour: 12, minute: 0 }), false);
});

test('RTC conversions use Vietnam time independent of the host timezone', () => {
  const epoch = Date.UTC(2025, 3, 26, 7, 30, 25);
  const parts = { year: 2025, month: 4, day: 26, hour: 14, minute: 30, second: 25 };
  assert.deepEqual(logic.partsFromEpoch(epoch), parts);
  assert.equal(logic.epochFromParts(parts), epoch);
  assert.equal(logic.formatHome(parts), '14:30 | 26/04/2025');
  assert.equal(logic.formatTime(parts), '14 : 30 : 25');
  assert.equal(logic.formatDate(parts), '2025 - 04 - 26');
  assert.equal(logic.epochFromParts({ ...parts, day: 31 }), null);
});

test('RTC conversion keeps midnight and date rollover correct', () => {
  const epoch = Date.UTC(2025, 11, 31, 17, 0, 0);
  const parts = { year: 2026, month: 1, day: 1, hour: 0, minute: 0, second: 0 };
  assert.deepEqual(logic.partsFromEpoch(epoch), parts);
  assert.equal(logic.epochFromParts(parts), epoch);
  assert.equal(logic.formatHome(parts), '00:00 | 01/01/2026');
});
