// Раскладка доски с рамками объектов (web/src/cards.ts: boardLayout, columnCount, seesAllCards):
// решение Founder 2026-11-27, бриф редакции 171. Данные выдуманные. Запуск: npm test
import { cards } from './load.mjs';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

const { NO_FILTERS, boardGroups, boardLayout, boardTiles, columnCount, seesAllCards } = cards;

const status = (id, category, position) => ({ id, name: id, category, position, is_archived: false });
const STATUSES = [
  status('New', 'queue', 10),
  status('In Progress', 'work', 10),
  status('In Review', 'review', 10),
  status('Done', 'done', 10),
];
const TYPES = [
  { id: 'asset', name: 'MP asset', kind: 'object' },
  { id: 'ref', name: 'ref/blockout', kind: 'stage' },
  { id: 'lod', name: 'lod00', kind: 'stage' },
  { id: 'dress', name: 'set dressing', kind: 'stage' },
  { id: 'daily', name: 'Daily', kind: 'task' },
];
const PIPELINE_STAGES = [
  { pipeline_id: 'mid', card_type_id: 'ref', position: 10, is_default: true },
  { pipeline_id: 'mid', card_type_id: 'lod', position: 20, is_default: true },
  { pipeline_id: 'mid', card_type_id: 'dress', position: 30, is_default: true },
];
const lane = (id, position, extra = {}) => ({ id, project_id: 'p1', name: id, position, is_archived: false, ...extra });
const LANES = [lane('Plant', 10), lane('Port', 20)];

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

const stage = (id, parent, type, extra = {}) =>
  card(id, { parent_id: parent, card_type_id: type, name: TYPES.find((t) => t.id === type).name, ...extra });

// Склад: три стадии (одна готова, одна в другой ячейке). Кран: объект без стадий. Ворота: стадия
// без оболочки. Дейли: задача. Башня: объект в архиве со стадией. Все — в теме Plant, кроме Ворот.
const CARDS = [
  card('Warehouse', { pipeline_id: 'mid', effective_status_id: 'In Progress' }),
  stage('w-dress', 'Warehouse', 'dress', { assignee_id: 'bob' }),
  stage('w-ref', 'Warehouse', 'ref', { status_id: 'Done', assignee_id: 'ann' }),
  stage('w-lod', 'Warehouse', 'lod', { status_id: 'In Progress', assignee_id: 'bob', cell_id: 'south' }),
  card('Crane'),
  card('Gate', { lane_id: 'Port', card_type_id: 'lod', status_id: 'In Review', cell_id: null }),
  card('Daily', { card_type_id: 'daily' }),
  card('Tower', { pipeline_id: 'mid', is_archived: true, is_on_board: false }),
  stage('t-ref', 'Tower', 'ref', { is_on_board: false }),
];

const CONTEXT = { statuses: STATUSES, types: TYPES, pipelineStages: PIPELINE_STAGES, seesAllCards: true };

function layout(list = CARDS, filters = NO_FILTERS, context = CONTEXT, lanes = LANES) {
  const groups = boardGroups(STATUSES, boardTiles(list, filters));
  return boardLayout(lanes, list, groups, filters, context);
}

const ids = (list = []) => list.map((item) => item.id);
const frameIds = (row) => row.frames.map((frame) => frame.object.id);
const looseIds = (row) => [...row.loose.values()].flat().map((item) => item.id).sort();

describe('board: object frames and loose tiles', () => {
  test('an object with stages is a frame; objects without stages, standalone stages and tasks are loose tiles', () => {
    const [plant, port] = layout();
    assert.deepEqual(frameIds(plant), ['Warehouse']);
    assert.deepEqual(looseIds(plant), ['Crane', 'Daily']);
    assert.deepEqual(frameIds(port), []);
    assert.deepEqual(looseIds(port), ['Gate']);
  });

  test('inside a frame the stages sit in their status columns, in pipeline order', () => {
    const many = [
      ...CARDS,
      stage('w-ref2', 'Warehouse', 'ref', { name: 'ref/blockout 2' }),
    ];
    const [frame] = layout(many)[0].frames;
    assert.deepEqual(ids(frame.cells.get('New')), ['w-ref2', 'w-dress']);
    assert.deepEqual(ids(frame.cells.get('In Progress')), ['w-lod']);
    assert.deepEqual(ids(frame.cells.get('Done')), ['w-ref']);
  });

  test('frames in a lane are ordered by object name', () => {
    const list = [...CARDS, card('Annex', { pipeline_id: 'mid' }), stage('a-ref', 'Annex', 'ref')];
    assert.deepEqual(frameIds(layout(list)[0]), ['Annex', 'Warehouse']);
  });

  test('the cell and responsible filters pick stages; a frame stays if at least one stage passed', () => {
    const south = layout(CARDS, { ...NO_FILTERS, cellId: 'south' })[0];
    assert.deepEqual(frameIds(south), ['Warehouse']);
    assert.deepEqual([...south.frames[0].cells.values()].flat().map((s) => s.id), ['w-lod']);
    const ann = layout(CARDS, { ...NO_FILTERS, assigneeId: 'ann' })[0];
    assert.deepEqual([...ann.frames[0].cells.values()].flat().map((s) => s.id), ['w-ref']);
    const nobody = layout(CARDS, { ...NO_FILTERS, assigneeId: 'zed' })[0];
    assert.deepEqual(frameIds(nobody), []);
  });

  test('a stage whose object row did not arrive is shown as a loose tile, without failing', () => {
    const orphan = CARDS.filter((item) => item.id !== 'Warehouse');
    const [plant] = layout(orphan);
    assert.deepEqual(frameIds(plant), []);
    assert.deepEqual(looseIds(plant), ['Crane', 'Daily', 'w-dress', 'w-lod', 'w-ref']);
  });

  test('Show archived: the archived object is a frame with its stages; without it the object is absent', () => {
    assert.equal(frameIds(layout()[0]).includes('Tower'), false);
    const [plant] = layout(CARDS, { ...NO_FILTERS, showArchived: true });
    const tower = plant.frames.find((frame) => frame.object.id === 'Tower');
    assert.ok(tower);
    assert.deepEqual([...tower.cells.values()].flat().map((s) => s.id), ['t-ref']);
  });
});

describe('board: counts', () => {
  test('N of M counts every stage of the object not in the archive, not only the filtered ones', () => {
    const [plant] = layout();
    assert.deepEqual(plant.frames[0].count, { done: 1, total: 3, shown: 3 });
    const [filtered] = layout(CARDS, { ...NO_FILTERS, cellId: 'south' });
    assert.deepEqual(filtered.frames[0].count, { done: 1, total: 3, shown: 1 });
  });

  test('an archived stage is not counted in M', () => {
    const list = [...CARDS, stage('w-old', 'Warehouse', 'ref', { is_archived: true, is_on_board: false })];
    assert.deepEqual(layout(list)[0].frames[0].count, { done: 1, total: 3, shown: 3 });
  });

  test('someone who cannot see every card gets no counter (some stages never reach him)', () => {
    const [plant] = layout(CARDS, NO_FILTERS, { ...CONTEXT, seesAllCards: false });
    assert.equal(plant.frames[0].count, null);
  });

  test('who sees every card: Team Lead, PM, Founder, not a Cell Lead or an artist', () => {
    const role = (role_key) => ({ role_key });
    assert.equal(seesAllCards({ roles: [role('pm')] }), true);
    assert.equal(seesAllCards({ roles: [role('team_lead')] }), true);
    assert.equal(seesAllCards({ roles: [role('founder')] }), true);
    assert.equal(seesAllCards({ roles: [role('cell_lead')] }), false);
    assert.equal(seesAllCards({ roles: [role('artist')] }), false);
  });

  test('lane caption: N frames and M tiles (stages in frames plus loose tiles); columns count tiles', () => {
    const rows = layout();
    assert.equal(rows[0].frames.length, 1);
    assert.equal(rows[0].tiles, 5);
    assert.equal(rows[1].frames.length, 0);
    assert.equal(rows[1].tiles, 1);
    assert.equal(columnCount(rows, 'New'), 3);
    assert.equal(columnCount(rows, 'In Progress'), 1);
    assert.equal(columnCount(rows, 'In Review'), 1);
    assert.equal(columnCount(rows, 'Done'), 1);
  });

  test('an archived lane is kept when it holds only object frames', () => {
    const lanes = [lane('Plant', 10, { is_archived: true })];
    const list = CARDS.filter((item) => item.lane_id === 'Plant' && ['Warehouse', 'w-ref'].includes(item.id));
    assert.deepEqual(layout(list, NO_FILTERS, CONTEXT, lanes).map((row) => row.lane.id), ['Plant']);
  });
});
