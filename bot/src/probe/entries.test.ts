import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_PEOPLE, PER_PERSON, checkEntry, checkTimeAndComment, createEntryStore, entryChanges } from './entries.js';

// Выдуманные номера Discord.
const ANNA = '400000000000000011';
const BORIS = '400000000000000012';

const value = (n: number) => ({ minutes: n, date: '2026-11-27', comment: `entry ${n}` });

test('the store keeps at most 25 entries per person, newest first', () => {
  const store = createEntryStore();
  assert.equal(PER_PERSON, 25);
  for (let n = 1; n <= 30; n += 1) store.add(ANNA, value(n));
  const list = store.list(ANNA);
  assert.equal(list.length, 25);
  assert.equal(list[0]?.minutes, 30);
  assert.equal(list.at(-1)?.minutes, 6);
});

test('the limit is per person: one person filling the list does not push out another', () => {
  const store = createEntryStore();
  store.add(BORIS, value(1));
  for (let n = 1; n <= 30; n += 1) store.add(ANNA, value(n));
  assert.equal(store.list(BORIS).length, 1);
});

test('the store forgets the person who wrote longest ago when too many people are kept', () => {
  assert.ok(MAX_PEOPLE >= 100);
  const store = createEntryStore({ maxPeople: 2 });
  store.add('1', value(1));
  store.add('2', value(2));
  store.add('1', value(3));
  store.add('3', value(4));
  assert.equal(store.list('2').length, 0);
  assert.equal(store.list('1').length, 2);
  assert.equal(store.list('3').length, 1);
});

test('an entry is found only by its owner', () => {
  const store = createEntryStore();
  const entry = store.add(ANNA, value(60));
  assert.equal(store.get(ANNA, entry.id)?.minutes, 60);
  assert.equal(store.get(BORIS, entry.id), undefined);
  assert.equal(store.update(BORIS, entry.id, value(5)), undefined);
  assert.equal(store.voidEntry(BORIS, entry.id), undefined);
  assert.equal(store.get(ANNA, entry.id)?.voided, false);
  assert.equal(store.get(ANNA, entry.id)?.minutes, 60);
});

test('ids are random and say nothing about the owner', () => {
  const store = createEntryStore();
  const a = store.add(ANNA, value(1));
  const b = store.add(ANNA, value(2));
  assert.notEqual(a.id, b.id);
  assert.ok(!a.id.includes(ANNA));
  assert.ok(a.id.length <= 100 - 'probe:entry-form:'.length);
});

test('update returns before and after; void keeps the entry and blocks further changes', () => {
  const store = createEntryStore();
  const entry = store.add(ANNA, value(60));
  const result = store.update(ANNA, entry.id, { minutes: 90, date: '2026-11-26', comment: 'x' });
  assert.equal(result?.before.minutes, 60);
  assert.equal(result?.after.minutes, 90);
  const voided = store.voidEntry(ANNA, entry.id);
  assert.equal(voided?.voided, true);
  assert.equal(store.list(ANNA).length, 1);
  assert.equal(store.voidEntry(ANNA, entry.id), undefined);
  assert.equal(store.update(ANNA, entry.id, value(1)), undefined);
  assert.equal(store.get(ANNA, entry.id)?.minutes, 90);
});

test('entries handed out cannot be changed from outside', () => {
  const store = createEntryStore();
  const entry = store.add(ANNA, value(60));
  assert.throws(() => {
    (entry as { minutes: number }).minutes = 1;
  });
  store.list(ANNA).pop();
  assert.equal(store.list(ANNA).length, 1);
});

test('the entry check uses the /logwork rules', () => {
  const today = '2026-11-27';
  assert.deepEqual(checkEntry({ time: '1h 40m', comment: ' crate ', date: null }, today), {
    ok: true,
    value: { minutes: 100, comment: 'crate', date: today },
  });
  assert.deepEqual(checkEntry({ time: '1h', comment: 'c', date: '26.11' }, today), {
    ok: true,
    value: { minutes: 60, comment: 'c', date: '2026-11-26' },
  });
  assert.deepEqual(checkEntry({ time: '1h 90m', comment: 'c', date: null }, today), { ok: false, reason: 'minutes_over_59' });
  assert.deepEqual(checkEntry({ time: '25h', comment: 'c', date: null }, today), { ok: false, reason: 'too_long' });
  assert.deepEqual(checkEntry({ time: '0m', comment: 'c', date: null }, today), { ok: false, reason: 'zero' });
  assert.deepEqual(checkEntry({ time: '1h', comment: '\n ', date: null }, today), { ok: false, reason: 'comment_empty' });
  assert.deepEqual(checkEntry({ time: '1h', comment: 'c', date: '2026-11-28' }, today), { ok: false, reason: 'date_future' });
  assert.deepEqual(checkEntry({ time: '1h', comment: 'c', date: 'yesterday' }, today), { ok: false, reason: 'date_format' });
  assert.deepEqual(checkTimeAndComment('2', 'c'), { ok: false, reason: 'format' });
});

test('changes list only what changed, in a fixed order', () => {
  const before = { minutes: 60, date: '2026-11-26', comment: 'a' };
  assert.deepEqual(entryChanges(before, before), []);
  assert.deepEqual(entryChanges(before, { minutes: 90, date: '2026-11-26', comment: 'b' }), [
    { field: 'minutes', was: 60, became: 90 },
    { field: 'comment', was: 'a', became: 'b' },
  ]);
  assert.deepEqual(entryChanges(before, { ...before, date: '2026-11-20' }), [
    { field: 'date', was: '2026-11-26', became: '2026-11-20' },
  ]);
});
