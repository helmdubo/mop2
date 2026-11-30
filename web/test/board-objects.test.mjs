// Доска «все карточки плитками» (решение Founder 2026-11-27, бриф редакции 172): объект со
// стадиями — такая же плитка в столбце выведенного базой статуса (web/src/cards.ts: boardTiles,
// tileOrder, stageCount, columnCount, seesAllCards). Данные выдуманные. Запуск: npm test
import { cards } from './load.mjs';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

const {
  NO_FILTERS,
  boardGroups,
  boardRows,
  boardTiles,
  columnCount,
  compareStatuses,
  indexById,
  seesAllCards,
  stageCount,
  tileOrder,
} = cards;

const status = (id, category, position) => ({ id, name: id, category, position, is_archived: false });
const STATUSES = [
  status('New', 'queue', 10),
  status('In Progress', 'work', 10),
  status('In Review', 'review', 10),
  status('Done', 'done', 10),
];
const PIPELINE_STAGES = [
  { pipeline_id: 'mid', card_type_id: 'ref', position: 10, is_default: true },
  { pipeline_id: 'mid', card_type_id: 'lod', position: 20, is_default: true },
  { pipeline_id: 'mid', card_type_id: 'dress', position: 30, is_default: true },
];
const LANES = [
  { id: 'Plant', project_id: 'p1', name: 'Plant', position: 10, is_archived: false },
  { id: 'Port', project_id: 'p1', name: 'Port', position: 20, is_archived: false },
];

function card(id, extra = {}) {
  return {
    id,
    project_id: 'p1',
    lane_id: 'Plant',
    parent_id: null,
    card_type_id: 'asset',
    pipeline_id: null,
    name: id,
    cell_id: 'north',
    assignee_id: null,
    reviewer_id: null,
    status_id: 'New',
    is_on_hold: false,
    is_archived: false,
    discord_guild_id: null,
    discord_thread_id: null,
    created_at: '2026-11-20T10:00:00Z',
    created_by: null,
    current_reviewer_id: null,
    effective_status_id: null,
    is_on_board: true,
    ...extra,
  };
}
const stage = (id, parent, type, name, extra = {}) => card(id, { parent_id: parent, card_type_id: type, name, ...extra });

// Склад: собственный статус New, база вывела In Progress (самая отстающая стадия — в работе);
// три стадии: ref/blockout готова, lod00 в работе у bob из ячейки «Юг», set dressing на ревью.
// Кран — объект без стадий. Bunker — одиночная стадия без объекта. Башня — объект в архиве.
const CARDS = [
  card('Warehouse', { pipeline_id: 'mid', effective_status_id: 'In Progress' }),
  stage('w-dress', 'Warehouse', 'dress', 'set dressing', { status_id: 'In Review' }),
  stage('w-ref', 'Warehouse', 'ref', 'ref/blockout', { status_id: 'Done', assignee_id: 'ann' }),
  stage('w-lod', 'Warehouse', 'lod', 'lod00', { status_id: 'In Progress', assignee_id: 'bob', cell_id: 'south' }),
  card('Crane'),
  card('Bunker', { card_type_id: 'lod' }),
  card('Tower', { pipeline_id: 'mid', is_archived: true, is_on_board: false }),
  stage('t-ref', 'Tower', 'ref', 'ref/blockout', { is_on_board: false }),
];

const ids = (list = []) => list.map((item) => item.id);

function rows(list = CARDS, filters = NO_FILTERS) {
  const tiles = boardTiles(list, filters);
  return boardRows(LANES, tiles, boardGroups(STATUSES, tiles), tileOrder(indexById(list), PIPELINE_STAGES), filters.laneId);
}

describe('board: every card is a tile', () => {
  test('an object with stages goes to the column of its derived status, not its own', () => {
    const [plant] = rows();
    assert.deepEqual(ids(plant.cells.get('In Progress')), ['Warehouse', 'w-lod']);
    assert.equal(ids(plant.cells.get('New')).includes('Warehouse'), false);
  });

  test('inside a column: by top-level name; one object first, then its stages in pipeline order', () => {
    const list = [
      ...CARDS,
      card('Annex', { pipeline_id: 'mid' }),
      stage('a-dress', 'Annex', 'dress', 'set dressing'),
      stage('a-ref', 'Annex', 'ref', 'ref/blockout'),
    ];
    const [plant] = rows(list);
    // Bunker и Crane — одиночные, по своему названию; Annex — объект и затем его стадии по пайплайну.
    assert.deepEqual(ids(plant.cells.get('New')), ['Annex', 'a-ref', 'a-dress', 'Bunker', 'Crane']);
  });

  test('a filter that kept one stage keeps the object tile too; other stages stay out', () => {
    const [byBob] = rows(CARDS, { ...NO_FILTERS, assigneeId: 'bob' });
    assert.deepEqual(ids([...byBob.cells.values()].flat()), ['Warehouse', 'w-lod']);
    const [south] = rows(CARDS, { ...NO_FILTERS, cellId: 'south' });
    assert.deepEqual(ids([...south.cells.values()].flat()), ['Warehouse', 'w-lod']);
  });

  test('a stage whose object row did not arrive is still shown, by its own name', () => {
    const orphan = CARDS.filter((item) => item.id !== 'Warehouse');
    const [plant] = rows(orphan);
    assert.deepEqual(ids(plant.cells.get('In Progress')), ['w-lod']);
    assert.deepEqual(ids(plant.cells.get('Done')), ['w-ref']);
  });

  test('Show archived: the archived object and its stage appear only with the tick', () => {
    assert.equal(ids(boardTiles(CARDS, NO_FILTERS)).includes('Tower'), false);
    const archived = ids(boardTiles(CARDS, { ...NO_FILTERS, showArchived: true }));
    assert.ok(archived.includes('Tower') && archived.includes('t-ref'));
  });

  test('column and lane counts include the object tiles', () => {
    const all = rows();
    assert.equal(all[0].count, 6);
    assert.equal(columnCount(all, 'New'), 2);
    assert.equal(columnCount(all, 'In Progress'), 2);
    assert.equal(columnCount(all, 'In Review'), 1);
    assert.equal(columnCount(all, 'Done'), 1);
  });
});

describe('board: column order is the one the database uses for the slowest stage', () => {
  test('inside a category: position, then name by code points (as collate "C"), then id', () => {
    const list = [
      { ...status('x3', 'queue', 15), name: 'alpha' },
      { ...status('x2', 'queue', 15), name: 'Beta' },
      { ...status('x1', 'queue', 15), name: 'Beta' },
      status('New', 'queue', 10),
      { ...status('Old', 'queue', 12), is_archived: true },
    ];
    const tile = card('t', { status_id: 'Old' });
    const [queue] = boardGroups(list, [tile]);
    // Заглавная B раньше строчной a, как в базе; статус в архиве — на своём месте по position.
    assert.deepEqual(queue.statuses.map((s) => s.id), ['New', 'Old', 'x1', 'x2', 'x3']);
    assert.equal(compareStatuses(list[1], list[2]) > 0, true);
  });
});

describe('board: stages done on the object tile', () => {
  test('N of M counts every stage of the object not in the archive', () => {
    const list = [...CARDS, stage('w-old', 'Warehouse', 'ref', 'ref/blockout', { is_archived: true, status_id: 'Done' })];
    assert.deepEqual(stageCount(list[0], list, STATUSES, true), { done: 1, total: 3 });
  });

  test('the count does not shrink when a filter hides some stages', () => {
    const shown = boardTiles(CARDS, { ...NO_FILTERS, assigneeId: 'bob' });
    assert.equal(shown.length, 2);
    assert.deepEqual(stageCount(CARDS[0], CARDS, STATUSES, true), { done: 1, total: 3 });
  });

  test('no counter for someone who cannot see every card, for a stage, or for an object without stages', () => {
    assert.equal(stageCount(CARDS[0], CARDS, STATUSES, false), null);
    assert.equal(stageCount(CARDS[1], CARDS, STATUSES, true), null);
    assert.equal(stageCount(CARDS[4], CARDS, STATUSES, true), null);
  });

  test('who sees every card: Team Lead, PM, Founder; not a Cell Lead or an artist', () => {
    const me = (role_key) => ({ roles: [{ role_key }] });
    assert.equal(seesAllCards(me('pm')), true);
    assert.equal(seesAllCards(me('team_lead')), true);
    assert.equal(seesAllCards(me('founder')), true);
    assert.equal(seesAllCards(me('cell_lead')), false);
    assert.equal(seesAllCards(me('artist')), false);
  });
});
