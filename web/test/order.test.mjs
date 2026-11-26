// Порядок строк в справочниках (web/src/order.ts). Запуск: npm test
import { order } from './load.mjs';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

const { moveUpdates, nextPosition } = order;

// Выдуманные строки справочника, уже отсортированные по позиции.
const rows = (...positions) => positions.map((position, i) => ({ id: `row-${i + 1}`, position }));
const summary = (updates) => updates.map(({ item, position }) => [item.id, position]);

describe('nextPosition', () => {
  test('the first row in an empty dictionary gets position 10', () => {
    assert.equal(nextPosition([]), 10);
  });

  test('a new row goes after the largest position, even in an unsorted list', () => {
    assert.equal(nextPosition(rows(30, 10, 20)), 40);
    assert.equal(nextPosition(rows(5)), 15);
  });
});

describe('moveUpdates', () => {
  test('moving a row up swaps its position with the row above (two writes)', () => {
    assert.deepEqual(summary(moveUpdates(rows(10, 20, 30), 2, -1)), [
      ['row-3', 20],
      ['row-2', 30],
    ]);
  });

  test('moving a row down swaps its position with the row below', () => {
    assert.deepEqual(summary(moveUpdates(rows(10, 25, 40), 0, 1)), [
      ['row-1', 25],
      ['row-2', 10],
    ]);
  });

  test('the first row cannot move up and the last cannot move down (nothing is written)', () => {
    assert.deepEqual(moveUpdates(rows(10, 20, 30), 0, -1), []);
    assert.deepEqual(moveUpdates(rows(10, 20, 30), 2, 1), []);
  });

  test('an empty list, a single row or an index outside the list writes nothing', () => {
    assert.deepEqual(moveUpdates([], 0, 1), []);
    assert.deepEqual(moveUpdates(rows(10), 0, -1), []);
    assert.deepEqual(moveUpdates(rows(10), 0, 1), []);
    assert.deepEqual(moveUpdates(rows(10, 20), 5, -1), []);
    assert.deepEqual(moveUpdates(rows(10, 20), -1, 1), []);
  });

  test('with equal positions the list is renumbered by tens and only changed rows are written', () => {
    assert.deepEqual(summary(moveUpdates(rows(10, 10, 20), 1, -1)), [
      ['row-1', 20],
      ['row-3', 30],
    ]);
  });

  test('renumbering puts the moved row in its new place', () => {
    const list = rows(0, 0, 0);
    const updates = moveUpdates(list, 0, 1);
    const positions = new Map(list.map((item) => [item.id, item.position]));
    for (const { item, position } of updates) positions.set(item.id, position);
    const shown = [...positions].sort((a, b) => a[1] - b[1]).map(([id]) => id);
    assert.deepEqual(shown, ['row-2', 'row-1', 'row-3']);
  });

  test('the list passed in is not changed', () => {
    const list = rows(10, 10, 20);
    const copy = structuredClone(list);
    moveUpdates(list, 1, -1);
    assert.deepEqual(list, copy);
  });
});
