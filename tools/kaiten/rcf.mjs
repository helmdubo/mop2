// Reference Class Forecasting по истории Kaiten: классы похожих работ, распределение
// фактических часов и проверка на истории. Здесь только расчёты: файлов модуль не читает
// и ничего не печатает. Запуск и чтение выгрузки — tools/kaiten/rcf-report.mjs.
//
// Правила, которые держит этот модуль:
//   - класс меньше MIN_CLASS карточек статистики не даёт: берётся более крупный класс;
//   - в проверке на истории всё, что участвует в прогнозе карточки (границы классов,
//     квантили, коэффициенты людей), считается только по карточкам, работа над которыми
//     закончилась до её начала (последняя запись времени раньше первой записи проверяемой);
//   - все варианты классов проверяются на одних и тех же карточках.

export const MIN_CLASS = 5;

// Типы карточек Kaiten, которые считаются производственной работой (см. docs/kaiten-reference.md).
export const OBJECT_TYPES = ['MP asset', 'Unique asset'];
export const STAGE_TYPES = [
  'ref/blockout', 'lod00', 'lods/cls', 'set dressing', 'set dressing (deprecated)', 'Destr', 'Dmg',
  'Texture/Materials', 'Atlas', 'HP', 'LP', 'Bake', 'misc',
];
export const WORK_TYPES = [...OBJECT_TYPES, ...STAGE_TYPES];

// Метки с общими названиями вида объекта и метка «переработка существующего объекта».
// Названия остальных меток в расчётах не участвуют: это могут быть названия проектов.
export const KIND_WORDS = ['architecture', 'interior', 'exterior', 'vehicle', 'prop', 'decor', 'unique', 'midpoly', 'texture', 'environment'];
export const REWORK_TAG = 'refactoring';
const REVIEW_COLUMN = /review|ревью/i;

const sum = (values) => values.reduce((a, b) => a + b, 0);
const mean = (values) => (values.length ? sum(values) / values.length : NaN);

// Квантиль с линейной интерполяцией между соседними значениями.
export function quantile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return NaN;
  const position = (sorted.length - 1) * p;
  const low = Math.floor(position);
  const high = Math.ceil(position);
  return sorted[low] + (sorted[high] - sorted[low]) * (position - low);
}

export function summarize(hours) {
  return { n: hours.length, p20: quantile(hours, 0.2), p50: quantile(hours, 0.5), p80: quantile(hours, 0.8), mean: mean(hours) };
}

// ---------- Карточки выгрузки → плоские строки ----------

function complexityReader(customProperties, propertyValues) {
  const property = (customProperties || []).find((p) => p.name === 'Сложность' && p.type === 'select');
  if (!property) return () => null;
  const names = new Map((propertyValues?.[property.id] || []).map((value) => [value.id, value.value]));
  return (card) => {
    const raw = card.properties?.[`id_${property.id}`];
    return Array.isArray(raw) && raw.length ? names.get(raw[0]) ?? null : null;
  };
}

const time = (text) => (text ? Date.parse(text) : null);

// Слова в комментарии к записи времени, по которым запись относится к правкам и ревью.
// Это грубая прикидка: комментарии свободные, единого правила в Kaiten не было.
export const REWORK_WORDS = /fix|правк|feedback|фидб[еэ]к|review|ревью|rework|bug|баг|исправ|доработ|переделк|замечан|polish/i;

// Из записей времени: кто сколько минут записал на карточку и когда.
function logsByCard(timeLogs) {
  const cards = new Map();
  for (const log of timeLogs || []) {
    if (!cards.has(log.card_id)) cards.set(log.card_id, { minutes: 0, rework: 0, byUser: new Map(), first: null, last: null, entries: [] });
    const entry = cards.get(log.card_id);
    entry.minutes += log.time_spent || 0;
    if (log.comment && REWORK_WORDS.test(log.comment)) entry.rework += log.time_spent || 0;
    entry.byUser.set(log.user_id, (entry.byUser.get(log.user_id) || 0) + (log.time_spent || 0));
    const day = time(log.for_date);
    entry.entries.push({ day, minutes: log.time_spent || 0 });
    if (day !== null) {
      entry.first = entry.first === null ? day : Math.min(entry.first, day);
      entry.last = entry.last === null ? day : Math.max(entry.last, day);
    }
  }
  return cards;
}

// Из истории перемещений: сколько раз карточку возвращали из более позднего столбца в более ранний
// и когда её впервые перевели в столбец ревью.
function movesByCard(history, columns) {
  const moves = new Map();
  for (const row of history || []) {
    if (!moves.has(row.card_id)) moves.set(row.card_id, []);
    moves.get(row.card_id).push(row);
  }
  const result = new Map();
  for (const [cardId, rows] of moves) {
    rows.sort((a, b) => time(a.changed) - time(b.changed));
    let returns = 0;
    for (let i = 1; i < rows.length; i += 1) {
      const before = columns.get(rows[i - 1].column_id);
      const after = columns.get(rows[i].column_id);
      if (before && after && before.board === after.board && after.order < before.order) returns += 1;
    }
    const review = rows.find((row) => columns.get(row.column_id)?.review);
    result.set(cardId, { returns, firstReview: review ? time(review.changed) : null });
  }
  return result;
}

const variantsOf = (title) => {
  const parts = String(title || '').split('/').length;
  return parts >= 3 ? '3 и больше' : String(parts);
};

const firstWord = (title) => String(title || '').toLowerCase().split(/[^a-zа-яё]+/i).find((word) => word.length >= 3) ?? null;

export function buildItems({ cards, cardTypes, customProperties, propertyValues, boards = [], tags = [], timeLogs = null, history = null }) {
  const typeName = new Map(cardTypes.map((type) => [type.id, type.name]));
  const tagName = new Map(tags.map((tag) => [tag.id, String(tag.name || '').trim().toLowerCase()]));
  const complexityOf = complexityReader(customProperties, propertyValues);
  const logs = logsByCard(timeLogs);
  const columns = new Map();
  for (const board of boards) {
    for (const column of board.columns || []) {
      columns.set(column.id, { board: board.id, order: column.sort_order, review: REVIEW_COLUMN.test(column.title || '') });
    }
  }
  const moves = history ? movesByCard(history, columns) : null;
  const cardById = new Map(cards.map((card) => [card.id, card]));
  const reviewerProperty = (customProperties || []).find((p) => p.name === 'Проверяющий' && p.type === 'user');
  const reviewersOf = (card) => {
    const raw = reviewerProperty ? card.properties?.[`id_${reviewerProperty.id}`] : null;
    return Array.isArray(raw) ? raw.map((user) => user.id).filter((id) => id !== undefined && id !== null) : [];
  };
  const epicOf = (card) => (card?.parents || []).find((parent) => typeName.get(parent.type_id) === 'Epic')?.id ?? null;

  return cards.map((card) => {
    const type = typeName.get(card.type_id) || `тип ${card.type_id}`;
    const parent = (card.parents || [])[0] || null;
    const parentType = parent ? typeName.get(parent.type_id) || null : null;
    let pipeline = 'без объекта';
    if (OBJECT_TYPES.includes(type)) pipeline = type;
    else if (OBJECT_TYPES.includes(parentType)) pipeline = parentType;

    const responsible = (card.members || []).find((member) => member.type === 2)?.user_id ?? null;
    const log = logs.get(card.id) || null;
    let performer = responsible;
    let performerShare = null;
    let performers = responsible === null ? 0 : 1;
    if (log && log.minutes > 0) {
      const ranked = [...log.byUser.entries()].sort((a, b) => b[1] - a[1]);
      [performer] = ranked[0];
      performerShare = ranked[0][1] / log.minutes;
      performers = ranked.length;
    }
    // Когда работа шла на самом деле, видно только по записям времени: в Kaiten карточки переводили
    // в «Готово» пачками, спустя месяцы после последней записи, а в работу — часто позже первой записи.
    // Без записей времени остаются даты столбцов.
    const moved = time(card.first_moved_to_in_progress_at);
    const done = time(card.last_moved_to_done_at);

    // Объект карточки: родитель-объект у стадии, сама карточка у объекта без стадий.
    const objectId = parent && OBJECT_TYPES.includes(parentType) ? parent.id : null;
    const objectCard = objectId !== null ? cardById.get(objectId) ?? null : OBJECT_TYPES.includes(type) ? card : null;
    const names = (card.tag_ids || []).map((id) => tagName.get(id)).filter(Boolean);
    const kinds = KIND_WORDS.filter((word) => names.includes(word));
    // Метки проекта — всё, что не вид объекта и не «переработка». В отчёты идут только номерами.
    const projects = (card.tag_ids || []).filter((id) => {
      const name = tagName.get(id);
      return name && !KIND_WORDS.includes(name) && name !== REWORK_TAG;
    }).sort((a, b) => a - b);
    let stages = null;
    if (objectCard) stages = objectCard.children_count >= 6 ? '6 и больше' : objectCard.children_count >= 4 ? '4–5' : objectCard.children_count >= 1 ? '1–3' : 'нет стадий';

    // Доля часов, записанных после первого перевода в столбец ревью: нижняя оценка правок после показа.
    const firstReview = moves?.get(card.id)?.firstReview ?? null;
    let afterReviewShare = null;
    if (firstReview !== null && log && log.minutes > 0) {
      afterReviewShare = sum(log.entries.filter((entry) => entry.day !== null && entry.day > firstReview).map((entry) => entry.minutes)) / log.minutes;
    }

    return {
      id: card.id,
      type,
      pipeline,
      parentId: parent ? parent.id : null,
      // Объект — родитель типа «объект». Эпик объединяет объекты пака и объектом не считается.
      objectId,
      epic: epicOf(objectCard ?? card),
      // Серия — первое слово названия объекта. Само слово в отчёты не выводится.
      series: firstWord((objectCard ?? card).title),
      kind: kinds.length ? kinds.join(' + ') : null,
      project: projects.length ? projects.join('+') : null,
      novelty: names.length ? (names.includes(REWORK_TAG) ? 'переработка' : 'новый') : null,
      stages,
      // Число вариантов объекта: части названия через косую черту («…_a/_b/_c» — три варианта).
      variants: variantsOf((objectCard ?? card).title),
      leaf: !card.children_count,
      state: card.state,
      hours: (card.time_spent_sum || 0) / 60,
      loggedHours: log ? log.minutes / 60 : null,
      reworkShare: log && log.minutes > 0 ? log.rework / log.minutes : null,
      afterReviewShare,
      firstReview,
      activeDays: log ? new Set(log.entries.map((entry) => entry.day)).size : null,
      reviewer: reviewersOf(card)[0] ?? null,
      complexity: complexityOf(card),
      tags: new Set(card.tag_ids || []),
      lane: card.lane_id ?? null,
      board: card.board_id ?? null,
      responsible,
      performer,
      performerShare,
      performers,
      created: time(card.created),
      start: log?.first ?? moved,
      end: log?.last ?? done,
      moved,
      done,
      estimate: card.estimate_workload > 0 ? card.estimate_workload : null,
      returns: moves ? moves.get(card.id)?.returns ?? 0 : null,
    };
  });
}

// Выборка для классов: завершённая производственная карточка без подзадач с записанным временем и датами.
// start и end — первая и последняя запись времени: это и есть «начало» и «конец» работы в проверке.
export function inSample(item) {
  return item.state === 3 && item.leaf && item.hours > 0 && WORK_TYPES.includes(item.type) && item.start !== null && item.end !== null;
}

// ---------- Классы ----------

// Значение признака: «tag:123» — есть ли метка; остальное — поле строки. Пустое значение — отдельная группа «—».
export function featureValue(item, feature, derived = null) {
  if (derived?.has(feature)) return derived.get(feature).get(item.id) ?? '—';
  if (feature.startsWith('tag:')) return item.tags.has(Number(feature.slice(4))) ? 'да' : 'нет';
  const value = item[feature];
  return value === null || value === undefined ? '—' : value;
}

export function classKey(item, features, derived = null) {
  return features.map((feature) => `${feature}=${featureValue(item, feature, derived)}`).join(' | ');
}

// Индекс: для каждого уровня (от подробного к крупному) — ключ класса → значения часов.
// recent: если задано, в классе остаются только столько последних по окончанию карточек.
function buildIndex(train, levels, hoursOf, derived, recent = null) {
  const ordered = recent ? [...train].sort((a, b) => a.end - b.end) : train;
  return levels.map((features) => {
    const groups = new Map();
    for (const item of ordered) {
      const key = classKey(item, features, derived);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(hoursOf(item));
    }
    if (recent) for (const [key, values] of groups) groups.set(key, values.slice(-recent));
    return { features, groups };
  });
}

// Самый подробный класс, где набралось minClass карточек. Последний уровень обычно [] — «все карточки».
function lookup(index, item, minClass, derived) {
  for (const [level, { features, groups }] of index.entries()) {
    const values = groups.get(classKey(item, features, derived));
    if (values && values.length >= minClass) return { level, values };
  }
  return null;
}

// Таблица классов по всей выборке: для отчёта. Класс меньше minClass остаётся в списке без чисел.
export function classTable(items, features, { minClass = MIN_CLASS } = {}) {
  const groups = new Map();
  for (const item of items) {
    const key = classKey(item, features);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return [...groups.entries()]
    .map(([key, members]) => {
      const byPerformer = new Map();
      for (const member of members) byPerformer.set(member.performer, (byPerformer.get(member.performer) || 0) + 1);
      const row = {
        key,
        values: features.map((feature) => featureValue(members[0], feature)),
        n: members.length,
        people: byPerformer.size,
        topShare: Math.max(...byPerformer.values()) / members.length,
      };
      return members.length >= minClass ? { ...row, ...summarize(members.map((member) => member.hours)) } : row;
    })
    .sort((a, b) => b.n - a.n);
}

// ---------- Очистка: коэффициент человека ----------

// Во сколько раз человек обычно расходится с медианой своего класса. Сжат к единице:
// при малом числе карточек коэффициент почти равен 1 (shrink — «вес» этой единицы в карточках).
export function personFactors(train, levels, { minClass = MIN_CLASS, shrink = 5, derived = null } = {}) {
  const index = buildIndex(train, levels, (item) => item.hours, derived);
  const totals = new Map();
  for (const item of train) {
    if (item.performer === null) continue;
    const found = lookup(index, item, minClass, derived);
    if (!found) continue;
    const ratio = Math.log(item.hours / quantile(found.values, 0.5));
    const entry = totals.get(item.performer) || { sum: 0, n: 0 };
    entry.sum += ratio;
    entry.n += 1;
    totals.set(item.performer, entry);
  }
  return new Map([...totals.entries()].map(([person, { sum: total, n }]) => [person, { factor: Math.exp(total / (n + shrink)), n }]));
}

// ---------- Калибр по уже сделанным стадиям того же объекта ----------

// Калибр известен до начала работы только тогда, когда выведен из прошлого. Здесь он выводится
// из стадий того же объекта, завершённых раньше: во сколько раз они разошлись с медианой своего типа.
export function siblingCalibre(train, targets, { levels, minClass = MIN_CLASS, low = 0.67, high = 1.5 } = {}) {
  const index = buildIndex(train, levels, (item) => item.hours, null);
  const byObject = new Map();
  for (const item of train) {
    if (item.objectId === null) continue;
    if (!byObject.has(item.objectId)) byObject.set(item.objectId, []);
    byObject.get(item.objectId).push(item);
  }
  const calibre = (item) => {
    if (item.objectId === null) return 'нет';
    const earlier = (byObject.get(item.objectId) || []).filter((other) => other.id !== item.id && other.end < item.start);
    const ratios = [];
    for (const other of earlier) {
      const found = lookup(index, other, minClass, null);
      if (found) ratios.push(Math.log(other.hours / quantile(found.values, 0.5)));
    }
    if (!ratios.length) return 'нет';
    const factor = Math.exp(mean(ratios));
    if (factor < low) return 'S';
    return factor > high ? 'L' : 'M';
  };
  return new Map(targets.map((item) => [item.id, calibre(item)]));
}

// Нечестный калибр — корзины по фактическим часам самой карточки. Нужен только для того,
// чтобы показать, насколько такая нарезка приукрашивает проверку. В прогноз не годится.
export function oracleCalibre(train, targets) {
  const byType = new Map();
  for (const item of train) {
    if (!byType.has(item.type)) byType.set(item.type, []);
    byType.get(item.type).push(item.hours);
  }
  const all = train.map((item) => item.hours);
  return new Map(targets.map((item) => {
    const values = (byType.get(item.type) || []).length >= MIN_CLASS ? byType.get(item.type) : all;
    if (item.hours <= quantile(values, 1 / 3)) return [item.id, 'S'];
    return [item.id, item.hours <= quantile(values, 2 / 3) ? 'M' : 'L'];
  }));
}

// ---------- Прогноз одной карточки ----------

// model: { name, levels, person?: true, recent?: число, derive?: { признак: 'siblings' | 'oracle' } }
// levels — списки признаков от подробного класса к крупному; последним обычно идёт [] («все карточки»).
export function predict(train, target, model, { minClass = MIN_CLASS, shrink = 5 } = {}) {
  let derived = null;
  if (model.derive) {
    derived = new Map();
    const everyone = [...train, target];
    for (const [feature, kind] of Object.entries(model.derive)) {
      const baseLevels = model.levels.map((features) => features.filter((name) => !(name in model.derive)));
      derived.set(feature, kind === 'oracle'
        ? oracleCalibre(train, everyone)
        : siblingCalibre(train, everyone, { levels: baseLevels, minClass }));
    }
  }

  let factors = null;
  let hoursOf = (item) => item.hours;
  if (model.person) {
    factors = personFactors(train, model.levels, { minClass, shrink, derived });
    hoursOf = (item) => item.hours / (factors.get(item.performer)?.factor ?? 1);
  }

  const index = buildIndex(train, model.levels, hoursOf, derived, model.recent ?? null);
  const found = lookup(index, target, minClass, derived);
  if (!found) return null;
  const scale = factors ? factors.get(target.performer)?.factor ?? 1 : 1;
  return {
    level: found.level,
    n: found.values.length,
    p50: quantile(found.values, 0.5) * scale,
    p80: quantile(found.values, 0.8) * scale,
    mean: mean(found.values) * scale,
  };
}

// ---------- Проверка на истории ----------

// Для каждой карточки прогноз строится только по карточкам, завершённым до её начала.
// freezeAt: если задан, история заморожена на эту дату, а проверяются карточки, начатые после неё.
// Карточка проверяется, только если в истории набралось minHistory карточек, — одинаково для всех вариантов.
export function backtest(items, models, { minClass = MIN_CLASS, minHistory = 30, shrink = 5, freezeAt = null } = {}) {
  const sample = items.filter(inSample).sort((a, b) => a.start - b.start);
  const rows = [];
  for (const target of sample) {
    if (freezeAt !== null && target.start < freezeAt) continue;
    const cutoff = freezeAt ?? target.start;
    const train = sample.filter((item) => item.id !== target.id && item.end < cutoff);
    if (train.length < minHistory) continue;
    const row = testRow(target, train, models, { minClass, shrink });
    if (row) rows.push(row);
  }
  return rows;
}

function testRow(target, train, models, options) {
  const predictions = {};
  for (const model of models) predictions[model.name] = predict(train, target, model, options);
  if (Object.values(predictions).some((prediction) => prediction === null)) return null;
  return {
    id: target.id,
    object: target.objectId,
    group: target.objectId ?? `card-${target.id}`,
    start: target.start,
    actual: target.hours,
    history: train.length,
    predictions,
  };
}

// Проверка «без одной»: карточка сравнивается с классом, собранным по всем остальным карточкам,
// в том числе по тем, что сделаны позже неё. Так проверять проще, но это не прогноз: в классе
// оказываются соседи карточки по той же пачке работ, которых в момент оценки ещё не было.
// Нужна, чтобы показать, насколько такая проверка приукрашивает результат.
export function leaveOneOut(items, models, { minClass = MIN_CLASS, shrink = 5 } = {}) {
  const sample = items.filter(inSample).sort((a, b) => a.start - b.start);
  return sample
    .map((target) => testRow(target, sample.filter((item) => item.id !== target.id), models, { minClass, shrink }))
    .filter(Boolean);
}

// Штраф за промах квантиля (pinball loss): чем меньше, тем лучше. Считается в логарифмах часов,
// чтобы карточка на 200 часов не весила больше сотни маленьких.
function pinball(actual, predicted, tau) {
  const diff = Math.log(actual) - Math.log(predicted);
  return diff >= 0 ? tau * diff : (tau - 1) * diff;
}

export function rowLoss(row, name) {
  const prediction = row.predictions[name];
  return pinball(row.actual, prediction.p50, 0.5) + pinball(row.actual, prediction.p80, 0.8);
}

export function score(rows, name, { levelsCount = null } = {}) {
  const n = rows.length;
  const share = (test) => (n ? rows.filter(test).length / n : NaN);
  const of = (row) => row.predictions[name];
  const result = {
    n,
    below50: share((row) => row.actual <= of(row).p50),
    below80: share((row) => row.actual <= of(row).p80),
    within30: share((row) => Math.abs(row.actual / of(row).p50 - 1) <= 0.3),
    within50: share((row) => Math.abs(row.actual / of(row).p50 - 1) <= 0.5),
    // «В полтора раза»: факт не больше чем в 1,5 раза выше или ниже P50.
    withinFactor: share((row) => Math.max(row.actual / of(row).p50, of(row).p50 / row.actual) <= 1.5),
    missFactor: Math.exp(quantile(rows.map((row) => Math.abs(Math.log(row.actual / of(row).p50))), 0.5)),
    spread: quantile(rows.map((row) => of(row).p80 / of(row).p50), 0.5),
    loss: mean(rows.map((row) => rowLoss(row, name))),
  };
  if (levelsCount) {
    result.levels = Array.from({ length: levelsCount }, (_, level) => share((row) => of(row).level === level));
  }
  return result;
}

// Генератор случайных чисел с зерном: результаты повторяются от запуска к запуску.
function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// На сколько вариант лучше или хуже базового: относительная разница штрафа и её 90%-й интервал.
// Зависимые карточки перебираются вместе: по умолчанию — карточки одного объекта, через groupOf
// можно задать более крупные группы (например, месяц начала: соседние по времени карточки похожи).
// Отрицательное число — вариант лучше базового. Если интервал включает ноль, разница неразличима.
export function compare(rows, name, baseName, { rounds = 2000, seed = 20261204, groupOf = (row) => row.group } = {}) {
  const groups = new Map();
  for (const row of rows) {
    const key = groupOf(row);
    if (!groups.has(key)) groups.set(key, { model: 0, base: 0 });
    const entry = groups.get(key);
    entry.model += rowLoss(row, name);
    entry.base += rowLoss(row, baseName);
  }
  const list = [...groups.values()];
  if (!list.length) return { diff: NaN, low: NaN, high: NaN, distinct: false };
  const ratio = (picked) => sum(picked.map((g) => g.model)) / sum(picked.map((g) => g.base)) - 1;
  const random = mulberry32(seed);
  const samples = [];
  for (let round = 0; round < rounds; round += 1) {
    samples.push(ratio(list.map(() => list[Math.floor(random() * list.length)])));
  }
  const low = quantile(samples, 0.05);
  const high = quantile(samples, 0.95);
  return { diff: ratio(list), low, high, distinct: low > 0 || high < 0 };
}

// Пакеты: сумма фактических часов группы карточек против суммы медиан, средних и P80.
// Сумма медиан систематически ниже суммы факта, когда распределение скошено вправо.
export function bundles(rows, name, groupOf, { minSize = 3 } = {}) {
  const groups = new Map();
  for (const row of rows) {
    const key = groupOf(row);
    if (key === null || key === undefined) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  const list = [...groups.values()].filter((members) => members.length >= minSize).map((members) => ({
    size: members.length,
    actual: sum(members.map((row) => row.actual)),
    p50: sum(members.map((row) => row.predictions[name].p50)),
    p80: sum(members.map((row) => row.predictions[name].p80)),
    mean: sum(members.map((row) => row.predictions[name].mean)),
  }));
  const n = list.length;
  const share = (test) => (n ? list.filter(test).length / n : NaN);
  return {
    bundles: n,
    cards: sum(list.map((bundle) => bundle.size)),
    actualToP50: quantile(list.map((bundle) => bundle.actual / bundle.p50), 0.5),
    actualToMean: quantile(list.map((bundle) => bundle.actual / bundle.mean), 0.5),
    belowP50: share((bundle) => bundle.actual <= bundle.p50),
    belowMean: share((bundle) => bundle.actual <= bundle.mean),
    belowP80: share((bundle) => bundle.actual <= bundle.p80),
    totalActualToP50: sum(list.map((bundle) => bundle.actual)) / sum(list.map((bundle) => bundle.p50)),
    totalActualToMean: sum(list.map((bundle) => bundle.actual)) / sum(list.map((bundle) => bundle.mean)),
  };
}

// ---------- Устойчивость коэффициента человека ----------

function ranks(values) {
  const order = values.map((value, index) => ({ value, index })).sort((a, b) => a.value - b.value);
  const result = Array(values.length);
  for (let i = 0; i < order.length;) {
    let j = i;
    while (j + 1 < order.length && order[j + 1].value === order[i].value) j += 1;
    for (let k = i; k <= j; k += 1) result[order[k].index] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return result;
}

export function spearman(a, b) {
  if (a.length < 3) return NaN;
  const ra = ranks(a);
  const rb = ranks(b);
  const ma = mean(ra);
  const mb = mean(rb);
  const cov = sum(ra.map((value, i) => (value - ma) * (rb[i] - mb)));
  const va = sum(ra.map((value) => (value - ma) ** 2));
  const vb = sum(rb.map((value) => (value - mb) ** 2));
  return va && vb ? cov / Math.sqrt(va * vb) : NaN;
}

// Коэффициенты считаются отдельно по ранней и по поздней половине истории. Если это свойство
// человека, а не случайность и не то, какие задачи ему достались, половины должны совпасть.
export function personStability(items, levels, { minClass = MIN_CLASS, shrink = 5, minCards = 8 } = {}) {
  const sample = items.filter(inSample).sort((a, b) => a.end - b.end);
  const middle = Math.floor(sample.length / 2);
  const early = personFactors(sample.slice(0, middle), levels, { minClass, shrink });
  const late = personFactors(sample.slice(middle), levels, { minClass, shrink });
  const pairs = [];
  for (const [person, first] of early) {
    const second = late.get(person);
    if (second && first.n >= minCards && second.n >= minCards) pairs.push([first.factor, second.factor]);
  }
  const all = personFactors(sample, levels, { minClass, shrink });
  const solid = [...all.values()].filter((entry) => entry.n >= 2 * minCards).map((entry) => entry.factor);
  return {
    people: pairs.length,
    correlation: spearman(pairs.map((pair) => pair[0]), pairs.map((pair) => pair[1])),
    typicalShift: pairs.length ? Math.exp(quantile(pairs.map((pair) => Math.abs(Math.log(pair[1] / pair[0]))), 0.5)) : NaN,
    sameSide: pairs.length ? pairs.filter((pair) => (pair[0] - 1) * (pair[1] - 1) > 0).length / pairs.length : NaN,
    range: solid.length ? { people: solid.length, min: Math.min(...solid), max: Math.max(...solid) } : null,
  };
}

// ---------- Что несёт разброс ----------

// Остаток карточки: логарифм отношения её часов к медиане её типа по всей выборке.
// Это описание истории, а не прогноз: медианы взяты по всем карточкам сразу.
export function typeResiduals(items) {
  const byType = new Map();
  for (const item of items) {
    if (!byType.has(item.type)) byType.set(item.type, []);
    byType.get(item.type).push(item.hours);
  }
  return new Map(items.map((item) => [item.id, Math.log(item.hours / quantile(byType.get(item.type), 0.5))]));
}

// Какую долю разброса значений объясняет группировка (внутриклассовая корреляция, однофакторный
// дисперсионный анализ). 0 — группы не отличаются друг от друга, 1 — внутри группы все одинаковы.
// Поправка на размер групп встроена: сотня групп по одной карточке не даёт единицу.
export function varianceShare(items, valueOf, groupOf) {
  const groups = new Map();
  for (const item of items) {
    const key = groupOf(item);
    if (key === null || key === undefined) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(valueOf(item));
  }
  const list = [...groups.values()];
  const n = sum(list.map((group) => group.length));
  const k = list.length;
  if (k < 2 || n - k < 1) return { share: NaN, groups: k, cards: n };
  const grand = mean(list.flat());
  const between = sum(list.map((group) => group.length * (mean(group) - grand) ** 2)) / (k - 1);
  const within = sum(list.map((group) => sum(group.map((value) => (value - mean(group)) ** 2)))) / (n - k);
  const size = (n - sum(list.map((group) => group.length ** 2)) / n) / (k - 1);
  const denominator = between + (size - 1) * within;
  return { share: denominator > 0 ? Math.max(0, (between - within) / denominator) : 0, groups: k, cards: n };
}

// Нечестный калибр объекта: корзины S, M, L, XL по сумме фактических часов всех карточек объекта.
// Показывает потолок: что дал бы калибр объекта, если бы человек ставил его заранее без ошибок.
export function objectSizeOracle(items, labels = ['S', 'M', 'L', 'XL']) {
  const totals = new Map();
  const objectOf = (item) => item.objectId ?? `card-${item.id}`;
  for (const item of items) totals.set(objectOf(item), (totals.get(objectOf(item)) || 0) + item.hours);
  const values = [...totals.values()];
  const cuts = labels.slice(1).map((_, index) => quantile(values, (index + 1) / labels.length));
  return new Map(items.map((item) => {
    const total = totals.get(objectOf(item));
    const bin = cuts.findIndex((cut) => total <= cut);
    return [item.id, labels[bin === -1 ? labels.length - 1 : bin]];
  }));
}

// ---------- Объект как единица: оболочка и её стадии ----------

// Объект — карточка типа «объект» верхнего уровня вместе со своими стадиями. Часы объекта — свои
// плюс часы стадий. Строка объекта устроена так же, как строка карточки, поэтому годится для тех же
// расчётов: классов, проверки на истории, пакетов.
export function buildObjects(items) {
  // Оболочка может быть вложена в другой объект, и у неё могут быть свои стадии. Всё, что лежит
  // под объектом на любой глубине, относится к объекту верхнего уровня: иначе часы теряются.
  const byId = new Map(items.map((item) => [item.id, item]));
  const rootOf = (item) => {
    let root = item.objectId;
    for (let depth = 0; depth < 10; depth += 1) {
      const parent = byId.get(root);
      if (!parent || parent.objectId === null) break;
      root = parent.objectId;
    }
    return root;
  };
  const stagesOf = new Map();
  for (const item of items) {
    if (item.objectId === null) continue;
    const root = rootOf(item);
    if (!stagesOf.has(root)) stagesOf.set(root, []);
    stagesOf.get(root).push(item);
  }
  return items.filter((item) => OBJECT_TYPES.includes(item.type) && item.objectId === null).map((shell) => {
    const members = stagesOf.get(shell.id) || [];
    const timed = [shell, ...members].filter((member) => member.hours > 0);
    const byPerformer = new Map();
    for (const member of timed) byPerformer.set(member.performer, (byPerformer.get(member.performer) || 0) + member.hours);
    const ranked = [...byPerformer.entries()].sort((a, b) => b[1] - a[1]);
    const starts = timed.map((member) => member.start).filter((value) => value !== null);
    const ends = timed.map((member) => member.end).filter((value) => value !== null);
    return {
      ...shell,
      leaf: true,
      objectId: null,
      hours: sum(timed.map((member) => member.hours)),
      shellHours: shell.hours,
      members,
      timedStages: members.filter((member) => member.hours > 0).length,
      emptyStages: members.filter((member) => !(member.hours > 0)).length,
      openStages: members.filter((member) => member.state !== 3 && member.hours > 0).length,
      performer: ranked.length ? ranked[0][0] : shell.performer,
      performers: ranked.length,
      start: starts.length ? Math.min(...starts) : null,
      end: ends.length ? Math.max(...ends) : null,
    };
  });
}

// Доли стадий в часах объекта: только объекты, где время записано хотя бы на две стадии.
export function stageShares(objects, { minStages = 2 } = {}) {
  const shares = new Map();
  for (const object of objects) {
    if (object.timedStages < minStages) continue;
    for (const stage of object.members) {
      if (!(stage.hours > 0)) continue;
      if (!shares.has(stage.type)) shares.set(stage.type, []);
      shares.get(stage.type).push({ object: object.id, share: stage.hours / object.hours, hours: stage.hours, total: object.hours });
    }
  }
  return shares;
}

// Насколько доля годится как эталон, если часы объекта уже известны: стадия предсказывается как
// «медианная доля её типа по остальным объектам × часы этого объекта».
export function shareCheck(objects, { minClass = MIN_CLASS, minStages = 2 } = {}) {
  const shares = stageShares(objects, { minStages });
  const result = new Map();
  // Три прогноза одной и той же стадии на одних и тех же объектах:
  //   byShare  — обычная доля × часы всего объекта. В часах объекта сидит сама стадия, поэтому
  //              у крупных стадий этот прогноз отчасти подглядывает в ответ;
  //   byRest   — обычное отношение стадии к остальному объекту × часы остального объекта:
  //              то же самое без подглядывания;
  //   byMedian — просто медиана часов этой стадии у других объектов: с чем сравнивать.
  const typical = (errors) => Math.exp(quantile(errors, 0.5));
  for (const [type, rows] of shares) {
    const byShare = [];
    const byRest = [];
    const byMedian = [];
    for (const row of rows) {
      const others = rows.filter((other) => other.object !== row.object);
      if (others.length < minClass) continue;
      const error = (forecast) => Math.abs(Math.log(row.hours / forecast));
      byShare.push(error(quantile(others.map((other) => other.share), 0.5) * row.total));
      byRest.push(error(quantile(others.map((other) => other.hours / (other.total - other.hours)), 0.5) * (row.total - row.hours)));
      byMedian.push(error(quantile(others.map((other) => other.hours), 0.5)));
    }
    if (byShare.length >= minClass) {
      result.set(type, { n: byShare.length, miss: typical(byShare), byRest: typical(byRest), byMedian: typical(byMedian) });
    }
  }
  return result;
}

// Снизу вверх против сверху вниз внутри одной группы объектов. Часы объекта предсказываются двумя
// способами, оба «без одного»: напрямую — средним по остальным объектам группы; сборкой — суммой
// средних по тем стадиям, которые у объекта есть (плюс среднее оболочки, если на ней есть часы).
export function bottomUp(objects, { minOthers = 3 } = {}) {
  const parts = (object) => {
    const result = new Map();
    if (object.shellHours > 0) result.set('оболочка', object.shellHours);
    for (const stage of object.members) {
      if (stage.hours > 0) result.set(stage.type, (result.get(stage.type) || 0) + stage.hours);
    }
    return result;
  };
  const all = objects.map((object) => ({ object, parts: parts(object) }));
  const direct = [];
  const assembled = [];
  for (const row of all) {
    const others = all.filter((other) => other !== row);
    if (others.length < minOthers) continue;
    let total = 0;
    let known = true;
    for (const type of row.parts.keys()) {
      const values = others.filter((other) => other.parts.has(type)).map((other) => other.parts.get(type));
      if (values.length < minOthers) known = false;
      else total += mean(values);
    }
    if (!known || !(total > 0)) continue;
    direct.push(Math.abs(Math.log(row.object.hours / mean(others.map((other) => other.object.hours)))));
    assembled.push(Math.abs(Math.log(row.object.hours / total)));
  }
  const typical = (errors) => (errors.length ? Math.exp(quantile(errors, 0.5)) : NaN);
  return { n: direct.length, direct: typical(direct), assembled: typical(assembled) };
}

// Средние по классам без указанных объектов; класс меньше minClass заменяется общим средним.
function classMeans(objects, excluded, classOf, minClass) {
  const totals = new Map();
  let all = 0;
  let count = 0;
  for (const object of objects) {
    if (excluded.has(object.id)) continue;
    const key = classOf(object);
    const entry = totals.get(key) || { sum: 0, n: 0 };
    entry.sum += object.hours;
    entry.n += 1;
    totals.set(key, entry);
    all += object.hours;
    count += 1;
  }
  return (object) => {
    const entry = totals.get(classOf(object));
    if (entry && entry.n >= minClass) return entry.sum / entry.n;
    return count ? all / count : NaN;
  };
}

function packageScore(ratios) {
  const n = ratios.length;
  return {
    packages: n,
    miss: n ? Math.exp(quantile(ratios.map((ratio) => Math.abs(Math.log(ratio))), 0.5)) : NaN,
    within30: n ? ratios.filter((ratio) => Math.abs(ratio - 1) <= 0.3).length / n : NaN,
    low: n ? quantile(ratios, 0.1) : NaN,
    high: n ? quantile(ratios, 0.9) : NaN,
  };
}

// Случайные пакеты: size объектов наугад, прогноз суммы — по средним классов, посчитанным без них.
// Это оптимистичная граница: в настоящем пакете объекты похожи друг на друга, в случайном — нет.
export function randomPackages(objects, { size, rounds = 2000, seed = 20261204, classOf = (object) => object.type, minClass = MIN_CLASS } = {}) {
  if (objects.length < size + minClass) return packageScore([]);
  const random = mulberry32(seed);
  const ratios = [];
  for (let round = 0; round < rounds; round += 1) {
    const pool = [...objects];
    const picked = [];
    for (let i = 0; i < size; i += 1) picked.push(pool.splice(Math.floor(random() * pool.length), 1)[0]);
    const meanOf = classMeans(objects, new Set(picked.map((object) => object.id)), classOf, minClass);
    ratios.push(sum(picked.map((object) => object.hours)) / sum(picked.map(meanOf)));
  }
  return packageScore(ratios);
}

// Настоящие пакеты: группа объектов (тема, квартал) против прогноза по средним классов.
// honest: прогноз только по объектам, законченным до начала группы; иначе — по всем остальным объектам.
export function groupSums(objects, groupOf, { minSize = 5, honest = false, classOf = (object) => object.type, minClass = MIN_CLASS } = {}) {
  const groups = new Map();
  for (const object of objects) {
    const key = groupOf(object);
    if (key === null || key === undefined) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(object);
  }
  const rows = [];
  for (const members of groups.values()) {
    if (members.length < minSize) continue;
    const ids = new Set(members.map((object) => object.id));
    const begin = Math.min(...members.map((object) => object.start));
    const history = honest ? objects.filter((object) => !ids.has(object.id) && object.end < begin) : objects;
    if (honest && history.length < minClass) continue;
    const meanOf = classMeans(history, ids, classOf, minClass);
    const actual = sum(members.map((object) => object.hours));
    rows.push({ size: members.length, begin, actual, forecast: sum(members.map(meanOf)), ratio: actual / sum(members.map(meanOf)) });
  }
  return { rows: rows.sort((a, b) => a.begin - b.begin), ...packageScore(rows.map((row) => row.ratio)) };
}

// Якоря: первые законченные объекты группы предсказывают сумму тех её объектов, что начаты позже.
// Рядом — прогноз той же суммы по общей истории, известной к тому же моменту.
export function anchors(objects, groupOf, { first = 3, minRest = 3, classOf = (object) => object.type, minClass = MIN_CLASS } = {}) {
  const groups = new Map();
  for (const object of objects) {
    const key = groupOf(object);
    if (key === null || key === undefined) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(object);
  }
  const rows = [];
  for (const members of groups.values()) {
    const byEnd = [...members].sort((a, b) => a.end - b.end);
    if (byEnd.length < first + minRest) continue;
    const seeds = byEnd.slice(0, first);
    const moment = seeds.at(-1).end;
    const rest = members.filter((object) => object.start > moment);
    if (rest.length < minRest) continue;
    const history = objects.filter((object) => object.end <= moment);
    const meanOf = classMeans(history, new Set(), classOf, minClass);
    const actual = sum(rest.map((object) => object.hours));
    rows.push({
      rest: rest.length,
      byAnchors: actual / (mean(seeds.map((object) => object.hours)) * rest.length),
      byHistory: actual / sum(rest.map(meanOf)),
    });
  }
  const typical = (ratios) => (ratios.length ? Math.exp(quantile(ratios.map((ratio) => Math.abs(Math.log(ratio))), 0.5)) : NaN);
  return {
    groups: rows.length,
    objects: sum(rows.map((row) => row.rest)),
    byAnchors: typical(rows.map((row) => row.byAnchors)),
    byHistory: typical(rows.map((row) => row.byHistory)),
    worstByAnchors: rows.length ? Math.max(...rows.map((row) => Math.exp(Math.abs(Math.log(row.byAnchors))))) : NaN,
    worstByHistory: rows.length ? Math.max(...rows.map((row) => Math.exp(Math.abs(Math.log(row.byHistory))))) : NaN,
  };
}

// Полосы часов: сколько работ попало в каждый интервал и какая доля всех часов в нём лежит.
// edges — нижние границы полос; верхняя граница входит в полосу («60–80» — больше 60 и не больше 80).
export function hourBands(hours, edges) {
  const all = sum(hours);
  return edges.map((low, index) => {
    const high = edges[index + 1] ?? Infinity;
    const inside = hours.filter((value) => value > low && value <= high);
    return {
      low,
      high,
      count: inside.length,
      countShare: hours.length ? inside.length / hours.length : NaN,
      hoursShare: all ? sum(inside) / all : NaN,
    };
  });
}

// Сколько измерений выдерживает выборка: на сколько классов её делит набор признаков
// и какая доля карточек остаётся в классах не меньше minClass.
export function classCoverage(items, features, { minClass = MIN_CLASS } = {}) {
  const table = classTable(items, features, { minClass });
  const solid = table.filter((row) => row.n >= minClass);
  return { classes: table.length, solid: solid.length, coverage: items.length ? sum(solid.map((row) => row.n)) / items.length : NaN };
}
