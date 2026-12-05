// Отчёты Reference Class Forecasting по сохранённой выгрузке Kaiten. В Kaiten не ходит, ключ не нужен.
//
// Запуск из корня репозитория:
//   node tools/kaiten/rcf-report.mjs sources --dir <папка выгрузки>      опись источников: что и с какого времени ведётся
//   node tools/kaiten/rcf-report.mjs map --dir <папка выгрузки>          карта данных: что заполнено
//   node tools/kaiten/rcf-report.mjs dimensions --dir <папка выгрузки>   сколько признаков выдерживает выборка
//   node tools/kaiten/rcf-report.mjs objects --dir <папка выгрузки>      объект как единица: оболочка и стадии
//   node tools/kaiten/rcf-report.mjs themes --dir <папка выгрузки>       матрёшка: доска, тема, объект, стадия; названия
//   node tools/kaiten/rcf-report.mjs groups --dir <папка выгрузки>       группы «тема × метки вида», снизу вверх
//   node tools/kaiten/rcf-report.mjs macro --dir <папка выгрузки>        макроуровень: суммы по пакетам объектов
//   node tools/kaiten/rcf-report.mjs micro --dir <папка выгрузки>        микроуровень: ритм работы над карточкой
//   node tools/kaiten/rcf-report.mjs forensics --dir <папка выгрузки>    форма записей времени: норма дня, округление, записи задним числом
//   node tools/kaiten/rcf-report.mjs slicing --dir <папка выгрузки>      нарезка: укладываются ли карточки и объекты в лимиты часов
//   node tools/kaiten/rcf-report.mjs coverage --dir <папка выгрузки>     какую долю часов покрывает выборка
//   node tools/kaiten/rcf-report.mjs classes --dir <папка выгрузки>      таблицы классов: N, P50, P80
//   node tools/kaiten/rcf-report.mjs spread --dir <папка выгрузки>       что несёт разброс часов
//   node tools/kaiten/rcf-report.mjs backtest --dir <папка выгрузки>     проверка на истории
//   node tools/kaiten/rcf-report.mjs sensitivity --dir <папка выгрузки>  та же проверка при других настройках
//   node tools/kaiten/rcf-report.mjs local --dir <папка выгрузки>        подробности с именами и названиями — только в файлы
//
// На экран выходят счётчики и общие названия (типы карточек, значения сложности). Названий досок,
// тем, меток, объектов и имён людей программа не печатает: метки и темы идут под номерами.
// Всё, что посчитано по отдельному человеку, пишется в <папка выгрузки>/rcf/ и в репозиторий не попадает.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadFrom, parseArgs, reconcile } from './export.mjs';
import {
  KIND_WORDS, MIN_CLASS, OBJECT_TYPES, REWORK_TAG, WORK_TYPES, anchors, backtest, bottomUp, buildItems, buildObjects, bundles, classCoverage,
  classTable, compare, groupSums, hourBands, inSample, leaveOneOut, objectSizeOracle, personFactors, personStability, quantile, randomPackages,
  score, shareCheck, spearman, stageShares, summarize, typeResiduals, varianceShare,
} from './rcf.mjs';
import {
  barChart, creationWeekdays, daySummary, densityChart, entryDelays, entrySessions, entrySizes, humps, multiplesShare, page,
  personDays, personMonths, repeatRuns, runSummary, scatterChart, sessionSummary,
} from './forensics.mjs';

const DAY = 86400000;
const BASE = 'тип';
// Общие слова о виде объекта: метку с таким названием можно показать.
const CATEGORY_WORDS = new Set([...KIND_WORDS, REWORK_TAG]);
// Что в тексте описания могло бы заранее говорить о размере работы.
const DESCRIPTION_SIGNS = [
  ['число полигонов или треугольников', /\d[\d\s.,]*\s*(k|к|тыс)?\.?\s*(tris?\b|triangles?|треуг|poly(gon)?s?\b|полигон)/i],
  ['размер текстур', /\b(256|512|1024|2048|4096|8192)\b|\b[1248]k\b/i],
  ['габариты в метрах или сантиметрах', /\d+([.,]\d+)?\s*(м|см|m|cm|meters?|метр)\b/i],
  ['количество штук или вариантов', /\b\d+\s*(шт|pcs|pieces|вариант|variants?)\b|\bx\s?\d+\b/i],
  ['оценка в часах', /\d+\s*(h\b|hours?\b|ч\b|час)/i],
  ['ссылка', /https?:\/\//i],
  ['картинка', /!\[|<img|\.(png|jpe?g)\b/i],
];
// Слова, по которым в названии можно было бы узнать стиль или движок проекта.
const STYLE_WORDS = /unreal|\bue\s?\d?\b|unity|godot|cryengine|stylized|styliz|realis|photoreal|\bpbr\b|hand.?paint|low.?poly|cartoon|toon|стилиз|реализ|движок|engine|style|стиль/i;

export function loadDump(dir) {
  const cards = loadFrom(dir, 'cards');
  if (!cards) throw new Error('В папке нет cards.json. Укажите папку выгрузки через --dir.');
  const customProperties = loadFrom(dir, 'custom_properties') || [];
  let propertyValues = loadFrom(dir, 'custom_property_values');
  if (!propertyValues) {
    // Выгрузка от 2026-11-24 хранит значения сложности отдельным файлом.
    const complexity = customProperties.find((p) => p.name === 'Сложность' && p.type === 'select');
    propertyValues = complexity ? { [complexity.id]: loadFrom(dir, 'complexity_values') || [] } : {};
  }
  const dump = {
    cards,
    cardTypes: loadFrom(dir, 'card_types') || [],
    customProperties,
    propertyValues,
    boards: loadFrom(dir, 'boards') || [],
    tags: loadFrom(dir, 'tags') || [],
    users: loadFrom(dir, 'users') || [],
    spaces: loadFrom(dir, 'spaces') || [],
    timeLogs: loadFrom(dir, 'time_logs'),
    history: loadFrom(dir, 'location_history'),
    descriptions: loadFrom(dir, 'descriptions'),
  };
  return { ...dump, items: withObjectSize(buildItems(dump)) };
}

// Калибр объекта по факту — заведомо нечестный признак: нужен только для сравнения в проверке.
function withObjectSize(items) {
  const oracle = objectSizeOracle(items.filter(inSample));
  for (const item of items) item.objectSize = oracle.get(item.id) ?? null;
  return items;
}

const pct = (value) => (Number.isFinite(value) ? `${Math.round(value * 100)}%` : '—');
const num = (value, digits = 1) => (Number.isFinite(value) ? value.toFixed(digits) : '—');
const signed = (value) => (Number.isFinite(value) ? `${value > 0 ? '+' : ''}${Math.round(value * 100)}%` : '—');
const total = (values) => values.reduce((a, b) => a + b, 0);
const half = (ms) => {
  const date = new Date(ms);
  return `${date.getUTCFullYear()}-${date.getUTCMonth() < 6 ? 'H1' : 'H2'}`;
};
const quarter = (ms) => {
  const date = new Date(ms);
  return `${date.getUTCFullYear()}Q${Math.floor(date.getUTCMonth() / 3) + 1}`;
};
const month = (ms) => new Date(ms).toISOString().slice(0, 7);

function printTable(header, rows) {
  const widths = header.map((title, column) => Math.max(title.length, ...rows.map((row) => String(row[column]).length)));
  const line = (cells) => cells.map((cell, column) => String(cell).padEnd(widths[column])).join('  ').trimEnd();
  console.log(line(header));
  for (const row of rows) console.log(line(row));
}

function countTable(title, rows, rowOf, columnOf) {
  const columns = [...new Set(rows.map(columnOf))].sort();
  const groups = new Map();
  for (const row of rows) {
    const key = rowOf(row);
    if (!groups.has(key)) groups.set(key, new Map());
    groups.get(key).set(columnOf(row), (groups.get(key).get(columnOf(row)) || 0) + 1);
  }
  console.log(`\n${title}`);
  printTable(['', ...columns, 'всего'], [...groups.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0])))
    .map(([key, counts]) => [key, ...columns.map((column) => counts.get(column) || 0), total([...counts.values()])]));
}

// ---------- Карта данных ----------

function map({ dump }) {
  const { cards, items, timeLogs, history, tags } = dump;
  const work = items.filter((item) => WORK_TYPES.includes(item.type));
  const sample = items.filter(inSample);
  const stateName = (item) => ({ 1: '1 в очереди', 2: '2 в работе', 3: '3 готово' }[item.state]);

  console.log(`Карточек в выгрузке: ${cards.length}. Производственных (типы стадий и объектов): ${work.length}.`);
  console.log(`Выборка для классов (готово, без подзадач, время записано): ${sample.length}.`);
  const range = sample.map((item) => item.end).sort((a, b) => a - b);
  console.log(`Работа закончена с ${new Date(range[0]).toISOString().slice(0, 10)} по ${new Date(range.at(-1)).toISOString().slice(0, 10)}.`);

  countTable('Выборка: тип × полугодие окончания работы', sample, (item) => item.type, (item) => half(item.end));
  countTable('Выборка: тип × пайплайн', sample, (item) => item.type, (item) => item.pipeline);
  countTable('Выборка: тип × сложность', sample, (item) => item.type, (item) => item.complexity || 'не указана');
  countTable('Производственные карточки: сложность по состоянию', work, stateName, (item) => item.complexity || 'не указана');
  countTable('Производственные карточки: сложность по полугодию создания', work, (item) => half(item.created), (item) => (item.complexity ? 'указана' : 'нет'));
  countTable('Производственные карточки: оценка в часах по состоянию', work, stateName, (item) => (item.estimate ? 'есть' : 'нет'));
  countTable('Производственные карточки: оценка по полугодию создания', work, (item) => half(item.created), (item) => (item.estimate ? 'есть' : 'нет'));
  const sized = cards.filter((card) => card.size !== null && card.size !== undefined).length;
  console.log(`\nПоле «Размер» (size) заполнено у ${sized} карточек из ${cards.length}.`);

  const hours = sample.map((item) => item.hours);
  const s = summarize(hours);
  console.log(`\nЧасы в выборке: P20 ${num(s.p20)}, P50 ${num(s.p50)}, P80 ${num(s.p80)}, среднее ${num(s.mean)}.`);
  console.log(`  Меньше часа: ${sample.filter((item) => item.hours < 1).length}; больше 100 часов: ${sample.filter((item) => item.hours > 100).length}.`);

  // Люди: только сводные числа.
  const perPerson = new Map();
  for (const item of sample) if (item.performer !== null) perPerson.set(item.performer, (perPerson.get(item.performer) || 0) + 1);
  const counts = [...perPerson.values()].sort((a, b) => b - a);
  console.log(`\nИсполнителей в выборке: ${counts.length}; с 20 и более карточками: ${counts.filter((n) => n >= 20).length}; с 5 и более: ${counts.filter((n) => n >= 5).length}.`);
  console.log(`  Исполнитель неизвестен: ${sample.filter((item) => item.performer === null).length}.`);

  if (timeLogs) {
    const check = reconcile(cards, timeLogs);
    console.log(`\nЗаписей времени: ${timeLogs.length}. С комментарием: ${timeLogs.filter((log) => log.comment).length}. Разных ролей в записях: ${new Set(timeLogs.map((log) => log.role_id)).size}.`);
    console.log(`  Сумма записей против счётчика карточки. Без подзадач: совпало ${check.leafMatched}, расходится ${check.leafMismatched}. С подзадачами: совпало ${check.parentMatched}, расходится ${check.parentMismatched}.`);
    console.log(`  В выборке: время писали двое и больше — ${sample.filter((item) => item.performers > 1).length} карточек; главный исполнитель записал меньше 80% часов — ${sample.filter((item) => item.performerShare !== null && item.performerShare < 0.8).length}.`);
    console.log(`  Главный исполнитель не совпадает с ответственным: ${sample.filter((item) => item.responsible !== null && item.performer !== item.responsible).length}; ответственного нет: ${sample.filter((item) => item.responsible === null).length}.`);
    const days = (values) => [0.25, 0.5, 0.75].map((p) => Math.round(quantile(values, p))).join(' / ');
    console.log('  Даты столбцов против записей времени, дни (четверть / медиана / три четверти):');
    console.log(`    от последней записи до перевода в «Готово»: ${days(sample.map((item) => (item.done - item.end) / DAY))};`);
    console.log(`    от перевода в работу до первой записи: ${days(sample.filter((item) => item.moved !== null).map((item) => (item.start - item.moved) / DAY))};`);
    console.log(`    от первой записи до последней: ${days(sample.map((item) => (item.end - item.start) / DAY))}.`);
    const closing = new Map();
    for (const item of sample) closing.set(month(item.done), (closing.get(month(item.done)) || 0) + 1);
    const ranked = [...closing.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
    const top = ranked.map(([, count]) => count);
    console.log(`    месяцев, когда карточки переводили в «Готово»: ${closing.size}; на три самых больших (${ranked.map(([name]) => name).join(', ')}) приходится ${top.join(' + ')} карточек из ${sample.length}.`);
  } else {
    console.log('\nЗаписей времени в выгрузке нет: исполнителем считается ответственный карточки, датами — даты столбцов.');
  }

  if (history) {
    console.log(`\nСтрок истории перемещений: ${history.length}.`);
    countTable('Выборка: сколько раз карточку возвращали в более ранний столбец', sample, (item) => item.type, (item) => (item.returns >= 2 ? '2 и больше' : String(item.returns)));
  }

  console.log('\nМетки (под номерами). Столбцы: производственных карточек, из них в выборке, медиана часов с меткой и без неё.');
  printTable(['метка', 'название', 'карточек', 'в выборке', 'медиана с', 'медиана без'], tags.map((tag, index) => {
    const withTag = sample.filter((item) => item.tags.has(tag.id));
    const without = sample.filter((item) => !item.tags.has(tag.id));
    // Название печатается, только если это общее слово о категории объекта: остальные могут быть названиями проектов.
    const name = CATEGORY_WORDS.has(String(tag.name || '').trim().toLowerCase()) ? tag.name : 'скрыто';
    return [index + 1, name, work.filter((item) => item.tags.has(tag.id)).length, withTag.length,
      withTag.length >= MIN_CLASS ? num(quantile(withTag.map((item) => item.hours), 0.5)) : '—',
      without.length >= MIN_CLASS ? num(quantile(without.map((item) => item.hours), 0.5)) : '—'];
  }));

  const sizes = (keyOf) => {
    const groups = new Map();
    for (const item of sample) groups.set(keyOf(item), (groups.get(keyOf(item)) || 0) + 1);
    return [...groups.values()].sort((a, b) => b - a);
  };
  console.log(`\nТем (lane) в выборке: ${sizes((item) => item.lane).length}; карточек по темам: ${sizes((item) => item.lane).join(', ')}.`);
  console.log(`Досок в выборке: ${sizes((item) => item.board).length}; карточек по доскам: ${sizes((item) => item.board).join(', ')}.`);

  // Содержимое задач: что в карточке есть кроме полей.
  const cardById = new Map(cards.map((card) => [card.id, card]));
  const has = (list, test) => list.filter((item) => test(cardById.get(item.id))).length;
  const objects = items.filter((item) => OBJECT_TYPES.includes(item.type));
  console.log(`\nСодержимое карточек. Производственных ${work.length}: с описанием ${has(work, (card) => card.description_filled)}, с файлами ${has(work, (card) => (card.files || []).length > 0)}, с комментариями ${has(work, (card) => card.comments_total > 0)}, с чек-листами ${has(work, (card) => (card.checklists || []).length > 0)}, со сроком ${has(work, (card) => card.due_date)}.`);
  console.log(`  Объектов ${objects.length}: с описанием ${has(objects, (card) => card.description_filled)}, с файлами ${has(objects, (card) => (card.files || []).length > 0)}.`);
  if (dump.descriptions) {
    const text = new Map(dump.descriptions.map((row) => [row.card_id, row.description]));
    const described = objects.filter((item) => text.has(item.id));
    console.log(`  Тексты описаний выгружены: карточек с текстом ${dump.descriptions.length}. У объектов с описанием (${described.length}) длина текста, символов (четверть / медиана / три четверти): ${[0.25, 0.5, 0.75].map((p) => Math.round(quantile(described.map((item) => text.get(item.id).length), p))).join(' / ')}.`);
    console.log('  В скольких описаниях объектов встречается:');
    for (const [name, pattern] of DESCRIPTION_SIGNS) console.log(`    ${name}: ${described.filter((item) => pattern.test(text.get(item.id))).length}`);
  }

  // Ревью: дописывают ли время после перевода карточки в столбец ревью.
  const reviewed = sample.filter((item) => item.afterReviewShare !== null);
  if (reviewed.length) {
    const after = total(reviewed.map((item) => item.afterReviewShare * item.hours)) / total(reviewed.map((item) => item.hours));
    console.log(`\nСтолбец ревью: через него прошли ${reviewed.length} карточек выборки. После первого перевода на ревью записано ${pct(after)} их часов.`);
    console.log(`  Ничего не дописано: ${reviewed.filter((item) => item.afterReviewShare === 0).length}; дописано больше 10% часов: ${reviewed.filter((item) => item.afterReviewShare > 0.1).length}; больше 30%: ${reviewed.filter((item) => item.afterReviewShare > 0.3).length}.`);
    const days = (values) => [0.25, 0.5, 0.75].map((p) => Math.round(quantile(values, p))).join(' / ');
    console.log(`  От первого перевода на ревью до «Готово», дни (четверть / медиана / три четверти): ${days(reviewed.map((item) => (item.done - item.firstReview) / DAY))}; от последней записи времени до первого ревью: ${days(reviewed.map((item) => (item.firstReview - item.end) / DAY))}.`);
    const waiting = items.filter((item) => WORK_TYPES.includes(item.type) && item.leaf && item.state !== 3 && item.hours > 0 && item.afterReviewShare !== null);
    console.log(`  Не в «Готово», но уже побывали на ревью: ${waiting.length}; из них после ревью ничего не дописано: ${waiting.filter((item) => item.afterReviewShare === 0).length}.`);
  }

  // Стиль и движок: есть ли о них хоть слово в названиях. Сами названия не печатаются.
  const titles = [
    ...dump.spaces.map((space) => space.title),
    ...dump.boards.map((board) => board.title),
    ...dump.boards.flatMap((board) => (board.lanes || []).map((lane) => lane.title)),
    ...tags.map((tag) => tag.name),
    ...dump.customProperties.map((property) => property.name),
  ];
  console.log(`Названий пространств, досок, тем, меток и дополнительных полей: ${titles.length}; со словами о стиле или движке: ${titles.filter((title) => STYLE_WORDS.test(title || '')).length}.`);
}

// ---------- Какую долю часов покрывает выборка ----------

function coverage({ dump }) {
  if (!dump.timeLogs) {
    console.log('Записей времени в выгрузке нет.');
    return;
  }
  const itemById = new Map(dump.items.map((item) => [item.id, item]));
  const bucket = (item) => {
    if (!item) return 'карточки нет в выгрузке';
    if (!WORK_TYPES.includes(item.type)) return 'не производство (внутренние, отсутствия, прочее)';
    if (!item.leaf) return 'оболочка объекта, у которого есть стадии';
    return item.state === 3 ? 'В ВЫБОРКЕ: готовые карточки без подзадач' : 'карточки без подзадач, не переведённые в «Готово»';
  };
  const periods = new Map();
  for (const log of dump.timeLogs) {
    const period = half(Date.parse(log.for_date));
    if (!periods.has(period)) periods.set(period, new Map());
    const key = bucket(itemById.get(log.card_id));
    periods.get(period).set(key, (periods.get(period).get(key) || 0) + log.time_spent);
  }
  const keys = [...new Set([...periods.values()].flatMap((m) => [...m.keys()]))].sort();
  const names = [...periods.keys()].sort();
  const all = (key) => total(names.map((name) => periods.get(name).get(key) || 0));
  const grand = total(keys.map(all));
  console.log('Куда записаны часы: доля от всех записанных часов полугодия.');
  printTable(['куда записаны часы', ...names, 'за всё время'], keys.map((key) => [
    key,
    ...names.map((name) => pct((periods.get(name).get(key) || 0) / total([...periods.get(name).values()]))),
    pct(all(key) / grand),
  ]));

  const open = dump.items.filter((item) => WORK_TYPES.includes(item.type) && item.leaf && item.state !== 3 && item.hours > 0);
  const stale = open.filter((item) => item.end !== null && item.end < lastLogDay(dump) - 45 * DAY);
  const sample = dump.items.filter(inSample);
  console.log(`\nНе в «Готово», но с часами: карточек ${open.length}, медиана ${num(quantile(open.map((item) => item.hours), 0.5))} ч, P80 ${num(quantile(open.map((item) => item.hours), 0.8))} ч.`);
  console.log(`  Из них без записей времени последние 45 дней: ${stale.length}.`);
  console.log(`Для сравнения, готовые карточки выборки: ${sample.length}, медиана ${num(quantile(sample.map((item) => item.hours), 0.5))} ч, P80 ${num(quantile(sample.map((item) => item.hours), 0.8))} ч.`);
}

function lastLogDay(dump) {
  return Math.max(...dump.timeLogs.map((log) => Date.parse(log.for_date)));
}

// ---------- Таблицы классов ----------

// Отметка «один человек»: в классе работал один исполнитель или один сделал больше 80% карточек.
// Цифра такого класса — это цифра одного человека, в документ она не идёт.
function printClasses(title, items, features) {
  const table = classTable(items, features);
  const shown = table.filter((row) => row.n >= MIN_CLASS);
  console.log(`\n${title}`);
  printTable([...features, 'N', 'P50', 'P80', 'P80−P50', 'P80/P50', 'среднее', 'один человек'], shown.map((row) => [
    ...row.values, row.n, num(row.p50), num(row.p80), num(row.p80 - row.p50), num(row.p80 / row.p50), num(row.mean),
    row.people < 2 || row.topShare > 0.8 ? 'да' : '',
  ]));
  const small = table.filter((row) => row.n < MIN_CLASS);
  console.log(`  Классов меньше ${MIN_CLASS} карточек (без статистики): ${small.length}, в них карточек: ${total(small.map((row) => row.n))}.`);
}

function classes({ dump }) {
  const sample = dump.items.filter(inSample);
  printClasses('Класс = тип', sample, ['type']);
  printClasses('Класс = тип × сложность', sample, ['type', 'complexity']);
  printClasses('Класс = тип × пайплайн', sample, ['type', 'pipeline']);
  printClasses('Класс = тип × пайплайн × сложность', sample, ['type', 'pipeline', 'complexity']);
}

// ---------- Что несёт разброс ----------

function spread({ dump }) {
  const sample = dump.items.filter(inSample);
  const logHours = new Map(sample.map((item) => [item.id, Math.log(item.hours)]));
  const residual = typeResiduals(sample);
  const typeShare = varianceShare(sample, (item) => logHours.get(item.id), (item) => item.type);
  console.log(`Карточек: ${sample.length}. Тип объясняет ${pct(typeShare.share)} разброса логарифма часов.`);
  // Та же мера, что «промах» в проверке: медиана отклонения, а не стандартное отклонение.
  const typical = Math.exp(quantile([...residual.values()].map((value) => Math.abs(value)), 0.5));
  console.log(`Половина карточек отстоит от медианы своего типа больше чем в ${num(typical, 1)} раза в ту или другую сторону (медианы взяты по всей выборке сразу).`);

  const groupings = [
    ['сложность', (item) => item.complexity],
    ['пайплайн', (item) => item.pipeline],
    ['исполнитель', (item) => item.performer],
    ['тема', (item) => item.lane],
    ['квартал начала работы', (item) => quarter(item.start)],
    ['тема × квартал', (item) => `${item.lane}|${quarter(item.start)}`],
    ['объект (стадии одного объекта)', (item) => item.objectId],
    ['пак (эпик)', (item) => item.epic],
    ['серия (первое слово названия объекта)', (item) => item.series],
    ['вид объекта (набор общих меток)', (item) => item.kind],
    ['новый объект или переработка (метка)', (item) => item.novelty],
    ['число стадий объекта (итоговое)', (item) => item.stages],
    ...dump.tags.map((tag, index) => ({ tag, index, n: sample.filter((item) => item.tags.has(tag.id)).length }))
      .filter(({ n }) => n >= 20 && n <= sample.length - 20)
      .map(({ tag, index }) => [`метка ${index + 1}`, (item) => (item.tags.has(tag.id) ? 1 : 0)]),
  ];
  console.log('\nКакую долю оставшегося разброса (после типа) объясняет группировка:');
  printTable(['группировка', 'доля', 'групп', 'карточек'], groupings.map(([name, groupOf]) => {
    const result = varianceShare(sample, (item) => residual.get(item.id), groupOf);
    return [name, pct(result.share), result.groups, result.cards];
  }));

  // Человека от объекта отделить можно только там, где стадии одного объекта делали разные люди.
  // Долю человека внутри объекта программа не считает: способ «вычесть среднее объекта и посмотреть
  // долю по исполнителю» при таком числе объектов и людей печатает ноль почти при любом раскладе.
  const byObject = new Map();
  for (const item of sample) {
    if (item.objectId === null) continue;
    if (!byObject.has(item.objectId)) byObject.set(item.objectId, []);
    byObject.get(item.objectId).push(item);
  }
  const objects = [...byObject.values()].filter((members) => members.length >= 2);
  const mixed = objects.filter((members) => new Set(members.map((item) => item.performer)).size >= 2);
  console.log(`\nОбъектов с двумя и более карточками выборки: ${objects.length}; из них стадии делали разные люди: ${mixed.length} (карточек ${total(mixed.map((m) => m.length))}).`);
  const itemById = new Map(dump.items.map((item) => [item.id, item]));
  const staged = sample.filter((item) => item.objectId !== null && itemById.has(item.objectId));
  console.log(`\nСложность стадии совпадает со сложностью её объекта: ${staged.filter((item) => item.complexity === itemById.get(item.objectId).complexity).length} из ${staged.length}.`);

  // Хвост: чем карточки выше P80 своего типа отличаются от карточек не выше медианы.
  const byType = new Map();
  for (const item of sample) {
    if (!byType.has(item.type)) byType.set(item.type, []);
    byType.get(item.type).push(item.hours);
  }
  const position = (item) => {
    const values = byType.get(item.type);
    if (values.length < MIN_CLASS) return null;
    if (item.hours > quantile(values, 0.8)) return 'выше P80';
    return item.hours <= quantile(values, 0.5) ? 'не выше P50' : 'между';
  };
  const afterReview = (group) => {
    const reviewed = group.filter((item) => item.afterReviewShare !== null);
    return reviewed.length ? pct(total(reviewed.map((item) => item.afterReviewShare * item.hours)) / total(reviewed.map((item) => item.hours))) : '—';
  };
  console.log('\nХвост (карточки выше P80 своего типа) против обычных (не выше P50):');
  printTable(
    ['часть', 'карточек', 'доля часов со словами о правках', 'доля часов после первого ревью', 'были возвраты', 'время писали двое и больше', 'сложность выше простой', 'дней от первой записи до последней'],
    ['не выше P50', 'между', 'выше P80'].map((part) => {
      const group = sample.filter((item) => position(item) === part);
      const share = (test) => pct(group.filter(test).length / group.length);
      const rework = group.filter((item) => item.reworkShare !== null).map((item) => item.reworkShare);
      return [
        part, group.length,
        rework.length ? pct(total(rework) / rework.length) : '—',
        afterReview(group),
        group.length && group[0].returns !== null ? share((item) => item.returns >= 1) : '—',
        share((item) => item.performers >= 2),
        share((item) => item.complexity !== null && item.complexity !== 'Простая'),
        num(quantile(group.map((item) => (item.end - item.start) / DAY), 0.5), 0),
      ];
    }),
  );
}

// ---------- Проверка на истории ----------

function models(dump) {
  const sample = dump.items.filter(inSample);
  const tagModels = dump.tags
    .map((tag, index) => ({ tag, index, n: sample.filter((item) => item.tags.has(tag.id)).length }))
    .filter(({ n }) => n >= 20 && n <= sample.length - 20)
    .map(({ tag, index }) => ({ name: `тип + метка ${index + 1}`, levels: [['type', `tag:${tag.id}`], ['type'], []] }));
  return [
    { name: 'все карточки', levels: [[]] },
    { name: BASE, levels: [['type'], []] },
    { name: 'тип + сложность', levels: [['type', 'complexity'], ['type'], []] },
    { name: 'тип + пайплайн', levels: [['type', 'pipeline'], ['type'], []] },
    { name: 'тип + пайплайн + сложность', levels: [['type', 'pipeline', 'complexity'], ['type', 'complexity'], ['type'], []] },
    { name: 'тип + тема', levels: [['type', 'lane'], ['type'], []] },
    { name: 'тип + вид объекта', levels: [['type', 'kind'], ['type'], []] },
    { name: 'тип + новый или переработка', levels: [['type', 'novelty'], ['type'], []] },
    { name: 'тип + вид + новый или переработка', levels: [['type', 'kind', 'novelty'], ['type', 'novelty'], ['type'], []] },
    { name: 'тип + пак (эпик)', levels: [['type', 'epic'], ['type'], []] },
    { name: 'тип + серия', levels: [['type', 'series'], ['type'], []] },
    { name: 'серия без типа', levels: [['series'], ['type'], []] },
    { name: 'ЗАРАНЕЕ НЕИЗВЕСТНО: тип + число стадий объекта', levels: [['type', 'stages'], ['type'], []] },
    ...tagModels,
    { name: 'тип, очистка по человеку', levels: [['type'], []], person: true },
    { name: 'тип + сложность, очистка по человеку', levels: [['type', 'complexity'], ['type'], []], person: true },
    { name: 'тип + калибр по сделанным стадиям', levels: [['type', 'calibre'], ['type'], []], derive: { calibre: 'siblings' } },
    { name: 'тип + сложность + калибр по стадиям', levels: [['type', 'complexity', 'calibre'], ['type', 'complexity'], ['type'], []], derive: { calibre: 'siblings' } },
    { name: 'тип, последние 20 карточек класса', levels: [['type'], []], recent: 20 },
    { name: 'тип + сложность, последние 20', levels: [['type', 'complexity'], ['type'], []], recent: 20 },
    { name: 'НЕЧЕСТНО: тип + корзины по факту карточки', levels: [['type', 'oracle'], ['type'], []], derive: { oracle: 'oracle' } },
    { name: 'НЕЧЕСТНО: тип + калибр объекта по факту', levels: [['type', 'objectSize'], ['type'], []] },
  ];
}

// Короткий набор для проверки настроек.
const CORE = ['все карточки', BASE, 'тип + сложность', 'тип + сложность, последние 20', 'тип, очистка по человеку', 'НЕЧЕСТНО: тип + калибр объекта по факту'];

const byMonth = (row) => month(row.start);

// Вариант «лучше» или «хуже» базового, только если это видно при обоих способах перебора:
// по объектам и по месяцам начала. Карточки одного месяца похожи, и перебор по месяцам строже.
function verdict(rows, name) {
  const byObject = compare(rows, name, BASE);
  const monthly = compare(rows, name, BASE, { groupOf: byMonth });
  let text = 'не различимо';
  if (byObject.distinct && monthly.distinct && Math.sign(byObject.diff) === Math.sign(monthly.diff)) text = byObject.diff < 0 ? 'лучше' : 'хуже';
  const range = (c) => `${Math.round(c.low * 100)}…${Math.round(c.high * 100)}%`;
  return { diff: signed(byObject.diff), byObject: range(byObject), monthly: range(monthly), text };
}

function printScores(title, rows, list) {
  console.log(`\n${title}. Проверено карточек: ${rows.length}.`);
  if (!rows.length) return;
  printTable(
    ['вариант классов', 'факт ≤ P50', 'факт ≤ P80', '±30% от P50', '±50%', 'промах, раз', 'P80/P50', 'штраф', 'к базе', 'интервал по объектам', 'интервал по месяцам', 'вывод'],
    list.map((model) => {
      const s = score(rows, model.name);
      const v = model.name === BASE ? { diff: '—', byObject: '—', monthly: '—', text: 'база' } : verdict(rows, model.name);
      return [model.name, pct(s.below50), pct(s.below80), pct(s.within30), pct(s.within50), num(s.missFactor, 2), num(s.spread, 2), num(s.loss, 3), v.diff, v.byObject, v.monthly, v.text];
    }),
  );
}

// Вариант и база на одних и тех же карточках — только там, где у варианта нашёлся свой подробный класс.
// Остальные карточки вариант предсказывает так же, как более крупный класс, и разницы там быть не может.
function printOwnClass(rows, list) {
  console.log('\nТолько карточки, где у варианта набрался свой подробный класс (не меньше 5 карточек в истории):');
  printTable(
    ['вариант классов', 'карточек', 'доля', 'промах варианта, раз', 'промах базы, раз', 'штраф варианта', 'штраф базы', 'к базе', 'интервал по месяцам', 'вывод'],
    list.filter((model) => model.name !== BASE && model.levels.length > 1).map((model) => {
      const own = rows.filter((row) => row.predictions[model.name].level === 0);
      if (own.length < 2 * MIN_CLASS) return [model.name, own.length, pct(own.length / rows.length), '—', '—', '—', '—', '—', '—', 'мало карточек'];
      const mine = score(own, model.name);
      const base = score(own, BASE);
      const c = compare(own, model.name, BASE, { groupOf: byMonth });
      const text = c.distinct ? (c.diff < 0 ? 'лучше' : 'хуже') : 'не различимо';
      return [model.name, own.length, pct(own.length / rows.length), num(mine.missFactor, 2), num(base.missFactor, 2), num(mine.loss, 3), num(base.loss, 3), signed(c.diff), `${Math.round(c.low * 100)}…${Math.round(c.high * 100)}%`, text];
    }),
  );
}

function backtestCommand({ dump }) {
  const list = models(dump);
  const sample = dump.items.filter(inSample);

  const rolling = backtest(dump.items, list);
  printScores('Скользящая проверка: каждая карточка предсказана по карточкам, работа над которыми закончилась до её начала', rolling, list);
  printOwnClass(rolling, list);

  // Та же таблица при проверке «без одной»: в класс попадают и будущие соседи карточки.
  const loo = leaveOneOut(dump.items, list);
  const only = (rows, name) => rows.filter((row) => row.predictions[name].level === 0);
  console.log('\nЧестная по времени проверка против проверки «без одной» (в классе есть и карточки, сделанные позже).');
  printTable(
    ['вариант классов', 'промах, раз: по времени', 'без одной', 'в полтора раза от P50: по времени', 'без одной', 'P80/P50: по времени', 'без одной', 'свой класс: по времени', 'без одной'],
    list.filter((model) => !model.person && !model.derive && !model.recent).map((model) => {
      const a = score(rolling, model.name);
      const b = score(loo, model.name);
      return [model.name, num(a.missFactor, 2), num(b.missFactor, 2), pct(a.withinFactor), pct(b.withinFactor), num(a.spread, 2), num(b.spread, 2),
        pct(only(rolling, model.name).length / rolling.length), pct(only(loo, model.name).length / loo.length)];
    }),
  );
  console.log(`  Проверено карточек: по времени ${rolling.length}, без одной ${loo.length}.`);

  console.log(`\nКлассы «${BASE}» по кварталу начала работы: насколько прогноз держится во времени.`);
  const quarters = [...new Set(rolling.map((row) => quarter(row.start)))].sort();
  printTable(['квартал', 'карточек', 'факт ≤ P50', 'факт ≤ P80', 'медиана факт / P50'], quarters.map((name) => {
    const rows = rolling.filter((row) => quarter(row.start) === name);
    const s = score(rows, BASE);
    return [name, rows.length, pct(s.below50), pct(s.below80), num(quantile(rows.map((row) => row.actual / row.predictions[BASE].p50), 0.5), 2)];
  }));

  const ends = sample.map((item) => item.end).sort((a, b) => a - b);
  const freezeAt = ends[Math.floor(ends.length * 0.6)];
  const frozen = backtest(dump.items, list, { freezeAt });
  printScores(`Один разрез: история до ${new Date(freezeAt).toISOString().slice(0, 10)}, проверка на карточках, начатых позже`, frozen, list);

  console.log(`\nПакеты: сумма факта против суммы прогнозов (скользящая проверка, классы «${BASE}»).`);
  for (const [title, groupOf, minSize] of [
    ['Объект (стадии одного объекта, 3 и больше)', (row) => row.object, 3],
    ['Месяц начала работы (10 и больше карточек)', byMonth, 10],
  ]) {
    const b = bundles(rolling, BASE, groupOf, { minSize });
    console.log(`  ${title}: пакетов ${b.bundles}, карточек ${b.cards}.`);
    console.log(`    Факт к сумме P50: медиана ${num(b.actualToP50, 2)}, по всем пакетам вместе ${num(b.totalActualToP50, 2)}. Факт к сумме средних: медиана ${num(b.actualToMean, 2)}, вместе ${num(b.totalActualToMean, 2)}.`);
    console.log(`    Уложились в сумму P50: ${pct(b.belowP50)}, в сумму средних: ${pct(b.belowMean)}, в сумму P80: ${pct(b.belowP80)}.`);
  }
  const months = new Map();
  for (const row of rolling) {
    if (!months.has(byMonth(row))) months.set(byMonth(row), []);
    months.get(byMonth(row)).push(row);
  }
  const monthly = [...months.entries()].filter(([, rows]) => rows.length >= 10).sort();
  const of = (rows, key, name = BASE) => total(rows.map((row) => row.predictions[name][key]));
  console.log('  Месяцы по порядку: сумма факта к сумме прогнозов.');
  printTable(['месяц', 'карточек', 'факт / сумма P50', 'факт / сумма средних', 'факт / сумма P80'], monthly.map(([, rows], index) => {
    const actual = total(rows.map((row) => row.actual));
    return [index + 1, rows.length, num(actual / of(rows, 'p50'), 2), num(actual / of(rows, 'mean'), 2), num(actual / of(rows, 'p80'), 2)];
  }));
  const ratios = monthly.map(([, rows]) => total(rows.map((row) => row.actual)) / of(rows, 'mean'));
  console.log(`  Факт к сумме средних по месяцам: от ${num(Math.min(...ratios), 2)} до ${num(Math.max(...ratios), 2)}, P20 ${num(quantile(ratios, 0.2), 2)}, медиана ${num(quantile(ratios, 0.5), 2)}, P80 ${num(quantile(ratios, 0.8), 2)}.`);
  const miss = (key, name) => num(Math.exp(quantile(monthly.map(([, rows]) => Math.abs(Math.log(total(rows.map((row) => row.actual)) / of(rows, key, name)))), 0.5)), 2);
  console.log('  Типичный промах суммы месяца, раз:');
  printTable(['вариант классов', 'по сумме средних', 'по сумме P50'], list.filter((model) => CORE.includes(model.name)).map((model) => [model.name, miss('mean', model.name), miss('p50', model.name)]));

  const stability = personStability(dump.items, [['type'], []]);
  console.log('\nКоэффициент человека (часы к медиане класса «тип»): ранняя половина истории против поздней.');
  console.log(`  Людей с 8 и более карточками в обеих половинах: ${stability.people}. Совпадение порядка (корреляция рангов): ${num(stability.correlation, 2)}. ` +
    `По ту же сторону от единицы: ${pct(stability.sameSide)}. Типичный сдвиг коэффициента между половинами: в ${num(stability.typicalShift, 2)} раза.`);
  if (stability.range) {
    console.log(`  Разброс коэффициентов у людей с 16 и более карточками (${stability.range.people} чел.): от ${num(stability.range.min, 2)} до ${num(stability.range.max, 2)}.`);
  }

  // Люди оценивали сами: только карточки, где есть оценка в часах.
  const itemById = new Map(dump.items.map((item) => [item.id, item]));
  const estimated = rolling.filter((row) => itemById.get(row.id).estimate).map((row) => ({ row, estimate: itemById.get(row.id).estimate }));
  if (estimated.length >= MIN_CLASS) {
    const within = (test) => pct(estimated.filter(test).length / estimated.length);
    const periods = new Set(estimated.map(({ row }) => half(row.start)));
    console.log(`\nКарточки с оценкой человека среди проверенных: ${estimated.length} (полугодий начала: ${periods.size}).`);
    console.log(`  Оценка человека: в ±30% — ${within(({ row, estimate }) => Math.abs(row.actual / estimate - 1) <= 0.3)}, факт не выше оценки — ${within(({ row, estimate }) => row.actual <= estimate)}.`);
    console.log(`  P50 класса «${BASE}»: в ±30% — ${within(({ row }) => Math.abs(row.actual / row.predictions[BASE].p50 - 1) <= 0.3)}, факт не выше P50 — ${within(({ row }) => row.actual <= row.predictions[BASE].p50)}.`);
  }
}

// ---------- Те же выводы при других настройках ----------

function sensitivity({ dump }) {
  const list = models(dump).filter((model) => CORE.includes(model.name));
  const show = (title, items, options) => {
    const rows = backtest(items, list, options);
    console.log(`\n${title}. Проверено карточек: ${rows.length}.`);
    printTable(['вариант классов', 'факт ≤ P50', 'факт ≤ P80', 'промах, раз', 'штраф', 'к базе', 'интервал по месяцам', 'вывод'], list.map((model) => {
      const s = score(rows, model.name);
      const v = model.name === BASE ? { diff: '—', monthly: '—', text: 'база' } : verdict(rows, model.name);
      return [model.name, pct(s.below50), pct(s.below80), num(s.missFactor, 2), num(s.loss, 3), v.diff, v.monthly, v.text];
    }));
  };
  show('Основная настройка: класс от 5 карточек, история от 30', dump.items, {});
  show('Класс от 10 карточек', dump.items, { minClass: 10 });
  show('Класс от 15 карточек', dump.items, { minClass: 15 });
  show('История от 100 карточек', dump.items, { minHistory: 100 });
  show('Коэффициент человека сжат слабее (вес единицы — 2 карточки)', dump.items, { shrink: 2 });

  if (dump.timeLogs) {
    // Карточки, которые не перевели в «Готово», но по которым 45 дней нет записей времени: считаем их законченными.
    const cutoff = lastLogDay(dump) - 45 * DAY;
    let added = 0;
    const widened = withObjectSize(dump.items.map((item) => {
      const stale = WORK_TYPES.includes(item.type) && item.leaf && item.state !== 3 && item.hours > 0 && item.end !== null && item.end < cutoff;
      if (stale) added += 1;
      return stale ? { ...item, state: 3 } : { ...item };
    }));
    show(`Вместе с карточками без записей времени последние 45 дней (добавлено ${added})`, widened, {});
  }
}

// ---------- Опись источников ----------

function sources({ dump }) {
  const { cards, items, timeLogs, history } = dump;
  const cardById = new Map(cards.map((card) => [card.id, card]));
  const work = items.filter((item) => WORK_TYPES.includes(item.type));
  const periods = [...new Set(work.map((item) => half(item.created)))].sort();
  const columns = [
    ['сложность', (item) => item.complexity],
    ['метка вида', (item) => item.kind],
    ['метка проекта', (item) => item.project],
    ['ответственный', (item) => item.responsible !== null],
    ['проверяющий', (item) => item.reviewer !== null],
    ['описание', (item) => cardById.get(item.id).description_filled],
    ['файлы', (item) => (cardById.get(item.id).files || []).length > 0],
    ['оценка в часах', (item) => item.estimate],
    ['срок', (item) => cardById.get(item.id).due_date],
    ['время записано', (item) => item.hours > 0],
  ];
  console.log(`Производственных карточек: ${work.length}. Доля заполненных по полугодию создания карточки.`);
  printTable(['создана', 'карточек', ...columns.map(([name]) => name)], periods.map((period) => {
    const rows = work.filter((item) => half(item.created) === period);
    return [period, rows.length, ...columns.map(([, test]) => pct(rows.filter(test).length / rows.length))];
  }));

  console.log(`\nТипы карточек: всего ${dump.cardTypes.length}; производственных с карточками: ${new Set(work.map((item) => item.type)).size}.`);
  const workBoards = new Set(work.map((item) => item.board));
  console.log(`Пространств: ${dump.spaces.length}; с производственными карточками: ${new Set(dump.boards.filter((board) => workBoards.has(board.id)).map((board) => board.space_id)).size}. Досок с производственными карточками: ${workBoards.size}.`);
  const titles = work.map((item) => String(cardById.get(item.id).title || ''));
  const words = new Map();
  for (const title of titles) for (const word of new Set(title.toLowerCase().split(/[^a-zа-яё]+/i).filter((w) => w.length >= 3))) words.set(word, (words.get(word) || 0) + 1);
  console.log(`Названия: длина, символов (четверть / медиана / три четверти) ${[0.25, 0.5, 0.75].map((p) => Math.round(quantile(titles.map((t) => t.length), p))).join(' / ')}; разных слов ${words.size}, из них у 15 и более карточек — ${[...words.values()].filter((n) => n >= 15).length}.`);
  console.log(`Карточек с чек-листами: ${work.filter((item) => (cardById.get(item.id).checklists || []).length > 0).length}; с комментариями: ${work.filter((item) => cardById.get(item.id).comments_total > 0).length}.`);

  if (history) {
    const dates = history.map((row) => row.changed).sort();
    console.log(`\nИстория перемещений: с ${dates[0].slice(0, 10)} по ${dates.at(-1).slice(0, 10)}, строк ${history.length}.`);
  }
  if (timeLogs) {
    const dates = timeLogs.map((log) => log.for_date).sort();
    console.log(`Записи времени: с ${dates[0].slice(0, 10)} по ${dates.at(-1).slice(0, 10)}, записей ${timeLogs.length}.`);
    const byPeriod = new Map();
    for (const log of timeLogs) {
      const period = half(Date.parse(log.for_date));
      if (!byPeriod.has(period)) byPeriod.set(period, { people: new Set(), cards: new Set(), logs: 0, commented: 0, minutes: [] });
      const entry = byPeriod.get(period);
      entry.people.add(log.user_id);
      entry.cards.add(log.card_id);
      entry.logs += 1;
      if (log.comment) entry.commented += 1;
      entry.minutes.push(log.time_spent);
    }
    printTable(['полугодие', 'записей', 'людей', 'карточек', 'с комментарием', 'минут в записи: медиана', 'три четверти'], [...byPeriod.entries()].sort().map(([period, entry]) => [
      period, entry.logs, entry.people.size, entry.cards.size, pct(entry.commented / entry.logs), Math.round(quantile(entry.minutes, 0.5)), Math.round(quantile(entry.minutes, 0.75)),
    ]));
    const loggers = new Set(timeLogs.map((log) => log.user_id));
    const accounts = new Set(dump.users.map((user) => user.id));
    console.log(`\nЛюди. Учётных записей сейчас: ${accounts.size}. Писали время: ${loggers.size}, из них нет среди нынешних учётных записей: ${[...loggers].filter((id) => !accounts.has(id)).length}.`);
  }
  const distinct = (valueOf) => new Set(work.map(valueOf).filter((value) => value !== null)).size;
  console.log(`  Разных ответственных у производственных карточек: ${distinct((item) => item.responsible)}; разных проверяющих: ${distinct((item) => item.reviewer)}.`);
  const sample = items.filter(inSample);
  console.log(`  В выборке: проверяющий указан у ${sample.filter((item) => item.reviewer !== null).length} из ${sample.length}; проверяющий совпадает с главным исполнителем у ${sample.filter((item) => item.reviewer !== null && item.reviewer === item.performer).length}.`);
}

// ---------- Сколько признаков выдерживает выборка ----------

function dimensions({ dump }) {
  const sample = dump.items.filter(inSample);
  const count = (test) => sample.filter(test).length;
  console.log(`Выборка: ${sample.length}. Заполнено: сложность ${count((i) => i.complexity)}, метка вида ${count((i) => i.kind)}, метка проекта ${count((i) => i.project)}, всё сразу ${count((i) => i.complexity && i.kind && i.project)}.`);
  const sizes = (keyOf) => {
    const groups = new Map();
    for (const item of sample) groups.set(keyOf(item), (groups.get(keyOf(item)) || 0) + 1);
    return [...groups.values()].sort((a, b) => b - a).join(', ');
  };
  console.log(`Карточек по значениям. Доска: ${sizes((i) => i.board)}. Метки проекта: ${sizes((i) => i.project)}. Сложность: ${sizes((i) => i.complexity)}.`);
  const boards = [...new Set(sample.map((item) => item.board))];
  console.log(`Доска против типа объекта: ${boards.map((board, index) => {
    const rows = sample.filter((item) => item.board === board);
    const types = new Map();
    for (const item of rows) types.set(item.pipeline, (types.get(item.pipeline) || 0) + 1);
    return `доска ${index + 1} — ${[...types.entries()].sort((a, b) => b[1] - a[1]).map(([type, n]) => `${type} ${n}`).join(', ')}`;
  }).join('; ')}.`);

  const sets = [
    ['стадия', ['type']],
    ['стадия + сложность', ['type', 'complexity']],
    ['стадия + доска (пайплайн)', ['type', 'board']],
    ['стадия + метки проекта', ['type', 'project']],
    ['стадия + метки вида', ['type', 'kind']],
    ['стадия + сложность + доска', ['type', 'complexity', 'board']],
    ['стадия + сложность + метки вида', ['type', 'complexity', 'kind']],
    ['стадия + сложность + метки проекта и вида + доска', ['type', 'complexity', 'project', 'kind', 'board']],
  ];
  const list = sets.map(([name, features]) => ({ name, levels: features.length > 1 ? [features, ['type'], []] : [features, []] }));
  const rolling = backtest(dump.items, list);
  const loo = leaveOneOut(dump.items, list);
  console.log('\nНа сколько классов набор признаков делит выборку и что из этого выходит:');
  printTable(
    ['признаки класса', 'классов', 'из них от 5 карточек', 'карточек в таких классах', 'свой класс при проверке по времени', 'промах, раз: по времени', 'без одной'],
    sets.map(([name, features]) => {
      const c = classCoverage(sample, features);
      return [name, c.classes, c.solid, pct(c.coverage), pct(rolling.filter((row) => row.predictions[name].level === 0).length / rolling.length),
        num(score(rolling, name).missFactor, 2), num(score(loo, name).missFactor, 2)];
    }),
  );
}

// ---------- Объект как единица ----------

function objectsCommand({ dump }) {
  const all = buildObjects(dump.items);
  const nested = dump.items.filter((item) => OBJECT_TYPES.includes(item.type) && item.objectId !== null).length;
  const withStages = all.filter((object) => object.members.length > 0);
  const timed = all.filter((object) => object.hours > 0);
  console.log(`Объектов (оболочек верхнего уровня): ${all.length}; ещё ${nested} оболочек вложены в другой объект и считаются его стадиями.`);
  console.log(`  Со стадиями: ${withStages.length}, без стадий: ${all.length - withStages.length}. С часами (свои плюс стадии): ${timed.length}, из них со стадиями ${timed.filter((o) => o.members.length > 0).length}.`);

  const staged = timed.filter((object) => object.members.length > 0);
  const stageHours = total(staged.map((object) => object.hours - object.shellHours));
  console.log(`  У объектов со стадиями на стадиях лежит ${pct(stageHours / total(staged.map((o) => o.hours)))} часов; часы только на стадиях — у ${staged.filter((o) => !(o.shellHours > 0)).length} из ${staged.length}, только на оболочке — у ${staged.filter((o) => o.timedStages === 0).length}.`);

  const stages = staged.flatMap((object) => object.members);
  const empty = stages.filter((stage) => !(stage.hours > 0));
  console.log(`\nСтадий внутри объектов с часами: ${stages.length}; без часов: ${empty.length} (${pct(empty.length / stages.length)}).`);
  console.log(`  Пустые по состоянию: в очереди ${empty.filter((s) => s.state === 1).length}, в работе или на ревью ${empty.filter((s) => s.state === 2).length}, в «Готово» ${empty.filter((s) => s.state === 3).length}.`);
  const emptyByType = new Map();
  for (const stage of stages) {
    // Название типа печатается, только если это известный производственный тип.
    const type = WORK_TYPES.includes(stage.type) ? stage.type : 'другой тип';
    const entry = emptyByType.get(type) || { all: 0, empty: 0 };
    entry.all += 1;
    if (!(stage.hours > 0)) entry.empty += 1;
    emptyByType.set(type, entry);
  }
  console.log(`  Пустые по типам: ${[...emptyByType.entries()].filter(([, e]) => e.empty > 0).sort((a, b) => b[1].empty - a[1].empty).map(([type, e]) => `${type} ${e.empty} из ${e.all}`).join('; ')}.`);
  const withEmptyDone = staged.filter((object) => object.members.some((stage) => !(stage.hours > 0) && stage.state === 3));
  const without = staged.filter((object) => !object.members.some((stage) => !(stage.hours > 0) && stage.state === 3));
  const shellShare = (list) => pct(total(list.map((o) => o.shellHours)) / total(list.map((o) => o.hours)));
  console.log(`  Объектов с пустой стадией в «Готово»: ${withEmptyDone.length}; у них на оболочке ${shellShare(withEmptyDone)} часов, у остальных ${without.length} объектов — ${shellShare(without)}.`);

  const done = timed.filter((object) => object.state === 3);
  const open = timed.filter((object) => object.state !== 3);
  const quiet = dump.timeLogs ? open.filter((object) => object.end < lastLogDay(dump) - 45 * DAY) : [];
  console.log(`\nЗакончен ли объект. Оболочка в «Готово»: ${done.length}; из них у ${done.filter((o) => o.openStages > 0).length} есть стадии с часами не в «Готово».`);
  console.log(`  Оболочка не в «Готово»: ${open.length}; из них без записей времени последние 45 дней: ${quiet.length}.`);
  if (dump.timeLogs) {
    const gaps = done.map((object) => (object.done - object.end) / DAY).filter(Number.isFinite);
    console.log(`  От последней записи по объекту до перевода оболочки в «Готово», дни (четверть / медиана / три четверти): ${[0.25, 0.5, 0.75].map((p) => Math.round(quantile(gaps, p))).join(' / ')}.`);
  }

  const sample = all.filter(inSample);
  const s = summarize(sample.map((object) => object.hours));
  console.log(`\nВыборка объектов (оболочка в «Готово», часы есть): ${sample.length}. Часы объекта: P20 ${num(s.p20)}, P50 ${num(s.p50)}, P80 ${num(s.p80)}, среднее ${num(s.mean)}.`);
  printClasses('Эталон объекта: класс = тип объекта', sample, ['type']);
  printClasses('Эталон объекта: тип × сложность', sample, ['type', 'complexity']);
  printClasses('Эталон объекта: тип × новый или переработка', sample, ['type', 'novelty']);
  printClasses('Эталон объекта: тип × число стадий (итоговое)', sample, ['type', 'stages']);

  const logHours = new Map(sample.map((object) => [object.id, Math.log(object.hours)]));
  const residual = typeResiduals(sample);
  console.log(`\nЧто несёт разброс часов объекта. Тип объекта объясняет ${pct(varianceShare(sample, (o) => logHours.get(o.id), (o) => o.type).share)}. После вычета медианы типа:`);
  printTable(['группировка', 'доля', 'групп', 'объектов'], [
    ['сложность', (o) => o.complexity], ['вид объекта (метки)', (o) => o.kind], ['новый или переработка', (o) => o.novelty],
    ['метки проекта', (o) => o.project], ['тема', (o) => o.lane], ['серия (первое слово названия)', (o) => o.series],
    ['число стадий (итоговое)', (o) => o.stages], ['главный исполнитель', (o) => o.performer], ['квартал начала', (o) => quarter(o.start)],
  ].map(([name, groupOf]) => {
    const result = varianceShare(sample, (o) => residual.get(o.id), groupOf);
    return [name, pct(result.share), result.groups, result.cards];
  }));

  console.log('\nДоли стадий в часах объекта (объекты выборки, где время записано хотя бы на две стадии).');
  const shares = stageShares(sample);
  const check = shareCheck(sample);
  printTable(
    ['стадия', 'объектов', 'доля: четверть', 'медиана', 'три четверти', 'промах, раз: доля × часы всего объекта', 'отношение × часы остального объекта', 'просто медиана стадии'],
    [...shares.entries()].filter(([type, rows]) => rows.length >= MIN_CLASS && WORK_TYPES.includes(type)).sort((a, b) => b[1].length - a[1].length).map(([type, rows]) => {
      const c = check.get(type);
      return [type, rows.length, ...[0.25, 0.5, 0.75].map((p) => pct(quantile(rows.map((row) => row.share), p))),
        c ? num(c.miss, 2) : '—', c ? num(c.byRest, 2) : '—', c ? num(c.byMedian, 2) : '—'];
    }),
  );
  console.log('  Все три прогноза — «без одной» и на одних и тех же объектах. В часах всего объекта сидит сама стадия, поэтому честнее средний столбец.');

  const match = (field) => {
    const pairs = sample.flatMap((object) => object.members.filter((stage) => stage.hours > 0).map((stage) => [stage[field], object[field]]));
    return `${pairs.filter(([a, b]) => a === b).length} из ${pairs.length}`;
  };
  console.log(`\nПризнаки стадии и её оболочки совпадают: сложность — ${match('complexity')}, вид объекта — ${match('kind')}, новый или переработка — ${match('novelty')}.`);

  // Стадия как намёк на размер остального объекта. Прогноз остального — «часы стадии × обычное
  // отношение остального к этой стадии у других объектов»; рядом — прогноз просто медианой остального.
  console.log('\nСтадия как намёк на размер остального объекта:');
  const typical = (errors) => num(Math.exp(quantile(errors, 0.5)), 2);
  for (const type of ['ref/blockout', 'lod00']) {
    const pairs = sample.map((object) => {
      const own = object.members.filter((stage) => stage.type === type && stage.hours > 0);
      const rest = object.members.filter((stage) => stage.type !== type && stage.hours > 0);
      const ownHours = total(own.map((stage) => stage.hours));
      if (!own.length || object.hours - ownHours <= 0) return null;
      const before = rest.length > 0 && Math.max(...own.map((stage) => stage.end)) <= Math.min(...rest.map((stage) => stage.start));
      return { own: ownHours, rest: object.hours - ownHours, before };
    }).filter(Boolean);
    if (pairs.length < 2 * MIN_CLASS) continue;
    const others = (index) => pairs.filter((_, other) => other !== index);
    const byStage = pairs.map((pair, index) => Math.abs(Math.log(pair.rest / (pair.own * quantile(others(index).map((o) => o.rest / o.own), 0.5)))));
    const byMedian = pairs.map((pair, index) => Math.abs(Math.log(pair.rest / quantile(others(index).map((o) => o.rest), 0.5))));
    console.log(`  ${type}: объектов ${pairs.length}; корреляция рангов часов стадии и остального ${num(spearman(pairs.map((p) => p.own), pairs.map((p) => p.rest)), 2)}; ` +
      `промах прогноза остального: по часам стадии в ${typical(byStage)} раза, просто медианой в ${typical(byMedian)} раза; ` +
      `стадия закончена до начала остальных у ${pairs.filter((p) => p.before).length} объектов.`);
  }
}

// ---------- Макроуровень: суммы по пакетам объектов ----------

function macro({ dump }) {
  const sample = buildObjects(dump.items).filter(inSample);
  const hours = sample.map((object) => object.hours);
  const s = summarize(hours);
  console.log(`Объектов в выборке: ${sample.length}. Среднее ${num(s.mean)} ч, медиана ${num(s.p50)} ч: сумма медиан ниже суммы факта в ${num(s.mean / s.p50, 2)} раза.`);

  const list = [
    { name: 'все объекты', levels: [[]] },
    { name: BASE, levels: [['type'], []] },
    { name: 'тип + сложность', levels: [['type', 'complexity'], ['type'], []] },
    { name: 'тип + вид объекта', levels: [['type', 'kind'], ['type'], []] },
    { name: 'тип + новый или переработка', levels: [['type', 'novelty'], ['type'], []] },
    { name: 'тип + тема', levels: [['type', 'lane'], ['type'], []] },
    { name: 'тип + число вариантов в названии', levels: [['type', 'variants'], ['type'], []] },
    { name: 'ЗАРАНЕЕ НЕИЗВЕСТНО: тип + число стадий', levels: [['type', 'stages'], ['type'], []] },
  ];
  const rolling = backtest(sample, list, { minHistory: 20 });
  const loo = leaveOneOut(sample, list);
  console.log(`\nЭталон одного объекта: проверка по времени (объектов ${rolling.length}) и «без одной» (${loo.length}).`);
  printTable(['класс объекта', 'факт ≤ P50', 'факт ≤ P80', 'в ±30% от P50', 'промах, раз: по времени', 'без одной', 'свой класс: по времени', 'к базе по времени', 'интервал по месяцам'], list.map((model) => {
    const a = score(rolling, model.name);
    const c = model.name === BASE ? null : compare(rolling, model.name, BASE, { groupOf: byMonth });
    return [model.name, pct(a.below50), pct(a.below80), pct(a.within30), num(a.missFactor, 2), num(score(loo, model.name).missFactor, 2),
      pct(rolling.filter((row) => row.predictions[model.name].level === 0).length / rolling.length),
      c ? signed(c.diff) : '—', c ? `${Math.round(c.low * 100)}…${Math.round(c.high * 100)}%` : '—'];
  }));

  console.log('\nСлучайные пакеты объектов: прогноз суммы по средним типа объекта. Оптимистичная граница: объекты пакета не связаны между собой.');
  printTable(['объектов в пакете', 'промах суммы, раз', 'в ±30%', 'факт к прогнозу: 10-й процентиль', '90-й'], [5, 10, 20, 40].filter((size) => size + MIN_CLASS <= sample.length).map((size) => {
    const r = randomPackages(sample, { size });
    return [size, num(r.miss, 2), pct(r.within30), num(r.low, 2), num(r.high, 2)];
  }));

  console.log('\nНастоящие пакеты: сумма факта к прогнозу по средним типа объекта.');
  const kinds = [
    ['Квартал начала работы, от 5 объектов', (object) => quarter(object.start)],
    ['Тема, от 5 объектов', (object) => object.lane],
  ];
  for (const [title, groupOf] of kinds) {
    for (const honest of [false, true]) {
      const g = groupSums(sample, groupOf, { honest });
      console.log(`  ${title}; прогноз ${honest ? 'только по объектам, законченным до начала пакета' : 'по всем остальным объектам'}: пакетов ${g.packages}, промах суммы ${num(g.miss, 2)} раза, в ±30% — ${pct(g.within30)}.`);
      console.log(`    факт к прогнозу по пакетам в порядке начала: ${g.rows.map((row) => `${num(row.ratio, 2)} (${row.size})`).join(', ')}`);
    }
  }

  console.log('\nЯкоря: первые законченные объекты темы предсказывают сумму объектов той же темы, начатых позже.');
  for (const first of [3, 5]) {
    const a = anchors(sample, (object) => object.lane, { first });
    console.log(`  Первые ${first}: тем ${a.groups}, объектов в прогнозе ${a.objects}. Промах суммы: по якорям в ${num(a.byAnchors, 2)} раза (худший случай ${num(a.worstByAnchors, 1)}), по общей истории на тот же момент в ${num(a.byHistory, 2)} раза (худший ${num(a.worstByHistory, 1)}).`);
  }
}

// ---------- Микроуровень: ритм работы над карточкой ----------

function micro({ dump }) {
  const sample = dump.items.filter(inSample);
  if (!dump.timeLogs) {
    console.log('Записей времени в выгрузке нет.');
    return;
  }
  const minutes = dump.timeLogs.map((log) => log.time_spent);
  console.log(`Одна запись времени, минут (четверть / медиана / три четверти): ${[0.25, 0.5, 0.75].map((p) => Math.round(quantile(minutes, p))).join(' / ')}.`);
  const types = [...new Set(sample.map((item) => item.type))].map((type) => sample.filter((item) => item.type === type)).filter((rows) => rows.length >= MIN_CLASS).sort((a, b) => b.length - a.length);
  const q = (values, p, digits = 0) => num(quantile(values, p), digits);
  console.log('\nКарточка выборки по типам. Дни с записями — в какие дни по карточке писали время; календарные дни — от первой записи до последней.');
  printTable(['тип', 'карточек', 'дней с записями: P50', 'P80', 'календарных дней: P50', 'P80', 'часов в день с записями: P50', 'прошли ревью', 'часов до первого ревью: P50', 'P80', 'после ревью: доля часов'], [sample, ...types].map((rows, index) => {
    const reviewed = rows.filter((item) => item.afterReviewShare !== null);
    const before = reviewed.map((item) => item.hours * (1 - item.afterReviewShare));
    return [
      index === 0 ? 'все типы' : rows[0].type, rows.length,
      q(rows.map((item) => item.activeDays), 0.5), q(rows.map((item) => item.activeDays), 0.8),
      q(rows.map((item) => (item.end - item.start) / DAY + 1), 0.5), q(rows.map((item) => (item.end - item.start) / DAY + 1), 0.8),
      q(rows.map((item) => item.hours / item.activeDays), 0.5, 1),
      reviewed.length,
      reviewed.length >= MIN_CLASS ? q(before, 0.5, 1) : '—', reviewed.length >= MIN_CLASS ? q(before, 0.8, 1) : '—',
      reviewed.length >= MIN_CLASS ? pct(total(reviewed.map((item) => item.afterReviewShare * item.hours)) / total(reviewed.map((item) => item.hours))) : '—',
    ];
  }));
  const spans = sample.filter((item) => item.activeDays > 0);
  console.log(`\nПлотность работы: дни с записями занимают ${pct(quantile(spans.map((item) => item.activeDays / ((item.end - item.start) / DAY + 1)), 0.5))} календарного срока карточки (медиана).`);
  const single = sample.filter((item) => item.activeDays === 1).length;
  console.log(`Карточек, сделанных за один день с записями: ${single} из ${sample.length}.`);
}

// ---------- Матрёшка: доска → тема → объект → стадия ----------

// Номер темы — «доска.тема» по порядку в выгрузке. Тот же номер стоит в локальном файле places.json,
// где рядом записано название: по нему Founder узнаёт тему.
function laneNumbers(dump) {
  const numbers = new Map();
  dump.boards.forEach((board, index) => (board.lanes || []).forEach((lane, laneIndex) => numbers.set(lane.id, `${index + 1}.${laneIndex + 1}`)));
  return numbers;
}

// Промах внутри своей группы: только строки, где прогноз взят из подробного класса, а не из отката.
function ownRows(rows, name) {
  return rows.filter((row) => row.predictions[name].level === 0);
}

function missOf(rows, name) {
  if (rows.length < MIN_CLASS) return { n: rows.length, miss: '—', within: '—', double: '—' };
  const ratio = (row) => Math.max(row.actual / row.predictions[name].p50, row.predictions[name].p50 / row.actual);
  return {
    n: rows.length,
    miss: num(score(rows, name).missFactor, 2),
    within: pct(rows.filter((row) => ratio(row) <= 1.5).length / rows.length),
    double: pct(rows.filter((row) => ratio(row) <= 2).length / rows.length),
  };
}

function themes({ dump }) {
  const numbers = laneNumbers(dump);
  const sample = dump.items.filter(inSample);
  const objects = buildObjects(dump.items).filter(inSample);
  const itemById = new Map(sample.map((item) => [item.id, item]));
  const objectById = new Map(objects.map((object) => [object.id, object]));
  const boardNumber = new Map(dump.boards.map((board, index) => [board.id, index + 1]));

  // Доска: тема внутри одной доски против темы по всем доскам.
  const stageModels = [
    { name: 'стадия', levels: [['type'], []] },
    { name: 'стадия + тема', levels: [['type', 'lane'], ['type'], []] },
  ];
  const stageLoo = leaveOneOut(dump.items, stageModels);
  const stageTime = backtest(dump.items, stageModels);
  console.log('Доски. Промах стадии, раз: «без одной» и по времени; в скобках — сколько карточек попало в свой класс.');
  const boardRows = (rows, board) => rows.filter((row) => board === null || itemById.get(row.id).board === board);
  printTable(['где', 'стадий', 'тем', 'стадия: без одной', 'стадия + тема: без одной', 'стадия: по времени', 'стадия + тема: по времени'], [null, ...new Set(sample.map((item) => item.board))].map((board) => {
    const cards = sample.filter((item) => board === null || item.board === board);
    const cell = (rows, name) => {
      const own = ownRows(boardRows(rows, board), name);
      return `${missOf(own, name).miss} (${own.length})`;
    };
    return [board === null ? 'все доски' : `доска ${boardNumber.get(board)}`, cards.length, new Set(cards.map((item) => item.lane)).size,
      cell(stageLoo, 'стадия'), cell(stageLoo, 'стадия + тема'), cell(stageTime, 'стадия'), cell(stageTime, 'стадия + тема')];
  }));

  // Темы: объём, период, состав, разброс, перелом.
  const objectModel = [{ name: 'тема', levels: [['lane'], []] }];
  const objectLoo = leaveOneOut(objects, objectModel);
  const objectTime = backtest(objects, objectModel, { minHistory: MIN_CLASS });
  const lanes = [...new Set(sample.map((item) => item.lane))].sort((a, b) => String(numbers.get(a)).localeCompare(String(numbers.get(b)), 'en', { numeric: true }));
  const monthsBetween = (from, to) => Math.max(1, Math.round((to - from) / (30.4 * DAY)));

  console.log('\nТемы: объём и состав. Номер темы — «доска.тема»; названия — в локальном файле places.json.');
  printTable(['тема', 'стадий', 'объектов', 'начало', 'конец', 'месяцев', 'наборов меток вида', 'переработка', 'исполнителей', 'стадии у объектов (доля объектов со стадией)'], lanes.map((lane) => {
    const cards = sample.filter((item) => item.lane === lane);
    const own = objects.filter((object) => object.lane === lane);
    const starts = cards.map((item) => item.start);
    const ends = cards.map((item) => item.end);
    const composition = new Map();
    for (const object of own) for (const type of new Set(object.members.filter((stage) => stage.hours > 0).map((stage) => stage.type))) composition.set(type, (composition.get(type) || 0) + 1);
    return [
      numbers.get(lane), cards.length, own.length, month(Math.min(...starts)), month(Math.max(...ends)), monthsBetween(Math.min(...starts), Math.max(...ends)),
      own.length ? new Set(own.map((object) => object.kind)).size : '—',
      own.length ? pct(own.filter((object) => object.novelty === 'переработка').length / own.length) : '—',
      new Set(cards.map((item) => item.performer)).size,
      own.length ? [...composition.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([type, n]) => `${type} ${pct(n / own.length)}`).join(', ') || 'без стадий' : '—',
    ];
  }));

  console.log('\nТемы: часы объекта и годится ли тема как эталон сама для себя.');
  printTable(
    ['тема', 'объектов', 'часы объекта: четверть', 'медиана', 'три четверти', 'промах без одного, раз', 'в полтора раза', 'в два раза', 'по времени: объектов', 'промах, раз', 'медиана поздней половины к ранней'],
    lanes.map((lane) => {
      const own = objects.filter((object) => object.lane === lane).sort((a, b) => a.start - b.start);
      if (own.length < MIN_CLASS) return [numbers.get(lane), own.length, '—', '—', '—', '—', '—', '—', '—', '—', '—'];
      const hours = own.map((object) => object.hours);
      const loo = missOf(ownRows(objectLoo, 'тема').filter((row) => objectById.get(row.id).lane === lane), 'тема');
      const time = missOf(ownRows(objectTime, 'тема').filter((row) => objectById.get(row.id).lane === lane), 'тема');
      const middle = Math.floor(own.length / 2);
      const drift = own.length >= 2 * MIN_CLASS ? num(quantile(own.slice(middle).map((o) => o.hours), 0.5) / quantile(own.slice(0, middle).map((o) => o.hours), 0.5), 2) : '—';
      return [numbers.get(lane), own.length, num(quantile(hours, 0.25)), num(quantile(hours, 0.5)), num(quantile(hours, 0.75)), loo.miss, loo.within, loo.double, time.n, time.miss, drift];
    }),
  );

  console.log('\nТемы: стадия внутри темы («стадия + тема», только карточки, попавшие в свой класс).');
  printTable(['тема', 'стадий', 'без одной: карточек', 'промах, раз', 'в полтора раза', 'в два раза', 'по времени: карточек', 'промах, раз'], lanes.map((lane) => {
    const pick = (rows) => ownRows(rows, 'стадия + тема').filter((row) => itemById.get(row.id).lane === lane);
    const loo = missOf(pick(stageLoo), 'стадия + тема');
    const time = missOf(pick(stageTime), 'стадия + тема');
    return [numbers.get(lane), sample.filter((item) => item.lane === lane).length, loo.n, loo.miss, loo.within, loo.double, time.n, time.miss];
  }));

  // Названия: число вариантов через косую черту.
  console.log('\nНазвания объектов: число вариантов через косую черту.');
  printTable(['вариантов', 'объектов', 'часы объекта: медиана', 'P80'], ['1', '2', '3 и больше'].map((value) => {
    const own = objects.filter((object) => object.variants === value);
    return [value, own.length, own.length >= MIN_CLASS ? num(quantile(own.map((o) => o.hours), 0.5)) : '—', own.length >= MIN_CLASS ? num(quantile(own.map((o) => o.hours), 0.8)) : '—'];
  }));
  const residual = typeResiduals(objects);
  console.log(`  Доля разброса часов объекта, которую объясняет число вариантов: ${pct(varianceShare(objects, (o) => residual.get(o.id), (o) => o.variants).share)}.`);
  const cardById = new Map(dump.cards.map((card) => [card.id, card]));
  const shells = buildObjects(dump.items);
  console.log(`  Оболочек с «_» в названии: ${shells.filter((object) => String(cardById.get(object.id).title || '').includes('_')).length} из ${shells.length}; с косой чертой: ${shells.filter((object) => String(cardById.get(object.id).title || '').includes('/')).length}.`);
}

// ---------- Группы «тема × набор меток вида»: снизу вверх ----------

function groups({ dump }) {
  const numbers = laneNumbers(dump);
  const objects = buildObjects(dump.items).filter(inSample);
  const label = (object) => `${object.kind ?? 'без метки вида'}${object.novelty === 'переработка' ? ' + refactoring' : ''}`;
  const byGroup = new Map();
  for (const object of objects) {
    const key = `${numbers.get(object.lane)} | ${label(object)}`;
    if (!byGroup.has(key)) byGroup.set(key, []);
    byGroup.get(key).push(object);
  }
  const solid = [...byGroup.entries()].filter(([, members]) => members.length >= MIN_CLASS).sort((a, b) => b[1].length - a[1].length);
  console.log(`Объектов в выборке: ${objects.length}. Групп «тема × набор меток вида»: ${byGroup.size}; от ${MIN_CLASS} объектов: ${solid.length}, в них объектов ${total(solid.map(([, m]) => m.length))}.`);

  const looMiss = (values) => {
    if (values.length < MIN_CLASS) return '—';
    const errors = values.map((value, index) => Math.abs(Math.log(value / quantile(values.filter((_, other) => other !== index), 0.5))));
    return num(Math.exp(quantile(errors, 0.5)), 2);
  };
  const stageHours = (object, type) => total(object.members.filter((stage) => stage.type === type && stage.hours > 0).map((stage) => stage.hours));

  console.log('\nГруппы: объект целиком. Промахи — «без одного» внутри группы.');
  printTable(
    ['тема | метки', 'объектов', 'месяцев', 'исполнителей', 'часы объекта: четверть', 'медиана', 'три четверти', 'промах объекта, раз', 'сборка из стадий: объектов', 'напрямую, раз', 'сборкой, раз'],
    solid.map(([key, members]) => {
      const hours = members.map((object) => object.hours);
      const b = bottomUp(members);
      const span = Math.max(1, Math.round((Math.max(...members.map((o) => o.end)) - Math.min(...members.map((o) => o.start))) / (30.4 * DAY)));
      return [key, members.length, span, new Set(members.flatMap((o) => [o, ...o.members].filter((m) => m.hours > 0).map((m) => m.performer))).size,
        num(quantile(hours, 0.25)), num(quantile(hours, 0.5)), num(quantile(hours, 0.75)), looMiss(hours), b.n, num(b.direct, 2), num(b.assembled, 2)];
    }),
  );

  console.log('\nГруппы: стадии. В ячейке — доля объектов со стадией; медиана часов; медианная доля в часах объекта; промах «без одного», раз.');
  const stageTypes = ['ref/blockout', 'lod00', 'set dressing', 'lods/cls', 'misc', 'Destr'];
  printTable(['тема | метки', ...stageTypes], solid.map(([key, members]) => [key, ...stageTypes.map((type) => {
    const withStage = members.filter((object) => stageHours(object, type) > 0);
    if (!withStage.length) return 'нет';
    const values = withStage.map((object) => stageHours(object, type));
    if (withStage.length < MIN_CLASS) return `${pct(withStage.length / members.length)}; мало`;
    return `${pct(withStage.length / members.length)}; ${num(quantile(values, 0.5))} ч; ${pct(quantile(withStage.map((object) => stageHours(object, type) / object.hours), 0.5))}; ×${looMiss(values)}`;
  })]));

  console.log('\nПеретекает ли время между lod00 и set dressing: корреляция рангов их часов внутри группы и промах их суммы.');
  for (const [key, members] of solid) {
    const both = members.filter((object) => stageHours(object, 'lod00') > 0 && stageHours(object, 'set dressing') > 0);
    if (both.length < 2 * MIN_CLASS) continue;
    const a = both.map((object) => stageHours(object, 'lod00'));
    const b = both.map((object) => stageHours(object, 'set dressing'));
    console.log(`  ${key}: объектов ${both.length}; корреляция ${num(spearman(a, b), 2)}; промах lod00 ×${looMiss(a)}, set dressing ×${looMiss(b)}, их суммы ×${looMiss(a.map((value, index) => value + b[index]))}.`);
  }

  // Одни ли и те же люди работали в группах.
  const people = solid.map(([key, members]) => [key, new Set(members.flatMap((o) => [o, ...o.members].filter((m) => m.hours > 0).map((m) => m.performer)))]);
  console.log('\nОбщие исполнители у трёх самых больших групп (в скобках — исполнителей в группе):');
  const top = Math.min(people.length, 3);
  for (let i = 0; i < top; i += 1) {
    for (let j = i + 1; j < top; j += 1) {
      const shared = [...people[i][1]].filter((person) => people[j][1].has(person)).length;
      console.log(`  ${people[i][0]} (${people[i][1].size}) и ${people[j][0]} (${people[j][1].size}): общих ${shared}`);
    }
  }

  // Переносится ли эталон группы на другую тему: один набор меток в разных темах.
  const byLabel = new Map();
  for (const [key, members] of solid) {
    const name = key.split(' | ')[1];
    if (!byLabel.has(name)) byLabel.set(name, []);
    byLabel.get(name).push([key, members]);
  }
  console.log('\nОдин и тот же набор меток в разных темах (группы от 5 объектов):');
  const repeated = [...byLabel.entries()].filter(([, list]) => list.length >= 2);
  if (!repeated.length) console.log('  таких наборов нет: перенос эталона с темы на тему на этой истории проверить нечем.');
  for (const [name, list] of repeated) {
    console.log(`  ${name}: ${list.map(([key, members]) => `тема ${key.split(' | ')[0]} — ${members.length} объектов, медиана ${num(quantile(members.map((o) => o.hours), 0.5))} ч`).join('; ')}`);
  }
}

// ---------- Форма записей времени ----------

const ABSENCE_TYPE = /отпуск|отгул|больнич|day[ -]?off|sick|vacation/i;

// Всё, что нужно и для печати сводных чисел, и для локальной страницы с графиками.
function forensicsData(dump) {
  const itemById = new Map(dump.items.map((item) => [item.id, item]));
  const kindOf = (log) => {
    const type = itemById.get(log.card_id)?.type ?? '';
    if (WORK_TYPES.includes(type)) return 'производство';
    return ABSENCE_TYPE.test(type) ? 'отсутствие' : 'внутреннее';
  };
  const logs = dump.timeLogs.filter((log) => log.time_spent > 0);
  const work = logs.filter((log) => kindOf(log) !== 'отсутствие');
  const production = work.filter((log) => kindOf(log) === 'производство');
  const days = personDays(work, { kindOf });
  const day = daySummary(days);
  const sessions = entrySessions(work);
  const months = personMonths(days, sessions, { norm: day.norm });
  const sample = dump.items.filter(inSample);
  const objects = buildObjects(dump.items).filter(inSample);
  const estimated = dump.items.filter((item) => WORK_TYPES.includes(item.type) && item.leaf && item.state === 3 && item.hours > 0 && item.estimate);
  return {
    kindOf, logs, work, production, days, day, sessions, months, sample, objects, estimated,
    sizes: entrySizes(work),
    delays: entryDelays(work),
    session: sessionSummary(sessions),
    weekdays: creationWeekdays(work),
    runs: runSummary(repeatRuns(production)),
    longRuns: repeatRuns(production).filter((run) => run.length >= 5),
  };
}

function forensics({ dump }) {
  if (!dump.timeLogs) {
    console.log('Записей времени в выгрузке нет.');
    return;
  }
  const f = forensicsData(dump);
  const share = (list, test) => pct(list.filter(test).length / list.length);
  const minutes = (list) => total(list.map((log) => log.time_spent));

  console.log(`Записей времени: ${f.logs.length}; без отсутствий: ${f.work.length}, из них на производственных карточках ${f.production.length}. Людей: ${new Set(f.work.map((log) => log.user_id)).size}.`);

  console.log(`\n1. Размер одной записи (${f.sizes.n} записей). Кратны пяти минутам ${pct(f.sizes.five)}, четверти часа ${pct(f.sizes.quarter)}, получасу ${pct(f.sizes.half)}, часу ${pct(f.sizes.hour)}.`);
  console.log(`  Самые частые: ${f.sizes.top.map((entry) => `${entry.minutes} мин — ${pct(entry.share)}`).join('; ')}.`);
  console.log(`  Записей длиннее 10 часов: ${f.sizes.overDay} (${pct(f.sizes.overDayShare)} часов): в дни человека они не идут.`);
  const half = f.work.filter((log) => log.time_spent === 30);
  console.log(`  Записи по 30 минут: на внутренних карточках ${share(half, (log) => f.kindOf(log) === 'внутреннее')}, на производственных ${share(half, (log) => f.kindOf(log) === 'производство')}.`);

  const d = f.day;
  console.log(`\n2. День человека (${d.n} дней, отсутствия не считаются). Самая частая сумма — ${num(d.norm / 60)} ч: ровно столько в ${pct(d.exact)} дней; в пределах получаса от неё ${pct(d.near)}; больше ${pct(d.over)}; меньше ${pct(d.under)}.`);
  console.log(`  Записей в день (медиана): ${d.entries}; карточек в день: ${d.cards}; дней из одной записи: ${pct(d.oneEntry)}; дней в выходные: ${pct(d.weekend)}.`);
  const exactDays = f.days.filter((entry) => entry.minutes === d.norm);
  const other = f.days.filter((entry) => entry.minutes !== d.norm);
  const productionShare = (list) => pct(total(list.map((entry) => entry.kinds.get('производство') || 0)) / total(list.map((entry) => entry.minutes)));
  console.log(`  Доля производственных часов: в днях ровно в норму ${productionShare(exactDays)}, в остальных ${productionShare(other)}.`);
  const withHalf = exactDays.filter((entry) => entry.entries >= 2 && (entry.kinds.get('внутреннее') || 0) > 0);
  console.log(`  Дней ровно в норму, где часть времени ушла на внутреннюю карточку: ${pct(withHalf.length / exactDays.length)}; самая крупная запись такого дня (медиана): ${num(quantile(withHalf.map((entry) => entry.largest), 0.5) / 60)} ч.`);
  console.log(`  По полугодиям, доля дней ровно в норму: ${[...new Set(f.days.map((entry) => half6(entry.day)))].sort().map((period) => `${period} — ${share(f.days.filter((entry) => half6(entry.day) === period), (entry) => entry.minutes === d.norm)}`).join(', ')}.`);

  const exactShares = f.months.map((month) => month.exactShare);
  console.log(`\n3. Человеко-месяцы (${f.months.length}, от 10 дней с записями). Доля дней ровно в норму: 10-й процентиль ${pct(quantile(exactShares, 0.1))}, четверть ${pct(quantile(exactShares, 0.25))}, медиана ${pct(quantile(exactShares, 0.5))}, три четверти ${pct(quantile(exactShares, 0.75))}.`);
  console.log(`  Месяцев, где в норму закрыто 80% дней и больше: ${share(f.months, (month) => month.exactShare >= 0.8)}; 20% и меньше: ${share(f.months, (month) => month.exactShare <= 0.2)}; между ними: ${share(f.months, (month) => month.exactShare > 0.2 && month.exactShare < 0.8)}.`);
  // Сколько людей стоит за каждым краем, здесь не печатается: при полутора десятках человек
  // «у двоих» узнаётся. Это есть только в локальной странице.
  console.log(`  Доля часов, внесённых сеансами на три дня и больше, по месяцам: четверть ${pct(quantile(f.months.map((m) => m.batchShare), 0.25))}, медиана ${pct(quantile(f.months.map((m) => m.batchShare), 0.5))}, три четверти ${pct(quantile(f.months.map((m) => m.batchShare), 0.75))}.`);

  const dl = f.delays;
  console.log(`\n4. Когда запись внесена (${dl.n} записей). В день работы ${pct(dl.sameDay)}, на следующий ${pct(dl.nextDay)}, через 2–7 дней ${pct(dl.week)}, через 8–30 ${pct(dl.month)}, позже ${pct(dl.later)}, раньше дня работы ${pct(dl.before)}. Медиана ${num(dl.median, 0)} дн., 90-й процентиль ${num(dl.p90, 0)} дн.`);
  const s = f.session;
  console.log(`  Сеансов записи: ${s.sessions}. Доля часов по тому, сколько дней работы покрывает сеанс: один день ${pct(s.oneDay)}, два ${pct(s.twoDays)}, три–пять ${pct(s.fewDays)}, шесть и больше ${pct(s.manyDays)}; самый длинный сеанс покрыл ${s.longest} дней.`);
  console.log(`  По дню недели внесения (пн…вс): ${[1, 2, 3, 4, 5, 6, 0].map((weekday) => pct(f.weekdays[weekday])).join(', ')}.`);
  console.log(`  Записей, исправленных позже чем через пять минут после создания: ${share(f.work, (log) => Date.parse(log.updated) - Date.parse(log.created) > 300000)}.`);
  const lastDays = (log) => {
    const date = new Date(log.created);
    return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate() - date.getUTCDate();
  };
  console.log(`  Внесено в последние три дня месяца: ${share(f.work, (log) => lastDays(log) < 3)} (при равномерном внесении было бы около 10%).`);

  console.log(`\n5. Повторы на производственных карточках: один человек пишет на одну карточку одну и ту же сумму дни подряд. Доля часов в сериях от трёх дней ${pct(f.runs.from3)}, от пяти ${pct(f.runs.from5)}, от десяти ${pct(f.runs.from10)}; самая длинная серия — ${f.runs.longest} дней.`);
  console.log(`  Серий от пяти дней: ${f.longRuns.length}; сумма дня в них (медиана): ${num(quantile(f.longRuns.map((run) => run.minutes), 0.5) / 60)} ч; серий с днём от 6 часов: ${f.longRuns.filter((run) => run.minutes >= 360).length}.`);
  console.log(`  Доля производственных часов, записанных записями от 6 часов: ${pct(minutes(f.production.filter((log) => log.time_spent >= 360)) / minutes(f.production))}.`);

  const cardHours = f.sample.map((item) => item.hours);
  const objectHours = f.objects.map((object) => object.hours);
  console.log(`\n6. Итоги. Карточек выборки ${cardHours.length}: целое число часов ${pct(multiplesShare(cardHours, 1))}, кратно 7,5 ч ${pct(multiplesShare(cardHours, 7.5))}, кратно 8 ч ${pct(multiplesShare(cardHours, 8))}, кратно 10 ч ${pct(multiplesShare(cardHours, 10))}.`);
  const where = (result) => `${result.count} (около ${result.peaks.map((hours) => Math.round(hours)).join(' и ')} ч)`;
  console.log(`  Горбов в распределении часов (логарифмическая шкала): у карточек ${where(humps(cardHours))}, у объектов ${where(humps(objectHours))} (объектов ${objectHours.length}).`);
  for (const type of ['lod00', 'misc', 'set dressing', 'lods/cls', 'ref/blockout']) {
    const values = f.sample.filter((item) => item.type === type).map((item) => item.hours);
    console.log(`    ${type}: карточек ${values.length}, горбов ${where(humps(values))}`);
  }
  // Объясняются ли горбы тем, что в Kaiten уже записано: «новый или переработка» и сложность.
  console.log('  Горбы внутри уже записанных признаков (группа меньше 15 работ не считается):');
  const within = (list, valueOf) => [...new Set(list.map(valueOf))].filter((value) => value !== null).sort().map((value) => {
    const values = list.filter((entry) => valueOf(entry) === value).map((entry) => entry.hours);
    return `${value} (${values.length}): ${values.length >= 15 ? where(humps(values)) : 'мало'}`;
  }).join('; ');
  console.log(`    объекты по «новый или переработка» — ${within(f.objects, (object) => object.novelty)}`);
  console.log(`    объекты по сложности — ${within(f.objects, (object) => object.complexity)}`);
  for (const type of ['lod00', 'set dressing', 'misc']) {
    const list = f.sample.filter((item) => item.type === type);
    console.log(`    ${type} по сложности — ${within(list, (item) => item.complexity)}`);
    console.log(`    ${type} по «новый или переработка» — ${within(list, (item) => item.novelty)}`);
  }
  console.log('  Порог, с которого провал между горбами засчитывается, понижен после просмотра картинки: при прежнем (0,15 высоты) у объектов выходил один горб, при нынешнем (0,08) — два.');

  // Перед закрытием карточки: вносили ли время задним числом прямо перед переводом в «Готово».
  const itemById = new Map(dump.items.map((item) => [item.id, item]));
  const closed = f.production.filter((log) => itemById.get(log.card_id)?.done);
  const beforeClose = (log) => (itemById.get(log.card_id).done - Date.parse(log.created)) / DAY;
  const lateEntries = closed.filter((log) => (Date.parse(log.created) - Date.parse(String(log.for_date).slice(0, 10))) / DAY > 7);
  const shareOf = (list, test) => pct(minutes(list.filter(test)) / minutes(list));
  const lastWeek = (log) => beforeClose(log) >= 0 && beforeClose(log) <= 7;
  console.log(`\n6а. Перед закрытием карточки. Записей на производственных карточках, переведённых в «Готово»: ${closed.length}.`);
  console.log(`  В последние семь дней перед переводом в «Готово» внесено ${shareOf(closed, lastWeek)} их часов; после перевода — ${shareOf(closed, (log) => beforeClose(log) < 0)}.`);
  console.log(`  Записей, внесённых позже чем через неделю после дня работы: ${lateEntries.length} (${pct(minutes(lateEntries) / minutes(closed))} часов). Из их часов в последние семь дней перед «Готово» внесено ${shareOf(lateEntries, lastWeek)}, после перевода — ${shareOf(lateEntries, (log) => beforeClose(log) < 0)}.`);
  const perCard = new Map();
  for (const log of closed) {
    const entry = perCard.get(log.card_id) || { all: 0, last: 0 };
    entry.all += log.time_spent;
    if (lastWeek(log)) entry.last += log.time_spent;
    perCard.set(log.card_id, entry);
  }
  const closedCards = [...perCard.values()];
  console.log(`  Карточек, у которых больше половины часов внесено в последнюю неделю перед «Готово»: ${closedCards.filter((entry) => entry.last / entry.all > 0.5).length} из ${closedCards.length}; хоть что-то в эту неделю внесено у ${closedCards.filter((entry) => entry.last > 0).length}.`);
  const gaps = closed.map(beforeClose).filter((value) => value >= 0);
  console.log(`  От внесения записи до перевода карточки в «Готово», дни (четверть / медиана / три четверти): ${[0.25, 0.5, 0.75].map((p) => Math.round(quantile(gaps, p))).join(' / ')}.`);

  const ratios = f.estimated.map((item) => item.hours / item.estimate);
  console.log(`\n7. Факт к оценке: пар ${ratios.length}. Ровно 1,0 — ${ratios.filter((ratio) => Math.abs(ratio - 1) < 1e-9).length}; в пределах ±5% — ${ratios.filter((ratio) => Math.abs(ratio - 1) <= 0.05).length}; факт выше оценки — ${ratios.filter((ratio) => ratio > 1).length}.`);
}

const half6 = (day) => `${day.slice(0, 4)}-${Number(day.slice(5, 7)) <= 6 ? 'H1' : 'H2'}`;

// Локальная страница с графиками. Общая часть — без имён; таблица по людям — в конце, только для Founder.
export function forensicsPage(dump, names, { withPeople = true } = {}) {
  const f = forensicsData(dump);
  const d = f.day;
  const hoursLabel = (value) => `${num(value / 60, value % 60 ? 1 : 0)}`;
  const sizeBins = Array.from({ length: 20 }, (_, i) => (i + 1) * 30);
  const sizeBars = [...sizeBins.map((value) => ({ label: hoursLabel(value), value: f.work.filter((log) => log.time_spent === value).length / f.work.length * 100, mark: value === 30 || value === d.norm - 30 || value === d.norm })),
    { label: '10+', value: f.work.filter((log) => log.time_spent > 600).length / f.work.length * 100 }];
  const dayBins = Array.from({ length: 25 }, (_, i) => i * 30);
  const dayBars = dayBins.map((value) => ({ label: hoursLabel(value), value: f.days.filter((entry) => (value === 720 ? entry.minutes >= 720 : entry.minutes >= value && entry.minutes < value + 30)).length / f.days.length * 100, mark: value === d.norm }));
  const shareBins = Array.from({ length: 10 }, (_, i) => i / 10);
  const monthBars = shareBins.map((low) => ({ label: `${Math.round(low * 100)}–${Math.round(low * 100) + 10}%`, value: f.months.filter((month) => (low === 0.9 ? month.exactShare >= 0.9 : month.exactShare >= low && month.exactShare < low + 0.1)).length }));
  const dl = f.delays;
  const s = f.session;
  const weekNames = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
  const logTicks = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].map((hours) => ({ x: Math.log10(hours), label: `${hours} ч` }));
  const cardHumps = humps(f.sample.map((item) => item.hours));
  const objectHumps = humps(f.objects.map((object) => object.hours));
  const fresh = f.objects.filter((object) => object.novelty === 'новый').map((object) => object.hours);
  const rework = f.objects.filter((object) => object.novelty === 'переработка').map((object) => object.hours);
  const hoursList = (result) => result.peaks.map((hours) => Math.round(hours)).join(' и около ');
  const humpWord = (count) => (count === 1 ? 'один горб' : `горбов ${count}`);
  // Сколько людей стоит за каждым краем: только для локальной страницы.
  const monthsByUser = new Map();
  for (const entry of f.months) {
    if (!monthsByUser.has(entry.user)) monthsByUser.set(entry.user, []);
    monthsByUser.get(entry.user).push(entry.exactShare);
  }
  const typicalShares = [...monthsByUser.values()].filter((list) => list.length >= 3).map((list) => quantile(list, 0.5));
  const ratios = f.estimated.map((item) => item.hours / item.estimate);
  const ratioBins = [0, 0.5, 0.8, 0.95, 1.05, 1.2, 1.5, 2, 3];
  const ratioBars = ratioBins.map((low, index) => {
    const high = ratioBins[index + 1] ?? Infinity;
    return { label: high === Infinity ? `от ${low}` : `${low}–${high}`, value: ratios.filter((ratio) => ratio >= low && ratio < high).length, mark: low === 0.95 };
  });

  const sections = [
    {
      title: '1. Сколько часов человек записал за день',
      lead: `Каждый столбик — доля дней с такой суммой часов, шаг — полчаса. Дней ${d.n}, отпуска и отгулы не считаются.`,
      chart: barChart(dayBars, { unit: '%' }),
      notes: [
        `Ровно ${num(d.norm / 60)} часов записано в ${pct(d.exact)} дней. Если бы время замеряли, получился бы холм вокруг восьми часов, а не игла.`,
        'Что это значит: сумма за день — не замер, а норма. Люди раскладывают восьмичасовой день по карточкам.',
        'Невинное объяснение: в студии принято закрывать день в восемь часов. Тогда это правило, а не обман. Но часы карточки при этом включают всё, что было в рабочем дне: паузы, ожидание, переписку.',
      ],
    },
    {
      title: '2. Какого размера одна запись',
      lead: `Доля записей каждого размера, в часах. Записей ${f.sizes.n}.`,
      chart: barChart(sizeBars, { unit: '%' }),
      notes: [
        `Кратны получасу ${pct(f.sizes.half)} записей, ни одной — не кратной пяти минутам. Время пишут на глаз, округляя до получаса: таймером не пользуются.`,
        `Два пика: 30 минут (${pct(f.sizes.top.find((entry) => entry.minutes === 30)?.share ?? 0)}) и ${num((d.norm - 30) / 60)} часа. Это день «короткая встреча плюс всё остальное на одну карточку».`,
        'Невинное объяснение: так и устроен обычный день. Но мелкие карточки при таком способе получают либо ноль, либо полчаса.',
      ],
    },
    {
      title: '3. Точки: человек за месяц',
      lead: `Каждая точка — один человек за один месяц (точек ${f.months.length}, имён нет). По горизонтали — доля его дней, закрытых ровно в норму. По вертикали — доля его часов, внесённых разом за три дня и больше.`,
      chart: scatterChart(f.months.map((month) => ({ x: month.exactShare, y: month.batchShare, size: 3 + Math.min(4, month.days / 8) })), { xLabel: 'дней ровно в норму', yLabel: 'часов внесено пачкой' }),
      notes: [
        'Это аналог картинки с избирательными участками. Одно плотное облако значило бы, что все заполняют одинаково. Здесь облаков несколько: есть месяцы, где почти каждый день ровно восемь часов, и месяцы, где таких дней почти нет.',
        'Правый верхний угол — день в день восемь часов, внесённые задним числом пачкой: самые «нарисованные» месяцы. Левый нижний — время пишут в тот же день и неровно: самые похожие на замер.',
        'Что это значит: способ заполнения у разных людей и в разные месяцы разный. Часы одного и того же типа работ у них измерены разной линейкой.',
        'Чего это не значит: что правый верхний угол — обман. Это может быть аккуратный человек, который делает одну задачу в день и закрывает табель по пятницам.',
      ],
    },
    {
      title: '4. Сколько человеко-месяцев закрыто в норму',
      lead: 'Та же доля дней ровно в норму, но столбиками: сколько человеко-месяцев попало в каждый десяток процентов.',
      chart: barChart(monthBars),
      notes: [
        'Два края выше середины: распределение двугорбое. Заполняют либо почти всегда в норму, либо почти никогда.',
        ...(withPeople ? [`Из ${typicalShares.length} человек, у которых таких месяцев три и больше, у ${typicalShares.filter((value) => value >= 0.8).length} типичный месяц закрыт в норму на 80% и больше, у ${typicalShares.filter((value) => value <= 0.2).length} — на 20% и меньше. Это число есть только на этой странице: в открытом отчёте его нет.`] : []),
      ],
    },
    {
      title: '5. Через сколько дней после работы внесена запись',
      lead: `Доля записей. Записей ${dl.n}.`,
      chart: barChart([
        { label: 'в тот же день', value: dl.sameDay * 100 }, { label: 'на следующий', value: dl.nextDay * 100 },
        { label: 'через 2–7 дней', value: dl.week * 100, mark: true }, { label: 'через 8–30', value: dl.month * 100, mark: true }, { label: 'позже', value: dl.later * 100, mark: true },
      ], { unit: '%' }),
      notes: [
        `В день работы внесено ${pct(dl.sameDay)} записей. ${pct(dl.week + dl.month + dl.later)} — через два дня и позже.`,
        'Запись через несколько дней — это восстановление по памяти. Общая сумма дня при этом известна (норма), а раскладка по карточкам — приблизительная.',
      ],
    },
    {
      title: '6. За сколько дней сразу вносят время',
      lead: 'Сеанс — записи одного человека, сделанные подряд. Столбик — доля всех часов, внесённых сеансами, которые покрывают столько дней работы.',
      chart: barChart([
        { label: 'один день', value: s.oneDay * 100 }, { label: 'два дня', value: s.twoDays * 100 },
        { label: 'три–пять дней', value: s.fewDays * 100, mark: true }, { label: 'шесть и больше', value: s.manyDays * 100, mark: true },
      ], { unit: '%' }),
      notes: [
        `${pct(s.fewDays + s.manyDays)} часов внесено пачкой за три дня и больше; самый длинный сеанс покрыл ${s.longest} дней.`,
        `Чаще всего табель заполняют в понедельник: ${pct(f.weekdays[1])} записей против ${pct((f.weekdays[2] + f.weekdays[3] + f.weekdays[4] + f.weekdays[5]) / 4)} в среднем в остальные будни.`,
      ],
    },
    {
      title: '7. По каким дням недели вносят записи',
      lead: 'Доля записей по дню недели, когда запись создана.',
      chart: barChart(weekNames.map((label, index) => ({ label, value: f.weekdays[[1, 2, 3, 4, 5, 6, 0][index]] * 100, mark: index === 0 })), { unit: '%' }),
      notes: ['Пик в понедельник — закрытие прошлой недели.'],
    },
    {
      title: '8. Итог по карточке и по объекту',
      lead: `Плотность распределения часов в логарифмической шкале: сначала карточки (${f.sample.length}), ниже объекты (${f.objects.length}).`,
      chart: densityChart(cardHumps.density, logTicks) + densityChart(objectHumps.density, logTicks),
      notes: [
        `У карточек горб один, около ${Math.round(cardHumps.peaks[0])} часов. У объектов их ${objectHumps.count}: около ${hoursList(objectHumps)} часов. Два горба значат, что в одной куче лежат работы двух разных размеров.`,
        `Наполовину это объясняет метка, которая в Kaiten уже есть. Новые объекты (${fresh.length}) дают ${fresh.length >= 15 ? `${humpWord(humps(fresh).count)} — около ${hoursList(humps(fresh))} часов` : 'слишком мало точек'}. Переработка (${rework.length}) сама распадается: ${rework.length >= 15 ? `${humpWord(humps(rework).count)} — около ${hoursList(humps(rework))} часов` : 'слишком мало точек'}. Нижний горб — это мелкая переработка, но переработка бывает и крупной, и метка их не различает.`,
        'Число горбов зависит от того, насколько глубоким должен быть провал между ними. Порог подобран после просмотра картинки: при более строгом у объектов выходил один горб. Верить стоит глазам, а не числу.',
        `Пиков на круглых итогах нет: кратны восьми часам ${pct(multiplesShare(f.sample.map((item) => item.hours), 8))} карточек, десяти — ${pct(multiplesShare(f.sample.map((item) => item.hours), 10))}. Итоги карточек под круглую цифру не подгоняли.`,
      ],
    },
    {
      title: '9. Факт к оценке',
      lead: `Во сколько раз факт отличается от оценки. Пар всего ${ratios.length}: по ним ничего нельзя утверждать.`,
      chart: barChart(ratioBars),
      notes: [
        `Ровно в оценку попало ${ratios.filter((ratio) => Math.abs(ratio - 1) < 1e-9).length} карточек, в пределах ±5% — ${ratios.filter((ratio) => Math.abs(ratio - 1) <= 0.05).length}. Пика на единице, который значил бы «факт подгоняли под оценку», не видно, но и пар слишком мало, чтобы его увидеть.`,
      ],
    },
  ];

  // Таблица по людям: только в локальном файле, по алфавиту, без порядка «от плохого к хорошему».
  const users = [...new Set(f.work.map((log) => log.user_id))];
  const rows = users.map((user) => {
    const logs = f.work.filter((log) => log.user_id === user);
    const days = f.days.filter((entry) => entry.user === user);
    const sessions = f.sessions.filter((session) => session.user === user);
    const minutes = total(sessions.map((session) => session.minutes));
    return [
      names.get(user) || `id ${user}`, logs.length, days.length,
      days.length ? pct(days.filter((entry) => entry.minutes === d.norm).length / days.length) : '—',
      minutes ? pct(total(sessions.filter((session) => session.days.size >= 3).map((session) => session.minutes)) / minutes) : '—',
      pct(logs.filter((log) => Math.floor((Date.parse(log.created) - Date.parse(String(log.for_date).slice(0, 10))) / DAY) === 0).length / logs.length),
      pct(logs.filter((log) => log.time_spent % 60 === 0).length / logs.length),
    ];
  }).sort((a, b) => String(a[0]).localeCompare(String(b[0]), 'ru'));

  return page({
    title: 'Записи времени в Kaiten: что видно по форме',
    intro: [
      `Снято ${new Date().toISOString().slice(0, 10)} по выгрузке Kaiten. Страница лежит только на этом компьютере и в репозиторий не попадает.`,
      'Приём взят у тех, кто по форме распределений ищет вбросы на выборах: замеренные данные ложатся плавно, а заполненные по правилу или задним числом дают иглы и ровные цифры.',
      'Главное: часы в Kaiten — не замер секундомером, а раскладка восьмичасового дня по карточкам, сделанная на глаз и часто задним числом. Игла, пик или облако на картинке — это вопрос, а не обвинение: у каждого есть невинное объяснение, оно написано под графиком.',
    ],
    sections,
    people: !withPeople ? null : {
      title: 'По людям — только для Founder',
      warning: 'Это не оценка людей и не рейтинг: строки стоят по алфавиту. Разные числа значат разную привычку вести табель, а не разную честность. В брифе записано, что показатели процесса по художникам не ранжируются.',
      header: ['человек', 'записей', 'дней', 'дней ровно в норму', 'часов внесено пачкой за 3+ дня', 'записей в день работы', 'записей, кратных часу'],
      rows,
    },
  });
}

// ---------- Нарезка: укладываются ли стадии и объекты в лимиты ----------

// Линейка взята из внешней рекомендации, которую получил Founder: стадия желательно 16–40 часов,
// потолок 60–80; объект целиком 40–120; тяжелее 120–150 — делить. Это мерка, а не вывод.
const STAGE_EDGES = [0, 16, 40, 60, 80];
const OBJECT_EDGES = [0, 40, 120, 150, 300];
const STAGE_LIMIT = 80;
const OBJECT_LIMIT = 150;
const bandLabel = (band) => (band.high === Infinity ? `больше ${band.low}` : band.low === 0 ? `до ${band.high}` : `${band.low}–${band.high}`);

function slicingData(dump) {
  const numbers = laneNumbers(dump);
  // Кто и в какие дни писал время на каждую карточку.
  const byCard = new Map();
  for (const log of dump.timeLogs || []) {
    if (!(log.time_spent > 0)) continue;
    if (!byCard.has(log.card_id)) byCard.set(log.card_id, { users: new Map(), days: new Set() });
    const entry = byCard.get(log.card_id);
    entry.users.set(log.user_id, (entry.users.get(log.user_id) || 0) + log.time_spent);
    entry.days.add(String(log.for_date).slice(0, 10));
  }
  const peopleOf = (ids) => {
    const users = new Map();
    const days = new Set();
    for (const id of ids) {
      const entry = byCard.get(id);
      if (!entry) continue;
      for (const [user, minutes] of entry.users) users.set(user, (users.get(user) || 0) + minutes);
      for (const day of entry.days) days.add(day);
    }
    const all = total([...users.values()]);
    const sorted = [...days].sort();
    return {
      people: users.size,
      mainShare: all ? Math.max(...users.values()) / all : NaN,
      activeDays: days.size,
      span: sorted.length ? (Date.parse(sorted.at(-1)) - Date.parse(sorted[0])) / DAY + 1 : NaN,
    };
  };
  const themeOf = (item) => numbers.get(item.lane) ?? '—';

  // Карточка на доске: лист производственного типа с часами. Стадия — в том числе без оболочки;
  // объект, который вели одной карточкой без стадий, — тоже одна карточка на доске.
  const cards = dump.items.filter((item) => WORK_TYPES.includes(item.type) && item.leaf && item.hours > 0).map((item) => ({
    id: item.id,
    objectId: item.objectId,
    kind: OBJECT_TYPES.includes(item.type) ? 'объект одной карточкой' : 'стадия',
    type: item.type,
    finished: item.state === 3,
    theme: themeOf(item),
    hours: item.hours,
    ...peopleOf([item.id]),
  }));

  // Объект: оболочка верхнего уровня, свои часы плюс часы стадий.
  const objects = buildObjects(dump.items).filter((object) => object.hours > 0).map((object) => {
    const timed = object.members.filter((member) => member.hours > 0);
    const sameType = new Map();
    for (const member of timed) sameType.set(member.type, (sameType.get(member.type) || 0) + 1);
    return {
      id: object.id,
      type: object.type,
      finished: object.state === 3,
      theme: themeOf(object),
      hours: object.hours,
      stages: object.members.length,
      timedStages: timed.length,
      // Признаки контейнера: в одной оболочке несколько вложенных оболочек, несколько стадий одного типа
      // или несколько вариантов в названии.
      nested: object.members.filter((member) => OBJECT_TYPES.includes(member.type)).length,
      repeated: sameType.size ? Math.max(...sameType.values()) : 0,
      variants: object.variants,
      epic: object.epic !== null,
      largestStage: timed.length ? Math.max(...timed.map((member) => member.hours)) : 0,
      ...peopleOf([object.id, ...object.members.map((member) => member.id)]),
    };
  });
  return { cards, objects };
}

function slicing({ dump }) {
  if (!dump.timeLogs) {
    console.log('Записей времени в выгрузке нет.');
    return;
  }
  const { cards, objects } = slicingData(dump);
  const dates = dump.timeLogs.map((log) => String(log.for_date).slice(0, 10)).sort();
  const hoursOf = (list) => total(list.map((entry) => entry.hours));
  console.log(`Записи времени есть с ${dates[0]} по ${dates.at(-1)}. Отсутствия и внутренние карточки не считаются.`);
  console.log(`Карточек на доске с часами: ${cards.length} (${Math.round(hoursOf(cards))} ч): стадий ${cards.filter((card) => card.kind === 'стадия').length}, объектов одной карточкой ${cards.filter((card) => card.kind !== 'стадия').length}. В «Готово» ${cards.filter((card) => card.finished).length}, не в «Готово» ${cards.filter((card) => !card.finished).length}.`);
  console.log(`Объектов с часами (оболочка плюс стадии): ${objects.length} (${Math.round(hoursOf(objects))} ч). Оболочка в «Готово» у ${objects.filter((object) => object.finished).length}, не в «Готово» у ${objects.filter((object) => !object.finished).length}.`);

  const bandTable = (title, list, edges) => {
    console.log(`\n${title}`);
    const groups = [['в «Готово»', list.filter((entry) => entry.finished)], ['не в «Готово» (часы — нижняя граница)', list.filter((entry) => !entry.finished)]];
    printTable(['полоса, ч', ...groups.flatMap(([name]) => [`${name}: работ`, 'доля работ', 'доля часов'])], edges.map((_, index) => {
      const cells = groups.flatMap(([, group]) => {
        const band = hourBands(group.map((entry) => entry.hours), edges)[index];
        return [band.count, pct(band.countShare), pct(band.hoursShare)];
      });
      return [bandLabel(hourBands([], edges)[index]), ...cells];
    }));
    for (const [name, group] of groups) {
      if (group.length) console.log(`  ${name}: работ ${group.length}, часов ${Math.round(hoursOf(group))}, самая большая ${num(Math.max(...group.map((entry) => entry.hours)), 0)} ч.`);
    }
  };
  bandTable('1. Карточки на доске: стадии и объекты одной карточкой вместе', cards, STAGE_EDGES);
  bandTable('1а. Только стадии', cards.filter((card) => card.kind === 'стадия'), STAGE_EDGES);
  bandTable('1б. Только объекты, которые вели одной карточкой', cards.filter((card) => card.kind !== 'стадия'), STAGE_EDGES);
  bandTable('2. Объекты: оболочка плюс стадии', objects, OBJECT_EDGES);

  // Кто и как долго делал работы сверх порога.
  const describe = (title, list) => {
    if (!list.length) {
      console.log(`  ${title}: нет.`);
      return;
    }
    const share = (test) => pct(list.filter(test).length / list.length);
    const q = (valueOf) => [0.25, 0.5, 0.75].map((p) => Math.round(quantile(list.map(valueOf), p))).join(' / ');
    console.log(`  ${title}: работ ${list.length}, из них не в «Готово» ${list.filter((entry) => !entry.finished).length}; часов ${Math.round(hoursOf(list))}.`);
    console.log(`    Время писали: один человек — ${share((entry) => entry.people === 1)}, двое — ${share((entry) => entry.people === 2)}, трое и больше — ${share((entry) => entry.people >= 3)}. Доля часов главного исполнителя (медиана): ${pct(quantile(list.map((entry) => entry.mainShare), 0.5))}.`);
    console.log(`    Календарных дней от первой записи до последней (четверть / медиана / три четверти): ${q((entry) => entry.span)}; дней с записями: ${q((entry) => entry.activeDays)}.`);
    console.log(`    Один человек и не дольше трёх недель (21 день): ${share((entry) => entry.people === 1 && entry.span <= 21)}; не дольше трёх недель при любом числе людей: ${share((entry) => entry.span <= 21)}.`);
  };
  console.log('\n3. Работы сверх порога: сколько людей и как долго.');
  describe(`Карточки больше ${STAGE_LIMIT} ч`, cards.filter((card) => card.hours > STAGE_LIMIT));
  describe('Карточки 60–80 ч', cards.filter((card) => card.hours > 60 && card.hours <= STAGE_LIMIT));
  describe('Для сравнения, карточки 16–40 ч', cards.filter((card) => card.hours > 16 && card.hours <= 40));
  describe(`Объекты больше ${OBJECT_LIMIT} ч`, objects.filter((object) => object.hours > OBJECT_LIMIT));
  describe('Объекты 120–150 ч', objects.filter((object) => object.hours > 120 && object.hours <= OBJECT_LIMIT));
  describe('Для сравнения, объекты 40–120 ч', objects.filter((object) => object.hours > 40 && object.hours <= 120));

  // По типам: какие карточки выходят за порог.
  const bigCards = cards.filter((card) => card.hours > STAGE_LIMIT);
  const byType = new Map();
  for (const card of cards) {
    const entry = byType.get(card.type) || { all: 0, big: 0, bigHours: 0 };
    entry.all += 1;
    if (card.hours > STAGE_LIMIT) {
      entry.big += 1;
      entry.bigHours += card.hours;
    }
    byType.set(card.type, entry);
  }
  console.log(`\n4. Карточки больше ${STAGE_LIMIT} ч по типам (всего ${bigCards.length}):`);
  printTable(['тип', 'карточек', `из них больше ${STAGE_LIMIT} ч`, 'доля', 'доля часов всех таких карточек'], [...byType.entries()].filter(([, entry]) => entry.big > 0).sort((a, b) => b[1].big - a[1].big).map(([type, entry]) => [
    type, entry.all, entry.big, pct(entry.big / entry.all), pct(entry.bigHours / hoursOf(bigCards)),
  ]));

  // По темам.
  console.log('\n5. По темам. Номер темы — «доска.тема», как в остальных разделах; названия — в локальном файле.');
  const themes = [...new Set([...cards.map((card) => card.theme), ...objects.map((object) => object.theme)])].sort((a, b) => String(a).localeCompare(String(b), 'en', { numeric: true }));
  printTable(
    ['тема', 'карточек', `больше ${STAGE_LIMIT} ч`, 'доля часов темы в них', 'самая большая карточка, ч', 'объектов', `больше ${OBJECT_LIMIT} ч`, 'из них не в «Готово»', 'доля часов темы в них', 'самый большой объект, ч'],
    themes.map((theme) => {
      const own = cards.filter((card) => card.theme === theme);
      const ownObjects = objects.filter((object) => object.theme === theme);
      const big = own.filter((card) => card.hours > STAGE_LIMIT);
      const bigObjects = ownObjects.filter((object) => object.hours > OBJECT_LIMIT);
      return [
        theme, own.length, big.length, own.length ? pct(hoursOf(big) / hoursOf(own)) : '—', own.length ? num(Math.max(...own.map((card) => card.hours)), 0) : '—',
        ownObjects.length, bigObjects.length, bigObjects.filter((object) => !object.finished).length,
        ownObjects.length ? pct(hoursOf(bigObjects) / hoursOf(ownObjects)) : '—', ownObjects.length ? num(Math.max(...ownObjects.map((object) => object.hours)), 0) : '—',
      ];
    }),
  );

  // Гигант — объект или контейнер?
  const giants = objects.filter((object) => object.hours > OBJECT_LIMIT);
  const usual = objects.filter((object) => object.hours <= OBJECT_LIMIT);
  console.log(`\n6. Гигант — объект или контейнер? Объекты больше ${OBJECT_LIMIT} ч (${giants.length}) против остальных (${usual.length}).`);
  const signs = [
    ['стадий нет: объект вели одной карточкой', (object) => object.stages === 0],
    ['стадий 1–3', (object) => object.stages >= 1 && object.stages <= 3],
    ['стадий 4–5', (object) => object.stages >= 4 && object.stages <= 5],
    ['стадий 6 и больше', (object) => object.stages >= 6],
    ['есть две и больше стадий одного типа с часами', (object) => object.repeated >= 2],
    ['внутри есть вложенная оболочка', (object) => object.nested > 0],
    ['в названии два варианта и больше', (object) => object.variants !== '1'],
    ['лежит в эпике', (object) => object.epic],
    ['тип Unique asset', (object) => object.type === 'Unique asset'],
    ['самая большая стадия больше 80 ч', (object) => object.largestStage > STAGE_LIMIT],
  ];
  printTable(['признак', `у гигантов (${giants.length})`, `у остальных (${usual.length})`], signs.map(([name, test]) => [
    name, giants.length ? `${giants.filter(test).length} (${pct(giants.filter(test).length / giants.length)})` : '—', `${usual.filter(test).length} (${pct(usual.filter(test).length / usual.length)})`,
  ]));
  const container = (object) => object.repeated >= 2 || object.nested > 0 || object.variants !== '1';
  console.log(`  Хотя бы один признак контейнера (повтор типа стадии, вложенная оболочка, несколько вариантов в названии): у гигантов ${giants.filter(container).length} из ${giants.length}, у остальных ${usual.filter(container).length} из ${usual.length}.`);
  const plain = giants.filter((object) => !container(object));
  console.log(`  Гигантов без единого такого признака: ${plain.length}; часов в них ${Math.round(hoursOf(plain))} из ${Math.round(hoursOf(giants))}.`);
  // Что было бы, если бы гиганта считали по стадиям: укладываются ли его стадии в порог.
  const giantStages = cards.filter((card) => card.objectId !== null && giants.some((object) => object.id === card.objectId));
  console.log(`  Стадий внутри гигантов: ${giantStages.length}; из них больше ${STAGE_LIMIT} ч — ${giantStages.filter((card) => card.hours > STAGE_LIMIT).length}; гигантов, у которых ни одна стадия не превышает ${STAGE_LIMIT} ч: ${giants.filter((object) => object.stages > 0 && object.largestStage <= STAGE_LIMIT).length}.`);
}

// Локальная страница: ранжированный список по темам с настоящими названиями. Только для Founder.
export function slicingPage(dump, { masked = false } = {}) {
  const { cards, objects } = slicingData(dump);
  const cardById = new Map(dump.cards.map((card) => [card.id, card]));
  const lanes = new Map();
  dump.boards.forEach((board, index) => (board.lanes || []).forEach((lane, laneIndex) => lanes.set(`${index + 1}.${laneIndex + 1}`, `${board.title} / ${lane.title}`)));
  const esc = (text) => String(text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  // masked — копия без названий, чтобы проверить вид страницы, не показывая настоящих имён объектов.
  const titleOf = (id, label) => (masked ? label : cardById.get(id)?.title);
  const hours = (value) => String(Math.round(value));
  // Номер темы вида «2.4» — не дробь: невидимый разделитель не даёт странице заменить точку запятой.
  const themeLabel = (theme) => String(theme).replace('.', '\u2060.');
  const stateName = (finished) => (finished ? 'Готово' : 'не закрыта');
  const table = (header, rows) => `<table><tr>${header.map((cell) => `<th>${esc(cell)}</th>`).join('')}</tr>${rows.map((row) => `<tr${row.mark ? ' style="color:var(--mark);font-weight:600"' : ''}>${row.cells.map((cell) => `<td>${esc(cell)}</td>`).join('')}</tr>`).join('')}</table>`;
  const themes = [...new Set([...cards.map((card) => card.theme), ...objects.map((object) => object.theme)])].sort((a, b) => String(a).localeCompare(String(b), 'en', { numeric: true }));
  const sections = themes.map((theme) => {
    const ownObjects = objects.filter((object) => object.theme === theme).sort((a, b) => b.hours - a.hours);
    const ownCards = cards.filter((card) => card.theme === theme).sort((a, b) => b.hours - a.hours);
    const objectTable = table(
      ['место', 'объект', 'тип', 'часы', 'стадий', 'людей', 'дней от первой записи до последней', 'состояние'],
      ownObjects.map((object, index) => ({ mark: object.hours > OBJECT_LIMIT, cells: [index + 1, titleOf(object.id, `объект ${index + 1}`), object.type, hours(object.hours), object.stages, object.people, hours(object.span), stateName(object.finished)] })),
    );
    const cardTable = table(
      ['место', 'карточка', 'объект', 'тип', 'часы', 'людей', 'дней от первой записи до последней', 'состояние'],
      ownCards.map((card, index) => ({ mark: card.hours > STAGE_LIMIT, cells: [index + 1, titleOf(card.id, `карточка ${index + 1}`), card.objectId !== null ? titleOf(card.objectId, 'объект') : '—', card.type, hours(card.hours), card.people, hours(card.span), stateName(card.finished)] })),
    );
    const bigObjects = ownObjects.filter((object) => object.hours > OBJECT_LIMIT);
    const bigCards = ownCards.filter((card) => card.hours > STAGE_LIMIT);
    return {
      title: masked ? `Тема ${themeLabel(theme)}` : `Тема ${themeLabel(theme)}: ${lanes.get(theme) ?? ''}`,
      lead: `Объектов с часами ${ownObjects.length}, карточек с часами ${ownCards.length}. Цветом — сверх порога: объект больше ${OBJECT_LIMIT} часов, карточка больше ${STAGE_LIMIT}.`,
      chart: `<h3>Объекты по убыванию часов</h3>${objectTable}<h3>Карточки по убыванию часов</h3>${cardTable}`,
      notes: [
        `Объектов больше ${OBJECT_LIMIT} часов: ${bigObjects.length}; в них ${Math.round(total(bigObjects.map((object) => object.hours)))} часов из ${Math.round(total(ownObjects.map((object) => object.hours)))} по объектам темы.`,
        `Карточек больше ${STAGE_LIMIT} часов: ${bigCards.length}; в них ${Math.round(total(bigCards.map((card) => card.hours)))} часов из ${Math.round(total(ownCards.map((card) => card.hours)))} по карточкам темы.`,
      ],
    };
  });
  return page({
    title: 'Нарезка работ в Kaiten: кто сверх порога',
    intro: [
      `Снято ${new Date().toISOString().slice(0, 10)} по выгрузке Kaiten. Страница лежит только на этом компьютере: в ней настоящие названия.`,
      `Пороги — мерка из внешней рекомендации, а не вывод: карточка до ${STAGE_LIMIT} часов, объект (оболочка плюс стадии) до ${OBJECT_LIMIT}. Часы незакрытых работ — нижняя граница.`,
      'Часы здесь — оплаченное время, отнесённое на карточку: в них весь рабочий день, а не чистое время работы. Людей в списках нет: это список работ, а не оценка исполнителей.',
    ],
    sections,
  });
}

// ---------- Люди: только в локальный файл ----------

function local({ dump, dir }) {
  const sample = dump.items.filter(inSample).sort((a, b) => a.end - b.end);
  const names = new Map(dump.users.map((user) => [user.id, user.full_name]));
  for (const card of dump.cards) for (const member of card.members || []) if (!names.has(member.user_id)) names.set(member.user_id, member.full_name);
  for (const log of dump.timeLogs || []) if (log.user && !names.has(log.user_id)) names.set(log.user_id, log.user.full_name);

  const levels = [['type'], []];
  const middle = Math.floor(sample.length / 2);
  const all = personFactors(sample, levels);
  const early = personFactors(sample.slice(0, middle), levels);
  const late = personFactors(sample.slice(middle), levels);
  const round = (entry) => (entry ? { cards: entry.n, factor: Number(entry.factor.toFixed(2)) } : null);
  const rows = [...all.entries()].sort((a, b) => b[1].n - a[1].n).map(([person, entry]) => ({
    person: names.get(person) || `id ${person}`,
    ...round(entry),
    early: round(early.get(person)),
    late: round(late.get(person)),
  }));
  const out = path.join(dir, 'rcf');
  mkdirSync(out, { recursive: true });
  writeFileSync(path.join(out, 'people.json'), JSON.stringify({
    note: 'Коэффициент — во сколько раз часы человека обычно расходятся с медианой класса «тип». Больше 1 — дольше медианы. Сжат к 1 при малом числе карточек. Это не оценка человека: в коэффициенте смешаны скорость, размер объектов, которые ему доставались, и привычка записывать время. Проверка на истории не показала, что коэффициент улучшает прогноз.',
    people: rows,
  }, null, 2), 'utf8');
  const hoursOf = (list) => (list.length ? { cards: list.length, median: Number(quantile(list.map((item) => item.hours), 0.5).toFixed(1)), p80: Number(quantile(list.map((item) => item.hours), 0.8).toFixed(1)) } : { cards: 0 });
  const tagIndex = dump.tags.map((tag, index) => ({ number: index + 1, name: tag.name, sample: hoursOf(sample.filter((item) => item.tags.has(tag.id))) }));
  writeFileSync(path.join(out, 'tag-numbers.json'), JSON.stringify(tagIndex, null, 2), 'utf8');

  // Места: пространства, доски, темы, эпики — с названиями и часами выборки.
  const objects = buildObjects(dump.items).filter(inSample);
  const cardById = new Map(dump.cards.map((card) => [card.id, card]));
  const places = {
    note: 'Названия досок, тем и эпиков с числом карточек выборки и их часами. Только для Founder: в репозиторий не попадает.',
    spaces: dump.spaces.map((space, index) => ({ number: index + 1, title: space.title })),
    boards: dump.boards.map((board, index) => ({
      number: index + 1,
      title: board.title,
      stageCards: hoursOf(sample.filter((item) => item.board === board.id)),
      objects: hoursOf(objects.filter((object) => object.board === board.id)),
      lanes: (board.lanes || []).map((lane, laneIndex) => ({
        number: `${index + 1}.${laneIndex + 1}`,
        title: lane.title,
        stageCards: hoursOf(sample.filter((item) => item.lane === lane.id)),
        objects: hoursOf(objects.filter((object) => object.lane === lane.id)),
      })),
    })),
    epics: [...new Set(sample.map((item) => item.epic).filter((id) => id !== null))].map((id) => ({
      title: cardById.get(id)?.title ?? `id ${id}`,
      stageCards: hoursOf(sample.filter((item) => item.epic === id)),
    })),
  };
  writeFileSync(path.join(out, 'places.json'), JSON.stringify(places, null, 2), 'utf8');
  // Страница с графиками по форме записей времени: открывается двойным щелчком, внешних файлов не тянет.
  if (dump.timeLogs) writeFileSync(path.join(out, 'forensics.html'), forensicsPage(dump, names), 'utf8');
  // Ранжированный список работ по темам с настоящими названиями: кто сверх порога нарезки.
  if (dump.timeLogs) writeFileSync(path.join(out, 'slicing.html'), slicingPage(dump), 'utf8');
  console.log(`Записано в папку выгрузки, подпапка rcf: people.json (людей: ${rows.length}), tag-numbers.json (меток: ${tagIndex.length}), places.json (досок: ${places.boards.length}), forensics.html (страница с графиками), slicing.html (список работ по темам). На экран имена и названия не выводятся.`);
}

async function main() {
  const commands = { sources, map, coverage, dimensions, classes, spread, objects: objectsCommand, themes, groups, macro, micro, forensics, slicing, backtest: backtestCommand, sensitivity, local };
  const args = parseArgs(process.argv.slice(2));
  if (!commands[args.command]) throw new Error(`Команда: ${Object.keys(commands).join(' | ')}`);
  commands[args.command]({ dump: loadDump(args.dir), dir: args.dir });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main();
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
