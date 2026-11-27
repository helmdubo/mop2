import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseDuration, splitMinutes } from './time.js';

const accepted: [string, number][] = [
  ['1h 40m', 100],
  ['1h40m', 100],
  ['1H40M', 100],
  ['  1h   40m ', 100],
  ['1 h 40 m', 100],
  ['7h30m', 450],
  ['1h', 60],
  ['60m', 60],
  ['420m', 420],
  ['90m', 90],
  ['0h 30m', 30],
  ['1h 0m', 60],
  ['1h 59m', 119],
  ['24h', 1440],
  ['1440m', 1440],
  ['1m', 1],
];

for (const [input, minutes] of accepted) {
  test(`accepts ${JSON.stringify(input)} as ${minutes} min`, () => {
    assert.deepEqual(parseDuration(input), { ok: true, minutes });
  });
}

const badFormat = ['', '   ', '1.5', '90', '1,5h', '1.5h', 'two hours', 'h', 'm', 'hm', '1h40', '40m 1h', '1hr', '1 hour', '-1h', '+1h', '1d', '12345m', '99999999999999999999m', '1h 2m 3m'];

for (const input of badFormat) {
  test(`rejects ${JSON.stringify(input)} as a bad format`, () => {
    assert.deepEqual(parseDuration(input), { ok: false, reason: 'format' });
  });
}

test('with hours, minutes over 59 are rejected', () => {
  assert.deepEqual(parseDuration('1h 90m'), { ok: false, reason: 'minutes_over_59' });
  assert.deepEqual(parseDuration('0h 60m'), { ok: false, reason: 'minutes_over_59' });
});

test('zero time is rejected', () => {
  assert.deepEqual(parseDuration('0m'), { ok: false, reason: 'zero' });
  assert.deepEqual(parseDuration('0h'), { ok: false, reason: 'zero' });
  assert.deepEqual(parseDuration('0h 0m'), { ok: false, reason: 'zero' });
});

test('more than 24 h is rejected', () => {
  assert.deepEqual(parseDuration('24h 1m'), { ok: false, reason: 'too_long' });
  assert.deepEqual(parseDuration('1441m'), { ok: false, reason: 'too_long' });
  assert.deepEqual(parseDuration('25h'), { ok: false, reason: 'too_long' });
  assert.deepEqual(parseDuration('9999m'), { ok: false, reason: 'too_long' });
});

test('splitMinutes splits into hours and minutes', () => {
  assert.deepEqual(splitMinutes(450), { h: 7, m: 30 });
  assert.deepEqual(splitMinutes(60), { h: 1, m: 0 });
  assert.deepEqual(splitMinutes(5), { h: 0, m: 5 });
});
