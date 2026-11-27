import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Entry } from '../probe/entries.js';
import { DAYS_SUGGESTED, dayChoices, dayName, entryChoices, entryLabel } from './choices.js';

const TODAY = '2026-11-27';

const entry = (id: string, minutes: number, date: string, comment: string, voided = false): Entry => ({
  id,
  ownerId: '400000000000000011',
  minutes,
  date,
  comment,
  voided,
});

test('a day is named like Fri 27 Nov', () => {
  assert.equal(dayName('2026-11-27'), 'Fri 27 Nov');
  assert.equal(dayName('2027-01-01'), 'Fri 1 Jan');
});

test('day suggestions: today, yesterday, then 12 more days, newest first', () => {
  const choices = dayChoices(TODAY, '');
  assert.equal(DAYS_SUGGESTED, 14);
  assert.equal(choices.length, 14);
  assert.deepEqual(choices.slice(0, 3), [
    { name: 'Today · Fri 27 Nov', value: '2026-11-27' },
    { name: 'Yesterday · Thu 26 Nov', value: '2026-11-26' },
    { name: 'Wed 25 Nov', value: '2026-11-25' },
  ]);
  assert.deepEqual(choices.at(-1), { name: 'Sat 14 Nov', value: '2026-11-14' });
});

test('day suggestions cross month and year boundaries', () => {
  const choices = dayChoices('2027-01-02', '');
  assert.deepEqual(
    choices.slice(0, 4).map((c) => c.value),
    ['2027-01-02', '2027-01-01', '2026-12-31', '2026-12-30'],
  );
  assert.equal(choices[2]?.name, 'Thu 31 Dec');
  assert.deepEqual(
    dayChoices('2026-03-02', '').slice(0, 3).map((c) => c.name),
    ['Today · Mon 2 Mar', 'Yesterday · Sun 1 Mar', 'Sat 28 Feb'],
  );
});

test('typing narrows day suggestions by day number, month or weekday', () => {
  const days = (typed: string, today = TODAY) => dayChoices(today, typed).map((c) => c.value.slice(8));
  assert.deepEqual(days('2'), ['27', '26', '25', '24', '23', '22', '21', '20']);
  assert.deepEqual(days('1'), ['19', '18', '17', '16', '15', '14']);
  assert.deepEqual(days('19'), ['19']);
  assert.deepEqual(days('nov').length, 14);
  assert.deepEqual(dayChoices(TODAY, 'mon').map((c) => c.value), ['2026-11-23', '2026-11-16']);
  assert.deepEqual(dayChoices(TODAY, 'yest').map((c) => c.value), ['2026-11-26']);
  assert.deepEqual(dayChoices(TODAY, 'tod').map((c) => c.value), ['2026-11-27']);
  assert.deepEqual(dayChoices('2027-01-02', 'dec').map((c) => c.value).slice(0, 2), ['2026-12-31', '2026-12-30']);
  assert.deepEqual(dayChoices(TODAY, 'fri 20').map((c) => c.value), ['2026-11-20']);
  assert.deepEqual(dayChoices(TODAY, 'oct'), []);
});

test('a typed date the bot can read is the only suggestion; a future one gives none', () => {
  assert.deepEqual(dayChoices(TODAY, '20.10'), [{ name: 'Tue 20 Oct', value: '2026-10-20' }]);
  assert.deepEqual(dayChoices(TODAY, '2026-11-26'), [{ name: 'Yesterday · Thu 26 Nov', value: '2026-11-26' }]);
  assert.deepEqual(dayChoices(TODAY, '27.11.2026'), [{ name: 'Today · Fri 27 Nov', value: '2026-11-27' }]);
  assert.deepEqual(dayChoices(TODAY, '28.11'), []);
  assert.deepEqual(dayChoices(TODAY, '2026-12-01'), []);
});

test('the entry label is day, short time and the first words of the comment, within 100 characters', () => {
  assert.equal(entryLabel(entry('a', 210, '2026-11-26', 'blockout of the crate')), 'Thu 26 Nov · 3h 30m · blockout of the crate');
  assert.equal(entryLabel(entry('a', 60, '2026-11-26', 'x')), 'Thu 26 Nov · 1h · x');
  assert.equal(entryLabel(entry('a', 45, '2026-11-26', 'x')), 'Thu 26 Nov · 45m · x');
  const long = entryLabel(entry('a', 90, '2026-11-26', `fixed ${'the lods of the crate '.repeat(10)}\nand more`));
  assert.ok(long.length <= 100, `${long.length}`);
  assert.ok(long.startsWith('Thu 26 Nov · 1h 30m · fixed the lods'));
  assert.ok(long.endsWith('…'));
  assert.ok(!long.includes('\n'));
});

test('entry suggestions skip voided entries, keep the store order and narrow by date, time or words', () => {
  const entries = [
    entry('e3', 45, '2026-11-27', 'daily sync'),
    entry('e2', 30, '2026-11-26', 'old', true),
    entry('e1', 210, '2026-11-26', 'blockout of the crate'),
  ];
  assert.deepEqual(entryChoices(entries, '').map((c) => c.value), ['e3', 'e1']);
  assert.deepEqual(entryChoices(entries, 'crate').map((c) => c.value), ['e1']);
  assert.deepEqual(entryChoices(entries, 'thu').map((c) => c.value), ['e1']);
  assert.deepEqual(entryChoices(entries, '26').map((c) => c.value), ['e1']);
  assert.deepEqual(entryChoices(entries, '45m').map((c) => c.value), ['e3']);
  assert.deepEqual(entryChoices(entries, 'old'), []);
});

test('at most 25 entry suggestions', () => {
  const many = Array.from({ length: 40 }, (_, i) => entry(`e${i}`, 60, '2026-11-27', 'c'));
  assert.equal(entryChoices(many, '').length, 25);
});
