// Словарь и форматирование (web/src/i18n). Пояс закреплён в load.mjs. Запуск: npm test
import { en, i18n, PINNED_TIME_ZONE, plainSpaces } from './load.mjs';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

const { compareText, formatDate, formatDateTime, formatNumber, isMessageKey, regionName, t, tOr, tPlural } = i18n;

describe('i18n: texts', () => {
  test('the interface is in English (Founder decision), not in another locale', () => {
    assert.equal(i18n.LOCALE, 'en');
  });

  test('t returns the dictionary text and fills {placeholders}', () => {
    assert.equal(t('common.records.other'), en['common.records.other']);
    assert.equal(t('period.closed', { from: 'A', to: 'B' }), 'from A to B');
    assert.equal(t('common.optional', { label: 'Note', unused: 'x' }), 'Note (optional)');
  });

  test('a value the code forgot to pass stays visible as {name} instead of disappearing', () => {
    assert.equal(t('period.closed', { from: 'A' }), 'from A to {to}');
    assert.equal(t('period.closed'), en['period.closed']);
  });

  test('numbers and zero are substituted as text', () => {
    assert.equal(t('common.optional', { label: 0 }), '0 (optional)');
  });

  test('tOr uses the dictionary when the key exists and the fallback otherwise', () => {
    assert.equal(tOr('role.pm', 'Fallback'), en['role.pm']);
    assert.equal(tOr('role.invented', 'Fallback'), 'Fallback');
    assert.equal(tOr('period.open', 'Fallback', { from: 'A' }), 'from A, open-ended');
  });

  test('isMessageKey knows only dictionary keys, not object methods', () => {
    assert.equal(isMessageKey('role.pm'), true);
    assert.equal(isMessageKey('role.invented'), false);
    assert.equal(isMessageKey('toString'), false);
    assert.equal(isMessageKey('__proto__'), false);
  });

  test('tPlural picks the singular for one and the plural otherwise, with a formatted count', () => {
    assert.equal(tPlural('common.records', 1), '1 record');
    assert.equal(tPlural('common.records', 0), '0 records');
    assert.equal(tPlural('common.records', 2), '2 records');
    assert.equal(tPlural('common.records', 12345), '12,345 records');
  });
});

describe('i18n: numbers, dates, countries', () => {
  test(`the tests run in the pinned time zone ${PINNED_TIME_ZONE}`, () => {
    assert.equal(Intl.DateTimeFormat().resolvedOptions().timeZone, PINNED_TIME_ZONE);
  });

  test('numbers use English grouping', () => {
    assert.equal(formatNumber(1234567.5), '1,234,567.5');
    assert.equal(formatNumber(0), '0');
  });

  test('a date without time keeps its day in a time zone west of UTC', () => {
    assert.equal(plainSpaces(formatDate('2026-03-01')), 'Mar 1, 2026');
    assert.equal(plainSpaces(formatDate('2026-12-31')), 'Dec 31, 2026');
  });

  test('a timestamp passed as a date shows its calendar day as written', () => {
    assert.equal(plainSpaces(formatDate('2026-03-01T23:30:00+00:00')), 'Mar 1, 2026');
  });

  test('an empty or unreadable date is shown as is', () => {
    assert.equal(formatDate(''), '');
    assert.equal(formatDate(null), '');
    assert.equal(formatDate(undefined), '');
    assert.equal(formatDate('soon'), 'soon');
  });

  test('a moment from the database is shown in local time', () => {
    assert.equal(plainSpaces(formatDateTime('2026-03-01T05:30:00Z')), 'Feb 28, 2026, 7:30 PM');
    assert.equal(formatDateTime('not a moment'), 'not a moment');
  });

  test('country names come from the browser; unknown or broken codes give nothing', () => {
    assert.equal(regionName('FR'), 'France');
    assert.equal(regionName('QZ'), undefined);
    assert.equal(regionName('not-a-code'), undefined);
  });

  test('texts compare in English alphabetical order', () => {
    assert.ok(compareText('apple', 'Banana') < 0);
    assert.ok(compareText('b', 'a') > 0);
    assert.equal(compareText('same', 'same'), 0);
  });
});
