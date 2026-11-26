import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isCalendarDate, localToday, parseWorkDate } from './date.js';

const TODAY = '2026-11-27';

test('no date means today', () => {
  assert.deepEqual(parseWorkDate(undefined, TODAY), { ok: true, date: TODAY });
  assert.deepEqual(parseWorkDate(null, TODAY), { ok: true, date: TODAY });
  assert.deepEqual(parseWorkDate('  ', TODAY), { ok: true, date: TODAY });
});

test('today and past days are accepted', () => {
  assert.deepEqual(parseWorkDate('2026-11-27', TODAY), { ok: true, date: '2026-11-27' });
  assert.deepEqual(parseWorkDate(' 2026-11-24 ', TODAY), { ok: true, date: '2026-11-24' });
  assert.deepEqual(parseWorkDate('2025-12-31', TODAY), { ok: true, date: '2025-12-31' });
  assert.deepEqual(parseWorkDate('2024-02-29', TODAY), { ok: true, date: '2024-02-29' });
});

test('a future day is rejected', () => {
  assert.deepEqual(parseWorkDate('2026-11-28', TODAY), { ok: false, reason: 'future' });
  assert.deepEqual(parseWorkDate('2027-01-01', TODAY), { ok: false, reason: 'future' });
});

for (const input of ['27.11.2026', '2026/11/27', '2026-11-7', '26-11-27', 'yesterday', '2026-02-30', '2025-02-29', '2026-13-01', '2026-00-10', '2026-11-00', '2026-11-27T10:00']) {
  test(`rejects ${JSON.stringify(input)} as a bad date`, () => {
    assert.deepEqual(parseWorkDate(input, TODAY), { ok: false, reason: 'format' });
  });
}

test('today itself must be a calendar date', () => {
  assert.throws(() => parseWorkDate(undefined, '2026-02-30'));
  assert.equal(isCalendarDate('2026-02-28'), true);
});

test('localToday formats the local date', () => {
  assert.equal(localToday(new Date(2026, 0, 5, 12, 0, 0)), '2026-01-05');
});
