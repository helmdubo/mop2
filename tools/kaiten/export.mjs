// Разовая выгрузка справочных данных из Kaiten. Только читает: все запросы — GET.
//
// Запуск из корня репозитория:
//   node --env-file=.env tools/kaiten/export.mjs probe     проверить подключение
//   node --env-file=.env tools/kaiten/export.mjs dump      сохранить данные в data/kaiten/
//   node --env-file=.env tools/kaiten/export.mjs summary   показать сводку без имён и названий объектов
//
// Нужны переменные KAITEN_DOMAIN, KAITEN_SPACE_ID, KAITEN_TOKEN (см. .env.example).
// Папка data/ в репозиторий не попадает: в ней настоящие данные студии.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const { KAITEN_DOMAIN, KAITEN_SPACE_ID, KAITEN_TOKEN } = process.env;
// Сводка читает только сохранённые файлы, ключ ей не нужен.
if (process.argv[2] !== 'summary' && (!KAITEN_DOMAIN || !KAITEN_TOKEN)) {
  console.error('Не заданы KAITEN_DOMAIN и KAITEN_TOKEN.');
  process.exit(1);
}

const BASE = `https://${KAITEN_DOMAIN}.kaiten.ru/api/latest`;
const OUT = path.resolve('data', 'kaiten');
const PAGE = 100;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function get(route, params = {}) {
  const url = new URL(BASE + route);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    const response = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${KAITEN_TOKEN}`, Accept: 'application/json' },
    });
    if (response.status === 429) {
      await sleep(1500 * attempt);
      continue;
    }
    const text = await response.text();
    let body = null;
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
    await sleep(250);
    return { status: response.status, body, length: text.length };
  }
  return { status: 429, body: null, length: 0 };
}

async function getAll(route, params = {}) {
  const rows = [];
  for (let offset = 0; ; offset += PAGE) {
    const { status, body } = await get(route, { ...params, limit: PAGE, offset });
    if (status !== 200 || !Array.isArray(body)) {
      if (offset === 0) return { status, rows: null };
      break;
    }
    rows.push(...body);
    if (body.length < PAGE) break;
  }
  return { status: 200, rows };
}

function save(name, data) {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify(data, null, 2), 'utf8');
}

function load(name) {
  const file = path.join(OUT, `${name}.json`);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
}

function shape(body) {
  if (Array.isArray(body)) {
    const keys = body.length && typeof body[0] === 'object' ? Object.keys(body[0]).join(', ') : '';
    return `список, ${body.length} шт.${keys ? ` Поля: ${keys}` : ''}`;
  }
  if (body && typeof body === 'object') return `объект. Поля: ${Object.keys(body).join(', ')}`;
  return 'не JSON';
}

async function probe() {
  const routes = [
    ['/users/current', {}],
    ['/users', { limit: 1 }],
    ['/spaces', {}],
    [`/spaces/${KAITEN_SPACE_ID}`, {}],
    [`/spaces/${KAITEN_SPACE_ID}/boards`, {}],
    ['/card-types', {}],
    ['/tags', { limit: 1 }],
    ['/user-roles', {}],
    ['/company/groups', {}],
    ['/company/custom-properties', {}],
    ['/cards', { space_id: KAITEN_SPACE_ID, limit: 1 }],
    ['/time-logs', { limit: 1 }],
  ];
  for (const [route, params] of routes) {
    const { status, body } = await get(route, params);
    console.log(`${status}  ${route}  ${status === 200 ? shape(body) : ''}`);
  }
}

async function dump() {
  const simple = {
    users: '/users',
    card_types: '/card-types',
    tags: '/tags',
    user_roles: '/user-roles',
    groups: '/company/groups',
    custom_properties: '/company/custom-properties',
  };
  for (const [name, route] of Object.entries(simple)) {
    const { status, rows } = await getAll(route);
    if (rows) save(name, rows);
    console.log(`${status}  ${route}  ${rows ? `${rows.length} шт.` : 'не получено'}`);
  }

  const { status: spacesStatus, body: spaces } = await get('/spaces');
  if (spacesStatus !== 200 || !Array.isArray(spaces)) {
    console.log(`${spacesStatus}  /spaces  не получено`);
    return;
  }
  save('spaces', spaces);
  console.log(`200  /spaces  ${spaces.length} шт.`);

  const boards = [];
  const cards = [];
  for (const space of spaces) {
    const boardsResult = await get(`/spaces/${space.id}/boards`);
    const spaceBoards = Array.isArray(boardsResult.body) ? boardsResult.body : [];
    boards.push(...spaceBoards.map((board) => ({ ...board, space_id: space.id })));
    for (const condition of [1, 2]) {
      const { rows } = await getAll('/cards', { space_id: space.id, condition });
      const list = rows || [];
      cards.push(...list);
      console.log(`     пространство ${space.id}: ${condition === 1 ? 'активных' : 'архивных'} карточек ${list.length}`);
    }
  }
  save('boards', boards);
  save('cards', cards);
  console.log(`Досок: ${boards.length}, карточек: ${cards.length}. Файлы лежат в data/kaiten/.`);
}

const ABSENCE = /отпуск|отсутств|больнич|отгул|выходн|vacation|holiday|sick|day[ -]?off|absence|pto\b/i;

function countBy(rows, keyOf) {
  const counts = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    if (key === undefined || key === null || key === '') continue;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

function printCounts(title, entries, limit = 60) {
  console.log(`\n${title}`);
  for (const [key, count] of entries.slice(0, limit)) console.log(`  ${String(count).padStart(5)}  ${key}`);
  if (entries.length > limit) console.log(`  ... и ещё ${entries.length - limit}`);
}

// Сводка не печатает имён людей и названий объектов, досок, тем и пространств:
// только счётчики, названия столбцов, типов карточек и повторяющиеся названия подзадач.
function summary() {
  const users = load('users') || [];
  const cards = load('cards') || [];
  const boards = load('boards') || [];
  const spaces = load('spaces') || [];
  const cardTypes = load('card_types') || [];
  const typeName = new Map(cardTypes.map((type) => [type.id, type.name]));

  console.log(`Люди: ${users.length}. Активированы: ${users.filter((u) => u.activated).length}. ` +
    `Временно неактивны: ${users.filter((u) => u.temporarily_inactive).length}. Виртуальные: ${users.filter((u) => u.virtual).length}.`);
  printCounts('Роли пользователей в Kaiten (код роли)', countBy(users, (u) => String(u.role)));
  console.log(`\nГруппы: ${(load('groups') || []).length}. Метки: ${(load('tags') || []).length}.`);
  printCounts('Роли для записи времени', (load('user_roles') || []).map((role) => [role.name, 1]));
  printCounts('Дополнительные поля карточек', (load('custom_properties') || []).map((p) => [`${p.name} (${p.type})`, 1]));

  console.log(`\nПространств: ${spaces.length}, досок: ${boards.length}.`);
  boards.forEach((board, index) => {
    const boardCards = cards.filter((card) => card.board_id === board.id);
    const columns = (board.columns || []).map((column) => column.title).join(' | ');
    console.log(`  Доска ${index + 1} (пространство ${board.space_id}): тем ${(board.lanes || []).length}, карточек ${boardCards.length}. Столбцы: ${columns}`);
  });

  const active = cards.filter((card) => card.condition === 1);
  const children = cards.filter((card) => card.parents_count > 0);
  const parents = cards.filter((card) => card.children_count > 0);
  console.log(`\nКарточек: ${cards.length}. Активных: ${active.length}, архивных: ${cards.length - active.length}.`);
  console.log(`С подзадачами: ${parents.length}. Подзадач: ${children.length}. Без связей: ${cards.filter((c) => !c.parents_count && !c.children_count).length}.`);
  console.log(`Со сроком: ${cards.filter((card) => card.due_date).length}. С записанным временем: ${cards.filter((card) => card.time_spent_sum > 0).length}.`);

  printCounts('Типы карточек: все карточки', countBy(cards, (card) => typeName.get(card.type_id) || `тип ${card.type_id}`));
  printCounts('Типы карточек: только подзадачи', countBy(children, (card) => typeName.get(card.type_id) || `тип ${card.type_id}`));

  const repeated = countBy(children, (card) => String(card.title || '').trim().toLowerCase()).filter(([, count]) => count >= 3);
  printCounts('Названия подзадач, которые повторяются три раза и больше', repeated, 80);
  const unique = countBy(children, (card) => String(card.title || '').trim().toLowerCase()).filter(([, count]) => count < 3).length;
  console.log(`  Названий, встречающихся реже трёх раз (не показаны): ${unique}`);

  console.log('\nГде могут лежать отсутствия (поиск по словам «отпуск», «больничный», vacation и похожим):');
  console.log(`  Типы карточек: ${cardTypes.filter((t) => ABSENCE.test(t.name)).map((t) => t.name).join(', ') || 'нет'}`);
  console.log(`  Пространства: ${spaces.filter((s) => ABSENCE.test(s.title)).map((s) => s.title).join(', ') || 'нет'}`);
  console.log(`  Доски: ${boards.filter((b) => ABSENCE.test(b.title)).map((b) => b.title).join(', ') || 'нет'}`);
  const lanes = boards.flatMap((board) => (board.lanes || []).filter((lane) => ABSENCE.test(lane.title || '')).map((lane) => lane.title));
  console.log(`  Темы: ${lanes.join(', ') || 'нет'}`);
  const absenceCards = cards.filter((card) => ABSENCE.test(card.title || ''));
  const today = new Date().toISOString();
  console.log(`  Карточек с такими словами в названии: ${absenceCards.length}; из них со сроком в будущем: ${absenceCards.filter((c) => c.due_date && c.due_date > today).length}`);
}

const command = process.argv[2];
const commands = { probe, dump, summary };
if (!commands[command]) {
  console.error(`Команда: ${Object.keys(commands).join(' | ')}`);
  process.exit(1);
}
await commands[command]();

export { get, getAll, save, load, shape };
