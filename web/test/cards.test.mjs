// Чистая логика экранов «Work» (web/src/cards.ts): доска, дерево, фильтры, кнопки по ролям,
// кого предлагать в списках. Данные выдуманные. Запуск: npm test
import { cards } from './load.mjs';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

const {
  ANY,
  NONE,
  NO_FILTERS,
  assigneeCandidates,
  boardGroups,
  boardRows,
  boardTiles,
  canCreateCards,
  cardHistory,
  cardRights,
  creatableCells,
  holdReason,
  indexById,
  isArtistOnly,
  laneTable,
  memberCandidates,
  tileOrder,
  pickProject,
  pmCandidates,
  reviewerCandidates,
  threadUrl,
  tileLabel,
} = cards;

// ---------------------------------------------------------------------------------------------
// Выдуманные справочники
// ---------------------------------------------------------------------------------------------

const status = (id, category, position, extra = {}) => ({ id, name: id, category, position, is_archived: false, ...extra });
const STATUSES = [
  status('Done', 'done', 10),
  status('Ready', 'queue', 20),
  status('New', 'queue', 10),
  status('In Review', 'review', 10),
  status('In Progress', 'work', 10),
  status('Old work', 'work', 5, { is_archived: true }),
];

const lane = (id, position, extra = {}) => ({ id, project_id: 'p1', name: id, position, is_archived: false, ...extra });
const LANES = [lane('Port', 20), lane('Plant', 10), lane('Old lane', 30, { is_archived: true })];

const TYPES = [
  { id: 'asset', name: 'MP asset', kind: 'object' },
  { id: 'ref', name: 'ref/blockout', kind: 'stage' },
  { id: 'lod', name: 'lod00', kind: 'stage' },
  { id: 'dress', name: 'set dressing', kind: 'stage' },
  { id: 'extra', name: 'cleanup', kind: 'stage' },
  { id: 'daily', name: 'Daily', kind: 'task' },
];

const PIPELINE_STAGES = [
  { pipeline_id: 'mid', card_type_id: 'lod', position: 20, is_default: true },
  { pipeline_id: 'mid', card_type_id: 'ref', position: 10, is_default: true },
  { pipeline_id: 'mid', card_type_id: 'dress', position: 30, is_default: false },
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

// Склад — объект со стадиями (статус выводит база: In Progress); Кран — объект без стадий;
// Ворота — стадия без оболочки в другой теме; Башня — объект в архиве со стадией.
const CARDS = [
  card('Warehouse', { pipeline_id: 'mid', effective_status_id: 'In Progress' }),
  card('W-ref', { parent_id: 'Warehouse', card_type_id: 'ref', name: 'ref/blockout', status_id: 'Done', assignee_id: 'ann' }),
  card('W-lod', { parent_id: 'Warehouse', card_type_id: 'lod', name: 'lod00', status_id: 'In Progress', assignee_id: 'bob', is_on_hold: true }),
  card('Crane', { status_id: 'Ready', cell_id: 'south', assignee_id: 'cid' }),
  card('Gate', { lane_id: 'Port', card_type_id: 'lod', status_id: 'In Review', cell_id: null }),
  card('Tower', { pipeline_id: 'mid', is_archived: true, is_on_board: false }),
  card('T-ref', { parent_id: 'Tower', card_type_id: 'ref', name: 'ref/blockout', is_on_board: false }),
];

const ids = (list) => list.map((item) => item.id);
const order = (list) => tileOrder(indexById(list), PIPELINE_STAGES);
const label = (list) => {
  const byId = indexById(list);
  const types = indexById(TYPES);
  return (item) => tileLabel(item, byId, types);
};

// ---------------------------------------------------------------------------------------------
// Доска
// ---------------------------------------------------------------------------------------------

describe('board tiles', () => {
  test('every card is a tile: objects with stages, their stages, loose cards; archived ones are hidden', () => {
    assert.deepEqual(ids(boardTiles(CARDS, NO_FILTERS)).sort(), ['Crane', 'Gate', 'W-lod', 'W-ref', 'Warehouse']);
  });

  test('with Show archived the archived object and its stage are tiles too', () => {
    const tiles = ids(boardTiles(CARDS, { ...NO_FILTERS, showArchived: true })).sort();
    assert.deepEqual(tiles, ['Crane', 'Gate', 'T-ref', 'Tower', 'W-lod', 'W-ref', 'Warehouse']);
  });

  test('the viewer sees the object tile and only the stages that reach him (artist sees his stage)', () => {
    const watcherView = [card('Warehouse', { pipeline_id: 'mid', effective_status_id: 'In Progress' })];
    assert.deepEqual(ids(boardTiles(watcherView, NO_FILTERS)), ['Warehouse']);
    const artistView = CARDS.filter((item) => ['Warehouse', 'W-lod'].includes(item.id));
    assert.deepEqual(ids(boardTiles(artistView, NO_FILTERS)).sort(), ['W-lod', 'Warehouse']);
  });

  test('filters by lane, cell (including "no cell") and responsible person (including "not assigned")', () => {
    assert.deepEqual(ids(boardTiles(CARDS, { ...NO_FILTERS, laneId: 'Port' })), ['Gate']);
    assert.deepEqual(ids(boardTiles(CARDS, { ...NO_FILTERS, cellId: 'south' })), ['Crane']);
    assert.deepEqual(ids(boardTiles(CARDS, { ...NO_FILTERS, cellId: NONE })), ['Gate']);
    // Фильтр, оставивший стадию, оставляет и плитку её объекта.
    assert.deepEqual(ids(boardTiles(CARDS, { ...NO_FILTERS, assigneeId: 'bob' })), ['Warehouse', 'W-lod']);
    assert.deepEqual(ids(boardTiles(CARDS, { ...NO_FILTERS, assigneeId: NONE })), ['Warehouse', 'Gate']);
  });

  test('a stage tile is titled by its object and badged with the stage; other tiles by name and type', () => {
    const l = label(CARDS);
    assert.deepEqual(l(CARDS[2]), { title: 'Warehouse', badge: 'lod00' });
    assert.deepEqual(l(CARDS[3]), { title: 'Crane', badge: 'MP asset' });
    assert.deepEqual(l(CARDS[4]), { title: 'Gate', badge: 'lod00' });
  });
});

describe('board columns and rows', () => {
  test('columns are statuses by position inside the four categories; an archived status only when used', () => {
    const groups = boardGroups(STATUSES, boardTiles(CARDS, NO_FILTERS));
    assert.deepEqual(
      groups.map((group) => [group.category, group.statuses.map((s) => s.id)]),
      [
        ['queue', ['New', 'Ready']],
        ['work', ['In Progress']],
        ['review', ['In Review']],
        ['done', ['Done']],
      ],
    );
    const withOld = boardGroups(STATUSES, [card('x', { status_id: 'Old work' })]);
    assert.deepEqual(withOld.find((group) => group.category === 'work').statuses.map((s) => s.id), ['Old work', 'In Progress']);
  });

  test('an object tile goes to the column of the status the database derived for it', () => {
    const watcherView = [card('Warehouse', { status_id: 'New', effective_status_id: 'In Progress' })];
    const tiles = boardTiles(watcherView, NO_FILTERS);
    const groups = boardGroups(STATUSES, tiles);
    const [plant] = boardRows([lane('Plant', 10)], tiles, groups, order(watcherView));
    assert.deepEqual(ids(plant.cells.get('In Progress')), ['Warehouse']);
    assert.deepEqual(plant.cells.get('New'), []);
  });

  test('rows are lanes by position; an archived lane only when it has tiles; a lane filter keeps one row', () => {
    const tiles = boardTiles(CARDS, NO_FILTERS);
    const groups = boardGroups(STATUSES, tiles);
    const rows = boardRows(LANES, tiles, groups, order(CARDS));
    assert.deepEqual(rows.map((row) => [row.lane.id, row.count]), [['Plant', 4], ['Port', 1]]);
    assert.deepEqual(ids(rows[0].cells.get('In Progress')), ['Warehouse', 'W-lod']);
    assert.deepEqual(ids(rows[0].cells.get('Ready')), ['Crane']);
    assert.deepEqual(ids(rows[0].cells.get('Done')), ['W-ref']);
    const oldTiles = [card('x', { lane_id: 'Old lane' })];
    assert.deepEqual(boardRows(LANES, oldTiles, groups, order(oldTiles)).map((row) => row.lane.id), ['Plant', 'Port', 'Old lane']);
    assert.deepEqual(boardRows(LANES, tiles, groups, order(CARDS), 'Port').map((row) => row.lane.id), ['Port']);
  });
});

// ---------------------------------------------------------------------------------------------
// Дерево
// ---------------------------------------------------------------------------------------------

describe('tree: object × stage table of a lane', () => {
  test('a row per top-level card; columns are the pipeline stages in order, then added stages by name', () => {
    const extra = card('W-extra', { parent_id: 'Warehouse', card_type_id: 'extra', name: 'cleanup' });
    const table = laneTable([...CARDS, extra], 'Plant', TYPES, PIPELINE_STAGES, NO_FILTERS);
    assert.deepEqual(table.columns.map((column) => column.name), ['ref/blockout', 'lod00', 'set dressing', 'cleanup']);
    assert.deepEqual(table.rows.map((row) => row.card.id), ['Crane', 'Warehouse']);
    const warehouse = table.rows.find((row) => row.card.id === 'Warehouse');
    assert.deepEqual(ids(warehouse.stages.get('lod')), ['W-lod']);
    assert.equal(warehouse.stages.has('dress'), false);
  });

  test('a standalone stage and an object without stages are rows without stage cells', () => {
    const table = laneTable(CARDS, 'Port', TYPES, PIPELINE_STAGES, NO_FILTERS);
    assert.deepEqual(table.rows.map((row) => row.card.id), ['Gate']);
    assert.equal(table.rows[0].stages.size, 0);
    assert.deepEqual(table.columns, []);
  });

  test('archived cards appear only with Show archived', () => {
    assert.equal(laneTable(CARDS, 'Plant', TYPES, PIPELINE_STAGES, NO_FILTERS).rows.some((r) => r.card.id === 'Tower'), false);
    const all = laneTable(CARDS, 'Plant', TYPES, PIPELINE_STAGES, { ...NO_FILTERS, showArchived: true });
    assert.deepEqual(ids(all.rows.find((r) => r.card.id === 'Tower').stages.get('ref')), ['T-ref']);
  });

  test('a row stays when the card itself or one of its stages matches the people filters', () => {
    const byBob = laneTable(CARDS, 'Plant', TYPES, PIPELINE_STAGES, { ...NO_FILTERS, assigneeId: 'bob' });
    assert.deepEqual(byBob.rows.map((row) => row.card.id), ['Warehouse']);
    const south = laneTable(CARDS, 'Plant', TYPES, PIPELINE_STAGES, { ...NO_FILTERS, cellId: 'south' });
    assert.deepEqual(south.rows.map((row) => row.card.id), ['Crane']);
  });

  test('a stage whose object the viewer cannot see becomes its own row', () => {
    const orphan = [card('W-lod', { parent_id: 'Warehouse', card_type_id: 'lod' })];
    assert.deepEqual(laneTable(orphan, 'Plant', TYPES, PIPELINE_STAGES, NO_FILTERS).rows.map((r) => r.card.id), ['W-lod']);
  });
});

// ---------------------------------------------------------------------------------------------
// Кнопки по ролям
// ---------------------------------------------------------------------------------------------

const role = (role_key, cell_id = null) => ({ role_key, role_name: role_key, cell_id, cell_name: null, valid_from: '2026-01-01', valid_to: null });
const ME = {
  founder: { person: { id: 'f' }, roles: [role('founder')], permissions: ['edit_dictionaries', 'manage_projects', 'create_cards', 'distribute_cards', 'assign_cards'] },
  pm: { person: { id: 'pm' }, roles: [role('pm')], permissions: ['edit_dictionaries', 'manage_projects', 'create_cards', 'distribute_cards', 'assign_cards', 'hold_cards', 'archive_cards'] },
  teamLead: { person: { id: 'tl' }, roles: [role('team_lead')], permissions: ['edit_dictionaries', 'manage_projects', 'create_cards', 'distribute_cards'] },
  lead: { person: { id: 'lead' }, roles: [role('cell_lead', 'north')], permissions: [] },
  otherLead: { person: { id: 'lead2' }, roles: [role('cell_lead', 'south')], permissions: [] },
  artist: { person: { id: 'ann' }, roles: [role('artist', 'north')], permissions: [] },
};
const CTX = { parent: null, kind: 'stage', category: 'queue', hasStages: false };
const shown = (rights) => Object.keys(rights).filter((key) => rights[key]).sort();

describe('which card actions are shown to whom', () => {
  const plain = card('k', { card_type_id: 'lod', assignee_id: 'ann' });

  test('an artist sees no action buttons at all, even on his own card', () => {
    assert.equal(isArtistOnly(ME.artist), true);
    assert.deepEqual(shown(cardRights(ME.artist, plain, CTX)), []);
    assert.equal(canCreateCards(ME.artist), false);
  });

  test('PM: edit, distribute, assign, hold and archive, but no status change', () => {
    assert.deepEqual(shown(cardRights(ME.pm, plain, CTX)), ['archive', 'assign', 'distribute', 'edit', 'hold']);
  });

  test('Founder and Team Lead: no hold or archive by default; Team Lead does not assign; both start a card for its responsible person', () => {
    assert.deepEqual(shown(cardRights(ME.founder, plain, CTX)), ['assign', 'distribute', 'edit', 'take']);
    assert.deepEqual(shown(cardRights(ME.teamLead, plain, CTX)), ['distribute', 'edit', 'take']);
  });

  test('the cell lead in his cell: everything but moving to another cell; not in a cell he does not lead', () => {
    assert.deepEqual(shown(cardRights(ME.lead, plain, CTX)), ['archive', 'assign', 'edit', 'hold', 'setStatus', 'take']);
    assert.deepEqual(shown(cardRights(ME.otherLead, plain, CTX)), []);
    assert.deepEqual(shown(cardRights(ME.lead, card('k2', { cell_id: null }), CTX)), []);
  });

  test('add stage only on a top-level object', () => {
    assert.equal(cardRights(ME.pm, card('o'), { ...CTX, kind: 'object' }).addStage, true);
    assert.equal(cardRights(ME.pm, plain, CTX).addStage, false);
  });

  test('a cell lead responsible for a queued card may take it into work; not on hold, not a shell', () => {
    const own = card('own', { card_type_id: 'lod', assignee_id: 'lead' });
    assert.equal(cardRights(ME.lead, own, CTX).take, true);
    assert.equal(cardRights(ME.lead, own, { ...CTX, category: 'work' }).take, false);
    assert.equal(cardRights(ME.lead, { ...own, is_on_hold: true }, CTX).take, false);
    assert.equal(cardRights(ME.lead, own, { ...CTX, hasStages: true }).take, false);
    assert.equal(cardRights(ME.lead, own, { ...CTX, hasStages: true }).setStatus, false);
  });

  test('on hold switches the hold button to release', () => {
    const held = { ...plain, is_on_hold: true };
    assert.equal(cardRights(ME.pm, held, CTX).hold, false);
    assert.equal(cardRights(ME.pm, held, CTX).release, true);
  });

  test('an archived card shows only Restore; a stage of an archived object shows nothing', () => {
    assert.deepEqual(shown(cardRights(ME.pm, { ...plain, is_archived: true }, CTX)), ['restore']);
    assert.deepEqual(shown(cardRights(ME.founder, { ...plain, is_archived: true }, CTX)), []);
    const parent = card('o', { is_archived: true });
    assert.deepEqual(shown(cardRights(ME.pm, plain, { ...CTX, parent })), []);
  });

  test('New object: create_cards in any cell or without one; a cell lead only in his own cell', () => {
    const cells = [
      { id: 'north', is_archived: false },
      { id: 'south', is_archived: false },
      { id: 'old', is_archived: true },
    ];
    assert.equal(canCreateCards(ME.teamLead), true);
    assert.equal(canCreateCards(ME.lead), true);
    assert.deepEqual(creatableCells(ME.pm, cells), { cells: cells.slice(0, 2), allowNone: true });
    assert.deepEqual(creatableCells(ME.lead, cells), { cells: [cells[0]], allowNone: false });
  });
});

// ---------------------------------------------------------------------------------------------
// Кого предлагать
// ---------------------------------------------------------------------------------------------

describe('people offered in the lists', () => {
  const person = (id, status = 'employee') => ({ id, display_name: id, status });
  const PERSONS = [person('zed'), person('ann'), person('lead'), person('pm'), person('gone', 'former'), person('later')];
  const assignment = (person_id, role_key, cell_id, state = 'active') => ({ person_id, role_key, cell_id, state });
  const ASSIGNMENTS = [
    assignment('ann', 'artist', 'north'),
    assignment('zed', 'artist', 'south'),
    assignment('lead', 'cell_lead', 'north'),
    assignment('pm', 'pm', null),
    assignment('gone', 'artist', 'north'),
    assignment('later', 'artist', 'north', 'future'),
  ];
  const names = (list) => list.map((item) => item.id);

  test('responsible: active artists and the lead of the card cell only; none without a cell', () => {
    assert.deepEqual(names(assigneeCandidates(PERSONS, ASSIGNMENTS, 'north')), ['ann', 'lead']);
    assert.deepEqual(assigneeCandidates(PERSONS, ASSIGNMENTS, null), []);
  });

  test('reviewer: active Cell Leads; executor: artists and leads of any cell; watcher: anyone active', () => {
    assert.deepEqual(names(reviewerCandidates(PERSONS, ASSIGNMENTS)), ['lead']);
    assert.deepEqual(names(memberCandidates(PERSONS, ASSIGNMENTS, 'executor')), ['ann', 'lead', 'zed']);
    assert.deepEqual(names(memberCandidates(PERSONS, ASSIGNMENTS, 'watcher')), ['ann', 'lead', 'pm', 'zed']);
    assert.deepEqual(names(pmCandidates(PERSONS, ASSIGNMENTS)), ['pm']);
  });
});

// ---------------------------------------------------------------------------------------------
// Разное
// ---------------------------------------------------------------------------------------------

describe('project choice, thread, history', () => {
  const projects = [
    { id: 'b', name: 'Beta', is_archived: false },
    { id: 'a', name: 'Alpha', is_archived: true },
    { id: 'c', name: 'Gamma', is_archived: false },
  ];

  test('the remembered project is kept; otherwise the first open project by name', () => {
    assert.equal(pickProject(projects, 'c').id, 'c');
    assert.equal(pickProject(projects, 'gone').id, 'b');
    assert.equal(pickProject(projects, null).id, 'b');
    assert.equal(pickProject([], null), null);
  });

  test('a stage of an object links the object thread; no thread gives no link', () => {
    const object = card('o', { discord_guild_id: '100000000000000001', discord_thread_id: '200000000000000002' });
    const stage = card('s', { parent_id: 'o' });
    assert.equal(threadUrl(stage, object), 'https://discord.com/channels/100000000000000001/200000000000000002');
    assert.equal(threadUrl(object, null), 'https://discord.com/channels/100000000000000001/200000000000000002');
    assert.equal(threadUrl(card('x'), null), null);
  });

  test('history merges status and on-hold changes, newest first', () => {
    const statusChanges = [
      { id: 1, at: '2026-11-20T10:00:00Z', from_status_id: null, to_status_id: 'New' },
      { id: 2, at: '2026-11-22T10:00:00Z', from_status_id: 'New', to_status_id: 'In Progress' },
    ];
    const holdChanges = [{ id: 7, at: '2026-11-21T10:00:00Z', is_on_hold: true, reason: 'waiting for refs' }];
    assert.deepEqual(
      cardHistory(statusChanges, holdChanges).map((item) => `${item.kind}:${item.id}`),
      ['status:2', 'hold:7', 'status:1'],
    );
  });

  test('the on-hold reason comes from the latest putting on hold', () => {
    const changes = [
      { id: 1, is_on_hold: true, reason: 'first' },
      { id: 2, is_on_hold: false, reason: null },
      { id: 3, is_on_hold: true, reason: 'second' },
    ];
    assert.equal(holdReason(card('x', { is_on_hold: true }), changes), 'second');
    assert.equal(holdReason(card('x'), changes), null);
  });

  test('ANY is the empty filter value', () => {
    assert.equal(ANY, '');
    assert.deepEqual(NO_FILTERS, { laneId: '', cellId: '', assigneeId: '', showArchived: false });
  });
});
