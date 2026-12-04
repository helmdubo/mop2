// Выгрузка справочных данных из Kaiten. Только читает: все запросы — GET.
//
// Запуск из корня репозитория (файл с ключами передаётся node, агент его не читает):
//   node --env-file=<файл .env> tools/kaiten/export.mjs probe                    проверить подключение
//   node --env-file=<файл .env> tools/kaiten/export.mjs dump --dir <папка>       сохранить справочники и карточки
//   node --env-file=<файл .env> tools/kaiten/export.mjs timelogs --dir <папка>   досохранить записи времени
//   node --env-file=<файл .env> tools/kaiten/export.mjs history --dir <папка>    досохранить историю перемещений
//   node --env-file=<файл .env> tools/kaiten/export.mjs descriptions --dir <папка>  досохранить тексты описаний
//   node tools/kaiten/export.mjs summary --dir <папка>                           сводка без имён и названий объектов
//
// Нужны переменные KAITEN_DOMAIN, KAITEN_SPACE_ID, KAITEN_TOKEN (см. .env.example).
// KAITEN_DOMAIN — имя до .kaiten.ru или адрес целиком: программа понимает оба варианта.
// Папка по умолчанию — data/kaiten. Каждая выгрузка кладётся в свою папку с датой:
// существующие файлы программа не перезаписывает и останавливается.
// Папка data/ в репозиторий не попадает: в ней настоящие данные студии.
// Адрес Kaiten и ключ программа не печатает нигде, в том числе в сообщениях об ошибках.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PAGE = 100;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// «example» → https://example.kaiten.ru/api/latest; адрес целиком (с https:// и без) тоже годится.
export function baseUrl(domain) {
  const host = String(domain || '').trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  if (!/^[a-z0-9.-]+$/i.test(host)) throw new Error('KAITEN_DOMAIN: ожидается имя до .kaiten.ru или адрес Kaiten.');
  return `https://${host.includes('.') ? host : `${host}.kaiten.ru`}/api/latest`;
}

// Номер пространства: само число или ссылка на пространство, из которой берётся число после /space/.
export function spaceIdOf(value) {
  const text = String(value || '').trim();
  if (/^\d+$/.test(text)) return text;
  const match = /\/space\/(\d+)/.exec(text);
  if (!match) throw new Error('KAITEN_SPACE_ID: ожидается номер пространства или ссылка на него.');
  return match[1];
}

export function parseArgs(argv) {
  const args = { command: argv[0], dir: path.join('data', 'kaiten') };
  for (let i = 1; i < argv.length; i += 1) {
    if (argv[i] === '--dir' && argv[i + 1]) {
      args.dir = argv[i + 1];
      i += 1;
    } else {
      throw new Error(`Неизвестный параметр: ${argv[i]}`);
    }
  }
  args.dir = path.resolve(args.dir);
  return args;
}

// Клиент только с GET. fetchImpl и pause подменяются в тестах.
export function createClient({ domain, token, fetchImpl = fetch, pause = 120 }) {
  const base = baseUrl(domain);

  async function get(route, params = {}) {
    const url = new URL(base + route);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
    let lastStatus = 429;
    for (let attempt = 1; attempt <= 6; attempt += 1) {
      let response;
      try {
        response = await fetchImpl(url, {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        });
      } catch {
        // Текст сетевой ошибки содержит адрес Kaiten, поэтому наружу он не выходит.
        if (attempt < 6) {
          await sleep(pause * 10 * attempt);
          continue;
        }
        return { status: 0, body: null };
      }
      if (response.status === 429 || response.status >= 500) {
        lastStatus = response.status;
        await sleep(pause * 10 * attempt);
        continue;
      }
      let body;
      try {
        body = JSON.parse(await response.text());
      } catch {
        // Сюда попадает и обрыв при чтении ответа: его текст тоже может содержать адрес.
        body = null;
      }
      await sleep(pause);
      return { status: response.status, body };
    }
    return { status: lastStatus, body: null };
  }

  // Все страницы списка. Любой сбой посреди списка — ошибка: молча обрезанный список хуже отказа.
  async function getAll(route, params = {}, { pageSize = PAGE } = {}) {
    const rows = [];
    let previousFirst = null;
    for (let offset = 0; ; offset += pageSize) {
      const { status, body } = await get(route, { ...params, limit: pageSize, offset });
      if (status !== 200 || !Array.isArray(body)) {
        throw new Error(`${route}: ответ ${status} на смещении ${offset}, список не получен целиком.`);
      }
      const first = body.length ? JSON.stringify(body[0]?.id ?? body[0]) : null;
      if (offset > 0 && first !== null && first === previousFirst) {
        throw new Error(`${route}: смещение не действует, страницы повторяются.`);
      }
      previousFirst = first;
      rows.push(...body);
      if (body.length < pageSize) break;
    }
    return rows;
  }

  return { get, getAll };
}

export function saveTo(dir, name, data) {
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${name}.json`);
  // Флаг wx: запись не состоится, если файл уже есть, — проверка и запись одним действием.
  try {
    writeFileSync(file, JSON.stringify(data, null, 2), { encoding: 'utf8', flag: 'wx' });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    throw new Error(`Файл ${name}.json в этой папке уже есть. Выгрузки не перезаписываются: укажите новую папку через --dir.`, { cause: error });
  }
}

export function loadFrom(dir, name) {
  const file = path.join(dir, `${name}.json`);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
}

// Сверка: сумма записей времени по карточке против счётчика time_spent_sum у самой карточки.
// Счётчик родителя может включать время подзадач, поэтому листья и родители считаются отдельно.
export function reconcile(cards, logs) {
  const sums = new Map();
  for (const log of logs) sums.set(log.card_id, (sums.get(log.card_id) || 0) + (log.time_spent || 0));
  const known = new Set(cards.map((card) => card.id));
  const result = { leafMatched: 0, leafMismatched: 0, parentMatched: 0, parentMismatched: 0, logsOutsideDump: 0 };
  for (const card of cards) {
    const logged = sums.get(card.id) || 0;
    const counter = card.time_spent_sum || 0;
    if (!logged && !counter) continue;
    const kind = card.children_count > 0 ? 'parent' : 'leaf';
    result[`${kind}${logged === counter ? 'Matched' : 'Mismatched'}`] += 1;
  }
  for (const log of logs) if (!known.has(log.card_id)) result.logsOutsideDump += 1;
  return result;
}

function shape(body) {
  if (Array.isArray(body)) {
    const keys = body.length && typeof body[0] === 'object' ? Object.keys(body[0]).join(', ') : '';
    return `список, ${body.length} шт.${keys ? ` Поля: ${keys}` : ''}`;
  }
  if (body && typeof body === 'object') return `объект. Поля: ${Object.keys(body).join(', ')}`;
  return 'не JSON';
}

async function probe({ client, spaceId }) {
  const today = new Date().toISOString().slice(0, 10);
  const monthAgo = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  const routes = [
    ['/users/current', {}],
    ['/users', { limit: 1 }],
    ['/spaces', {}],
    [`/spaces/${spaceId}`, {}],
    [`/spaces/${spaceId}/boards`, {}],
    ['/card-types', {}],
    ['/tags', { limit: 1 }],
    ['/user-roles', {}],
    ['/company/groups', {}],
    ['/company/custom-properties', {}],
    ['/cards', { space_id: spaceId, limit: 1 }],
    ['/time-logs', { from: monthAgo, to: today, limit: 1 }],
  ];
  for (const [route, params] of routes) {
    const { status, body } = await client.get(route, params);
    // У объекта печатаются только названия полей, у списка — длина и названия полей: значений нет.
    console.log(`${status}  ${route.replace(String(spaceId), '<space>')}  ${status === 200 ? shape(body) : ''}`);
  }
}

async function dump({ client, dir }) {
  if (existsSync(path.join(dir, 'cards.json'))) {
    throw new Error('В этой папке уже лежит выгрузка. Укажите новую папку через --dir.');
  }
  const simple = {
    users: '/users',
    card_types: '/card-types',
    tags: '/tags',
    user_roles: '/user-roles',
    groups: '/company/groups',
    custom_properties: '/company/custom-properties',
  };
  const saved = {};
  for (const [name, route] of Object.entries(simple)) {
    const rows = await client.getAll(route);
    saveTo(dir, name, rows);
    saved[name] = rows;
    console.log(`200  ${route}  ${rows.length} шт.`);
  }

  // Значения полей с выбором (например, «Сложность»): без них номера значений в карточках не расшифровать.
  const values = {};
  for (const property of saved.custom_properties.filter((p) => p.type === 'select')) {
    values[property.id] = await client.getAll(`/company/custom-properties/${property.id}/select-values`);
  }
  saveTo(dir, 'custom_property_values', values);
  console.log(`200  значения полей с выбором: полей ${Object.keys(values).length}`);

  const { status: spacesStatus, body: spaces } = await client.get('/spaces');
  if (spacesStatus !== 200 || !Array.isArray(spaces)) throw new Error(`/spaces: ответ ${spacesStatus}.`);
  saveTo(dir, 'spaces', spaces);
  console.log(`200  /spaces  ${spaces.length} шт.`);

  const boards = [];
  const cards = [];
  for (const [index, space] of spaces.entries()) {
    const boardsResult = await client.get(`/spaces/${space.id}/boards`);
    if (boardsResult.status !== 200 || !Array.isArray(boardsResult.body)) {
      throw new Error(`Доски пространства ${index + 1}: ответ ${boardsResult.status}.`);
    }
    boards.push(...boardsResult.body.map((board) => ({ ...board, space_id: space.id })));
    for (const condition of [1, 2]) {
      const list = await client.getAll('/cards', { space_id: space.id, condition });
      cards.push(...list);
      console.log(`     пространство ${index + 1}: ${condition === 1 ? 'активных' : 'архивных'} карточек ${list.length}`);
    }
  }
  saveTo(dir, 'boards', boards);
  saveTo(dir, 'cards', cards);
  saveTo(dir, 'dump_info', { dumped_at: new Date().toISOString(), cards: cards.length, boards: boards.length });
  console.log(`Досок: ${boards.length}, карточек: ${cards.length}.`);
}

// Досохраняет к выгрузке список по каждой карточке: записи времени или историю перемещений.
async function perCard({ client, dir, name, route, cardFilter, label }) {
  const cards = loadFrom(dir, 'cards');
  if (!cards) throw new Error('В папке нет cards.json: сначала выполните dump в эту же папку.');
  if (existsSync(path.join(dir, `${name}.json`))) {
    throw new Error(`Файл ${name}.json в этой папке уже есть. Выгрузки не перезаписываются.`);
  }
  const targets = cards.filter(cardFilter);
  const rows = [];
  for (const [index, card] of targets.entries()) {
    const list = await client.getAll(route(card));
    rows.push(...list.map((row) => ({ ...row, card_id: row.card_id ?? card.id })));
    if ((index + 1) % 100 === 0) console.log(`     карточек пройдено: ${index + 1} из ${targets.length}`);
  }
  saveTo(dir, name, rows);
  console.log(`${label}: карточек ${targets.length}, строк ${rows.length}.`);
  return { cards, rows };
}

async function timelogs({ client, dir }) {
  const { cards, rows } = await perCard({
    client,
    dir,
    name: 'time_logs',
    route: (card) => `/cards/${card.id}/time-logs`,
    cardFilter: (card) => card.time_spent_sum > 0,
    label: 'Записи времени',
  });
  const check = reconcile(cards, rows);
  console.log(`Сверка с счётчиком карточки. Без подзадач: совпало ${check.leafMatched}, расходится ${check.leafMismatched}. ` +
    `С подзадачами: совпало ${check.parentMatched}, расходится ${check.parentMismatched}.`);
}

async function history({ client, dir }) {
  await perCard({
    client,
    dir,
    name: 'location_history',
    route: (card) => `/cards/${card.id}/location-history`,
    cardFilter: (card) => card.time_spent_sum > 0 || card.state > 1,
    label: 'История перемещений',
  });
}

// Тексты описаний карточек: обычный список карточек их не отдаёт, нужен отдельный параметр.
async function descriptions({ client, dir }) {
  const spaces = loadFrom(dir, 'spaces');
  if (!spaces) throw new Error('В папке нет spaces.json: сначала выполните dump в эту же папку.');
  if (existsSync(path.join(dir, 'descriptions.json'))) {
    throw new Error('Файл descriptions.json в этой папке уже есть. Выгрузки не перезаписываются.');
  }
  const rows = [];
  for (const space of spaces) {
    for (const condition of [1, 2]) {
      const list = await client.getAll('/cards', { space_id: space.id, condition, additional_card_fields: 'description' });
      rows.push(...list.filter((card) => card.description).map((card) => ({ card_id: card.id, description: card.description })));
    }
  }
  saveTo(dir, 'descriptions', rows);
  console.log(`Описания: карточек с текстом ${rows.length}.`);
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
function summary({ dir }) {
  const load = (name) => loadFrom(dir, name);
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
  const logs = load('time_logs');
  if (logs) console.log(`Записей времени: ${logs.length}.`);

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

async function main() {
  const commands = { probe, dump, timelogs, history, descriptions, summary };
  const args = parseArgs(process.argv.slice(2));
  if (!commands[args.command]) throw new Error(`Команда: ${Object.keys(commands).join(' | ')}`);

  // Сводка читает только сохранённые файлы, ключ ей не нужен.
  let client = null;
  if (args.command !== 'summary') {
    const { KAITEN_DOMAIN, KAITEN_TOKEN } = process.env;
    if (!KAITEN_DOMAIN || !KAITEN_TOKEN) throw new Error('Не заданы KAITEN_DOMAIN и KAITEN_TOKEN.');
    client = createClient({ domain: KAITEN_DOMAIN, token: KAITEN_TOKEN });
  }
  // Номер пространства нужен только пробе: остальные команды обходят все пространства.
  const spaceId = args.command === 'probe' ? spaceIdOf(process.env.KAITEN_SPACE_ID) : null;
  await commands[args.command]({ client, dir: args.dir, spaceId });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main();
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
