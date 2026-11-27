import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays, isCalendarDate, localToday, parseWorkDate, recentDays, todayInZone } from './date.js';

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

test('DD.MM.YYYY and DD.MM are accepted, with one or two digits', () => {
  assert.deepEqual(parseWorkDate('27.11.2026', TODAY), { ok: true, date: '2026-11-27' });
  assert.deepEqual(parseWorkDate('5.1.2026', TODAY), { ok: true, date: '2026-01-05' });
  assert.deepEqual(parseWorkDate('26.11', TODAY), { ok: true, date: '2026-11-26' });
  assert.deepEqual(parseWorkDate('1.11', TODAY), { ok: true, date: '2026-11-01' });
  assert.deepEqual(parseWorkDate('29.02.2024', TODAY), { ok: true, date: '2024-02-29' });
});

test('DD.MM right after New Year means the end of last year', () => {
  assert.deepEqual(parseWorkDate('30.12', '2027-01-03'), { ok: true, date: '2026-12-30' });
  assert.deepEqual(parseWorkDate('03.01', '2027-01-03'), { ok: true, date: '2027-01-03' });
});

test('DD.MM later this year is the future, not a year ago', () => {
  assert.deepEqual(parseWorkDate('28.11', TODAY), { ok: false, reason: 'future' });
  assert.deepEqual(parseWorkDate('15.12', TODAY), { ok: false, reason: 'future' });
  // Месяц назад от 3 января — это ещё прошлый год; 10 февраля прошлого года — уже нет.
  assert.deepEqual(parseWorkDate('10.02', '2027-01-03'), { ok: false, reason: 'future' });
});

test('a future day is rejected', () => {
  assert.deepEqual(parseWorkDate('2026-11-28', TODAY), { ok: false, reason: 'future' });
  assert.deepEqual(parseWorkDate('2027-01-01', TODAY), { ok: false, reason: 'future' });
  assert.deepEqual(parseWorkDate('01.01.2027', TODAY), { ok: false, reason: 'future' });
});

for (const input of [
  '2026/11/27',
  '2026-11-7',
  '26-11-27',
  'yesterday',
  '2026-02-30',
  '2025-02-29',
  '2026-13-01',
  '2026-00-10',
  '2026-11-00',
  '2026-11-27T10:00',
  '31.02',
  '29.02.2026',
  '32.01',
  '1.13',
  '27.11.26',
  '27/11',
  '27.11.',
  '.11',
]) {
  test(`rejects ${JSON.stringify(input)} as a bad date`, () => {
    assert.deepEqual(parseWorkDate(input, TODAY), { ok: false, reason: 'format' });
  });
}

test('today itself must be a calendar date', () => {
  assert.throws(() => parseWorkDate(undefined, '2026-02-30'));
  assert.equal(isCalendarDate('2026-02-28'), true);
});

test('days are counted across month and year boundaries', () => {
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(addDays('2024-03-01', -1), '2024-02-29');
  assert.equal(addDays('2027-01-01', -1), '2026-12-31');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});

test('recent days start with today and go back', () => {
  assert.deepEqual(recentDays('2027-01-02', 4), ['2027-01-02', '2027-01-01', '2026-12-31', '2026-12-30']);
  assert.equal(recentDays(TODAY, 14).length, 14);
  assert.equal(recentDays(TODAY, 14).at(-1), '2026-11-14');
});

test('today depends on the time zone: late evening in one zone is already tomorrow in another', () => {
  const lateEvening = new Date('2026-11-27T22:30:00Z');
  assert.equal(todayInZone('Europe/London', lateEvening), '2026-11-27');
  assert.equal(todayInZone('Europe/Moscow', lateEvening), '2026-11-28');
  assert.equal(todayInZone('Asia/Tokyo', lateEvening), '2026-11-28');
  assert.equal(todayInZone('America/Los_Angeles', new Date('2026-11-28T05:00:00Z')), '2026-11-27');
  // Год меняется раньше в Кирибати, позже на Гавайях.
  const newYear = new Date('2026-12-31T11:00:00Z');
  assert.equal(todayInZone('Pacific/Kiritimati', newYear), '2027-01-01');
  assert.equal(todayInZone('Pacific/Honolulu', newYear), '2026-12-31');
});

test('an unknown time zone gives no today', () => {
  assert.equal(todayInZone('Not/AZone', new Date()), null);
  assert.equal(todayInZone('', new Date()), null);
});

test('localToday formats the local date', () => {
  assert.equal(localToday(new Date(2026, 0, 5, 12, 0, 0)), '2026-01-05');
});
