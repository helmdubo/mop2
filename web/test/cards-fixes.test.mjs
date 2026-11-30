// Правки экранов «Work» после независимой проверки и первого входа Founder (web/src/cards.ts):
// порядок стадий, человек вне списка подходящих, кнопки при двух ролях, оболочка со стадиями,
// чтение карточек страницами. Данные выдуманные. Запуск: npm test
import { cards } from './load.mjs';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

const {
  NO_FILTERS,
  boardGroups,
  boardRows,
  boardTiles,
  cardRights,
  indexById,
  isArtistOnly,
  objectHasStages,
  personOptions,
  readAllPages,
  sortStages,
  tileOrder,
} = cards;

const status = (id, category, position) => ({ id, name: id, category, position, is_archived: false });
const STATUSES = [status('New', 'queue', 10), status('In Progress', 'work', 10), status('Done', 'done', 10)];
const PIPELINE_STAGES = [
  { pipeline_id: 'mid', card_type_id: 'dress', position: 30, is_default: true },
  { pipeline_id: 'mid', card_type_id: 'ref', position: 10, is_default: true },
  { pipeline_id: 'mid', card_type_id: 'lod', position: 20, is_default: true },
];
const LANE = { id: 'Plant', project_id: 'p1', name: 'Plant', position: 10, is_archived: false };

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

const ids = (list) => list.map((item) => item.id);
const order = (list) => tileOrder(indexById(list), PIPELINE_STAGES);
const role = (role_key, cell_id = null) => ({ role_key, role_name: role_key, cell_id, cell_name: null, valid_from: '2026-01-01', valid_to: null });
const CTX = { parent: null, kind: 'stage', category: 'queue', hasStages: false };
const shown = (rights) => Object.keys(rights).filter((key) => rights[key]).sort();

// ---------------------------------------------------------------------------------------------
// 1. Порядок стадий
// ---------------------------------------------------------------------------------------------

describe('stages follow the pipeline order of their object', () => {
  const object = card('Depot', { pipeline_id: 'mid' });
  const stage = (id, type, name) => card(id, { parent_id: 'Depot', card_type_id: type, name });
  // По алфавиту порядок был бы другим: проверяем, что решает пайплайн, а не название.
  const stages = [
    stage('s-dress', 'dress', 'set dressing'),
    stage('s-extra', 'extra', 'cleanup'),
    stage('s-lod', 'lod', 'lod00'),
    stage('s-atlas', 'atlas', 'Atlas'),
    stage('s-ref', 'ref', 'ref/blockout'),
  ];
  const all = [object, ...stages];
  const expected = ['s-ref', 's-lod', 's-dress', 's-atlas', 's-extra'];

  test('panel list: pipeline stages by pipeline position, then stages outside the pipeline by name', () => {
    assert.deepEqual(ids(sortStages(stages, indexById(all), PIPELINE_STAGES)), expected);
  });

  test('board: the object tile first, then its stages in the pipeline order', () => {
    const tiles = boardTiles(all, NO_FILTERS);
    const [plant] = boardRows([LANE], tiles, boardGroups(STATUSES, tiles), order(all));
    assert.deepEqual(ids(plant.cells.get('New')), ['Depot', ...expected]);
  });

  test('different objects in one column are ordered by object name first', () => {
    const list = [...all, card('Archive hall', { pipeline_id: 'mid' }), card('o-lod', { parent_id: 'Archive hall', card_type_id: 'lod', name: 'lod00' })];
    const tiles = boardTiles(list, NO_FILTERS);
    const [plant] = boardRows([LANE], tiles, boardGroups(STATUSES, tiles), order(list));
    assert.deepEqual(ids(plant.cells.get('New')), ['Archive hall', 'o-lod', 'Depot', ...expected]);
  });
});

// ---------------------------------------------------------------------------------------------
// 2. Человек вне списка подходящих
// ---------------------------------------------------------------------------------------------

describe('a person who is no longer a valid choice stays visible in the list', () => {
  const PERSONS = [
    { id: 'ann', display_name: 'Ann', status: 'employee' },
    { id: 'bob', display_name: 'Bob', status: 'employee' },
  ];

  test('the current person outside the candidates comes first and is marked, so the list shows the truth', () => {
    assert.deepEqual(personOptions([PERSONS[0]], 'bob', PERSONS), [
      { id: 'bob', name: 'Bob', outside: true },
      { id: 'ann', name: 'Ann', outside: false },
    ]);
  });

  test('a current person among the candidates and an empty field add nothing', () => {
    assert.deepEqual(personOptions(PERSONS, 'ann', PERSONS).map((option) => option.outside), [false, false]);
    assert.deepEqual(personOptions([PERSONS[0]], null, PERSONS), [{ id: 'ann', name: 'Ann', outside: false }]);
  });
});

// ---------------------------------------------------------------------------------------------
// 3. Две роли; 4. Оболочка со стадиями
// ---------------------------------------------------------------------------------------------

describe('a person with two roles gets the buttons the database allows', () => {
  const pmArtist = {
    person: { id: 'ann' },
    roles: [role('artist', 'north'), role('pm')],
    permissions: ['create_cards', 'distribute_cards', 'assign_cards', 'hold_cards', 'archive_cards'],
  };
  const tlArtist = { person: { id: 'ann' }, roles: [role('team_lead'), role('artist', 'north')], permissions: [] };
  const pureArtist = { person: { id: 'ann' }, roles: [role('artist', 'north')], permissions: [] };
  const lead = { person: { id: 'lead' }, roles: [role('cell_lead', 'north')], permissions: [] };
  const own = card('own', { card_type_id: 'lod', assignee_id: 'ann' });

  test('responsible artist who is also PM: take into work in queue; status change in queue and work', () => {
    assert.equal(isArtistOnly(pmArtist), false);
    assert.equal(cardRights(pmArtist, own, CTX).take, true);
    assert.equal(cardRights(pmArtist, own, CTX).setStatus, true);
    assert.equal(cardRights(pmArtist, own, { ...CTX, category: 'work' }).setStatus, true);
    assert.equal(cardRights(pmArtist, own, { ...CTX, category: 'work' }).take, false);
    assert.equal(cardRights(pmArtist, { ...own, is_on_hold: true }, CTX).take, false);
  });

  test('after review the responsible person (not a lead) no longer changes the status', () => {
    assert.equal(cardRights(tlArtist, own, { ...CTX, category: 'review' }).setStatus, false);
    assert.equal(cardRights(tlArtist, own, { ...CTX, category: 'done' }).setStatus, false);
  });

  test('responsible but not in the card cell (moved to another cell): no take, no status', () => {
    const elsewhere = { ...own, cell_id: 'south' };
    assert.equal(cardRights(pmArtist, elsewhere, CTX).take, false);
    assert.equal(cardRights(pmArtist, elsewhere, CTX).setStatus, false);
    // Team Lead начинает любую карточку за ответственного (решение Founder 2026-11-28), но статус
    // внутри категории не меняет.
    assert.equal(cardRights(tlArtist, elsewhere, CTX).take, true);
    assert.equal(cardRights(tlArtist, elsewhere, CTX).setStatus, false);
  });

  test('not the responsible person: no take and no status, unless lead of the cell', () => {
    const others = { ...own, assignee_id: 'bob' };
    assert.equal(cardRights(pmArtist, others, CTX).take, false);
    assert.equal(cardRights(pmArtist, others, CTX).setStatus, false);
    assert.equal(cardRights(lead, others, { ...CTX, category: 'review' }).setStatus, true);
  });

  test('a pure artist still sees nothing, even as the responsible person', () => {
    assert.deepEqual(shown(cardRights(pureArtist, own, CTX)), []);
  });

  test('an object with stages: no take and no status for anyone', () => {
    const shell = { ...own, card_type_id: 'asset' };
    for (const me of [pmArtist, lead]) {
      const rights = cardRights(me, shell, { ...CTX, kind: 'object', hasStages: true });
      assert.equal(rights.take, false);
      assert.equal(rights.setStatus, false);
    }
  });
});

describe('whether an object has stages', () => {
  const object = card('Depot');

  test('counts stages not in the archive, whatever the board filters or Show archived say', () => {
    const archived = card('a', { parent_id: 'Depot', is_archived: true, is_on_board: false });
    const live = card('b', { parent_id: 'Depot', cell_id: 'south', assignee_id: 'zed' });
    assert.equal(objectHasStages(object, [object]), false);
    assert.equal(objectHasStages(object, [object, archived]), false);
    assert.equal(objectHasStages(object, [object, archived, live]), true);
  });
});

// ---------------------------------------------------------------------------------------------
// 6. Страницы
// ---------------------------------------------------------------------------------------------

describe('reading every card page by page', () => {
  // Сервер отдаёт строки с from по to, но не больше limit за раз (свой предел строк API).
  function reader(source, calls, limit = Infinity) {
    return async (from, to) => {
      calls.push([from, to]);
      return source.slice(from, Math.min(to + 1, from + limit));
    };
  }
  const self = (row) => row;
  const source = Array.from({ length: 2500 }, (_, i) => i);

  test('pages of 1000 are glued in order; reading stops on the empty page', async () => {
    const calls = [];
    assert.deepEqual(await readAllPages(reader(source, calls), self, 1000), source);
    assert.deepEqual(calls, [
      [0, 999],
      [1000, 1999],
      [2000, 2999],
      [2500, 3499],
    ]);
  });

  test('a server limit below the page size: next page starts after the rows really received', async () => {
    const calls = [];
    assert.deepEqual(await readAllPages(reader(source, calls, 400), self, 1000), source);
    assert.deepEqual(calls.slice(0, 3), [
      [0, 999],
      [400, 1399],
      [800, 1799],
    ]);
    assert.equal(calls.length, 8);
  });

  test('a row that comes twice across a page border is kept once, the first time it came', async () => {
    // Карточку b переименовали между запросами: она была последней на первой странице и пришла
    // снова первой на второй.
    const pages = [
      [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }],
      [{ id: 'b', name: 'C (renamed)' }, { id: 'd', name: 'D' }],
      [],
    ];
    const read = async (from) => pages[from / 2] ?? [];
    const all = await readAllPages(read, (row) => row.id, 2);
    assert.deepEqual(all.map((row) => row.id), ['a', 'b', 'd']);
  });

  test('a small project is one request and one empty page', async () => {
    const calls = [];
    assert.deepEqual(await readAllPages(reader([1, 2], calls), self, 1000), [1, 2]);
    assert.deepEqual(calls, [
      [0, 999],
      [2, 1001],
    ]);
  });
});
