// Тесты расчёта классов и проверки на истории. Все данные выдуманы. Запуск: npm test
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MIN_CLASS, REWORK_WORDS, anchors, backtest, bottomUp, buildItems, buildObjects, bundles, classCoverage, classTable, compare, groupSums, hourBands,
  inSample, leaveOneOut, objectSizeOracle, randomPackages, shareCheck, stageShares,
  personFactors, personStability, predict, quantile, score, siblingCalibre, spearman, typeResiduals, varianceShare,
} from './rcf.mjs';

const DAY = 86400000;
let nextId = 1;

// Строка выборки: завершённая стадия без подзадач. start и end — в днях от условного нуля.
function item(overrides = {}) {
  const { start = 0, end = start, ...rest } = overrides;
  return {
    id: nextId++, type: 'lod00', pipeline: 'MP asset', parentId: null, objectId: null, leaf: true, state: 3, hours: 10,
    complexity: 'Простая', tags: new Set(), lane: 1, board: 1, responsible: 1, performer: 1,
    performerShare: 1, performers: 1, estimate: null, returns: null, reworkShare: null,
    start: start * DAY, end: end * DAY, ...rest,
  };
}

// Повторяемые «случайные» часы с длинным правым хвостом.
function skewedHours(count, seed = 7) {
  let state = seed;
  const next = () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return (state + 1) / 2147483649;
  };
  return Array.from({ length: count }, () => Math.exp(2 + 1.2 * Math.sqrt(-2 * Math.log(next())) * Math.cos(2 * Math.PI * next())));
}

const TYPE_ONLY = { name: 'тип', levels: [['type'], []] };

describe('quantile', () => {
  test('interpolates between neighbours and ignores input order', () => {
    assert.equal(quantile([5, 1, 3, 2, 4], 0.5), 3);
    assert.ok(Math.abs(quantile([1, 2, 3, 4, 5], 0.8) - 4.2) < 1e-9);
    assert.equal(quantile([1, 2], 0.5), 1.5);
  });

  test('is NaN for an empty list', () => {
    assert.ok(Number.isNaN(quantile([], 0.5)));
  });
});

describe('buildItems', () => {
  const cardTypes = [{ id: 1, name: 'MP asset' }, { id: 2, name: 'lod00' }, { id: 3, name: 'Отпуск' }, { id: 4, name: 'Epic' }];
  const customProperties = [{ id: 500, name: 'Сложность', type: 'select' }];
  const propertyValues = { 500: [{ id: 1, value: 'Простая' }, { id: 2, value: 'Средняя' }] };
  const boards = [{ id: 9, columns: [{ id: 91, sort_order: 1, title: 'New' }, { id: 92, sort_order: 2, title: 'In review' }, { id: 93, sort_order: 3, title: 'Done' }] }];
  const tags = [{ id: 41, name: 'Interior' }, { id: 42, name: 'Refactoring' }, { id: 43, name: 'Made-up project' }, { id: 44, name: 'prop' }];
  const cards = [
    { id: 10, type_id: 1, state: 2, children_count: 2, time_spent_sum: 0, parents: [], members: [], title: 'Barrel, small 01' },
    {
      id: 11, type_id: 2, state: 3, children_count: 0, time_spent_sum: 600,
      parents: [{ id: 10, type_id: 1 }], members: [{ user_id: 7, type: 2 }, { user_id: 8, type: 1 }],
      properties: { id_500: [2] }, tag_ids: [44, 43, 41], lane_id: 5, board_id: 9, title: 'lod00',
      first_moved_to_in_progress_at: '2026-01-10T09:00:00.000Z', last_moved_to_done_at: '2026-03-01T09:00:00.000Z',
    },
    {
      id: 12, type_id: 2, state: 3, children_count: 0, time_spent_sum: 120, parents: [], members: [{ user_id: 7, type: 2 }],
      tag_ids: [42], title: '01 - Crate',
      first_moved_to_in_progress_at: '2026-02-01T09:00:00.000Z', last_moved_to_done_at: '2026-02-03T09:00:00.000Z',
    },
    { id: 13, type_id: 1, state: 3, children_count: 0, time_spent_sum: 300, parents: [{ id: 20, type_id: 4 }], members: [] },
  ];
  const timeLogs = [
    { card_id: 11, user_id: 7, time_spent: 200, for_date: '2026-01-05', comment: 'blockout' },
    { card_id: 11, user_id: 8, time_spent: 400, for_date: '2026-01-20', comment: 'fix after review' },
  ];
  const history = [
    { card_id: 11, column_id: 91, changed: '2026-01-01T00:00:00.000Z' },
    { card_id: 11, column_id: 92, changed: '2026-01-10T00:00:00.000Z' },
    { card_id: 11, column_id: 91, changed: '2026-01-12T00:00:00.000Z' },
    { card_id: 11, column_id: 93, changed: '2026-03-01T00:00:00.000Z' },
  ];
  const items = buildItems({ cards, cardTypes, customProperties, propertyValues, boards, tags, timeLogs, history });
  const byId = new Map(items.map((entry) => [entry.id, entry]));

  test('decodes type, pipeline and complexity', () => {
    const stage = byId.get(11);
    assert.equal(stage.type, 'lod00');
    assert.equal(stage.pipeline, 'MP asset');
    assert.equal(stage.parentId, 10);
    assert.equal(stage.objectId, 10);
    assert.equal(byId.get(13).parentId, 20, 'an epic is a parent');
    assert.equal(byId.get(13).objectId, null, 'but an epic is not an object');
    assert.equal(stage.complexity, 'Средняя');
    assert.equal(stage.hours, 10);
    assert.equal(byId.get(10).pipeline, 'MP asset');
    assert.equal(byId.get(12).pipeline, 'без объекта');
    assert.equal(byId.get(12).complexity, null);
  });

  test('takes dates and the performer from time logs, not from columns', () => {
    const stage = byId.get(11);
    assert.equal(stage.start, Date.parse('2026-01-05'));
    assert.equal(stage.end, Date.parse('2026-01-20'));
    assert.equal(stage.responsible, 7);
    assert.equal(stage.performer, 8);
    assert.equal(stage.performers, 2);
    assert.ok(Math.abs(stage.performerShare - 2 / 3) < 1e-9);
    assert.ok(Math.abs(stage.reworkShare - 2 / 3) < 1e-9);
  });

  test('falls back to column dates and the responsible person without time logs', () => {
    const lonely = byId.get(12);
    assert.equal(lonely.start, Date.parse('2026-02-01T09:00:00.000Z'));
    assert.equal(lonely.end, Date.parse('2026-02-03T09:00:00.000Z'));
    assert.equal(lonely.performer, 7);
  });

  test('counts moves back to an earlier column', () => {
    assert.equal(byId.get(11).returns, 1);
    assert.equal(byId.get(12).returns, 0);
  });

  test('reads the object kind, rework tag, series, epic and stage count', () => {
    const stage = byId.get(11);
    assert.equal(stage.kind, 'interior + prop', 'only generic kind words, in a fixed order; other tag names are ignored');
    assert.equal(stage.novelty, 'новый');
    assert.equal(stage.series, 'barrel', 'the first word of the object title');
    assert.equal(stage.variants, '1', 'no slash in the object title means one variant');
    assert.equal(stage.stages, '1–3');
    assert.equal(stage.epic, null);
    const lonely = byId.get(12);
    assert.deepEqual([lonely.kind, lonely.novelty, lonely.series, lonely.stages], [null, 'переработка', 'crate', null]);
    const whole = byId.get(13);
    assert.deepEqual([whole.epic, whole.stages, whole.novelty], [20, 'нет стадий', null]);
  });

  test('measures hours logged after the first move to a review column', () => {
    assert.ok(Math.abs(byId.get(11).afterReviewShare - 2 / 3) < 1e-9);
    assert.equal(byId.get(12).afterReviewShare, null, 'never in review');
  });

  test('inSample keeps finished leaf work cards with hours and dates', () => {
    assert.equal(inSample(byId.get(11)), true);
    assert.equal(inSample(byId.get(10)), false);
    assert.equal(inSample(item({ state: 2 })), false);
    assert.equal(inSample(item({ hours: 0 })), false);
    assert.equal(inSample(item({ type: 'Отпуск' })), false);
    assert.equal(inSample({ ...item(), end: null }), false);
  });

  test('recognises rework words in comments', () => {
    assert.ok(REWORK_WORDS.test('fix after review'));
    assert.ok(REWORK_WORDS.test('Правки по фидбеку'));
    assert.ok(!REWORK_WORDS.test('modeling roof'));
  });
});

describe('predict', () => {
  test('uses the class when it has enough cards and falls back otherwise', () => {
    const train = [
      ...Array.from({ length: MIN_CLASS }, () => item({ complexity: 'Простая', hours: 10 })),
      ...Array.from({ length: MIN_CLASS - 1 }, () => item({ complexity: 'Средняя', hours: 50 })),
    ];
    const model = { name: 'm', levels: [['type', 'complexity'], ['type'], []] };
    const simple = predict(train, item({ complexity: 'Простая' }), model);
    assert.deepEqual([simple.level, simple.n, simple.p50], [0, MIN_CLASS, 10]);
    const medium = predict(train, item({ complexity: 'Средняя' }), model);
    assert.equal(medium.level, 1);
    assert.equal(medium.n, 2 * MIN_CLASS - 1);
    const other = predict(train, item({ type: 'Destr' }), model);
    assert.equal(other.level, 2);
  });

  test('gives no forecast when even the coarsest class is too small', () => {
    const train = Array.from({ length: MIN_CLASS - 1 }, () => item());
    assert.equal(predict(train, item(), TYPE_ONLY), null);
  });

  test('a recent window keeps only the latest cards of the class', () => {
    const train = [
      ...Array.from({ length: 30 }, (_, i) => item({ hours: 100, start: i, end: i })),
      ...Array.from({ length: 20 }, (_, i) => item({ hours: 10, start: 100 + i, end: 100 + i })),
    ];
    assert.equal(predict(train, item({ start: 200 }), TYPE_ONLY).p50, 100);
    const recent = predict(train, item({ start: 200 }), { ...TYPE_ONLY, recent: 20 });
    assert.deepEqual([recent.p50, recent.n], [10, 20]);
  });
});

describe('backtest', () => {
  test('never uses a card that ended after the target started', () => {
    const history = Array.from({ length: 40 }, (_, i) => item({ hours: 10, start: i, end: i + 1 }));
    const target = item({ hours: 10, start: 200, end: 210 });
    // Начаты раньше цели, закончены позже неё: в прогноз цели попасть не должны.
    const future = Array.from({ length: 40 }, () => item({ hours: 1000, start: 150, end: 300 }));
    const sameDay = item({ hours: 1000, start: 190, end: 200 });
    const rows = backtest([...history, ...future, sameDay, target], [TYPE_ONLY]);
    const row = rows.find((entry) => entry.id === target.id);
    assert.equal(row.history, 40);
    assert.equal(row.predictions['тип'].p50, 10);
    assert.equal(row.predictions['тип'].p80, 10);
  });

  test('skips cards with too little history and tests every model on the same cards', () => {
    const items = Array.from({ length: 50 }, (_, i) => item({ hours: 5 + i, start: i * 2, end: i * 2 + 1, complexity: i % 2 ? 'Простая' : 'Средняя' }));
    const models = [TYPE_ONLY, { name: 'сложность', levels: [['type', 'complexity'], ['type'], []] }];
    const rows = backtest(items, models, { minHistory: 30 });
    assert.equal(rows.length, 20);
    assert.ok(rows.every((row) => row.history >= 30));
    assert.ok(rows.every((row) => row.predictions['тип'] && row.predictions['сложность']));
  });

  test('a frozen split trains before the date and tests only later cards', () => {
    const items = Array.from({ length: 60 }, (_, i) => item({ hours: i < 40 ? 10 : 30, start: i, end: i + 0.5 }));
    const rows = backtest(items, [TYPE_ONLY], { freezeAt: 40 * DAY });
    assert.equal(rows.length, 20);
    assert.ok(rows.every((row) => row.history === 40 && row.predictions['тип'].p50 === 10));
  });

  test('leave-one-out also learns from later cards, which is why it flatters', () => {
    // Две пачки: ранняя по 10 часов, поздняя по 100. Честная проверка поздние карточки предсказать не может.
    const items = [
      ...Array.from({ length: 40 }, (_, i) => item({ hours: 10, start: i, end: i + 0.5 })),
      ...Array.from({ length: 40 }, (_, i) => item({ hours: 100, start: 100 + i * 0.01, end: 200 })),
    ];
    const late = (rows) => rows.filter((row) => row.actual === 100);
    const honest = late(backtest(items, [TYPE_ONLY]));
    assert.equal(honest.length, 40);
    assert.ok(honest.every((row) => row.predictions['тип'].p50 === 10));
    const flattering = late(leaveOneOut(items, [TYPE_ONLY]));
    assert.equal(flattering.length, 40);
    assert.ok(flattering.every((row) => row.predictions['тип'].p80 === 100));
    assert.ok(score(flattering, 'тип').loss < score(honest, 'тип').loss);
  });

  test('ignores cards outside the sample', () => {
    const items = [
      ...Array.from({ length: 35 }, (_, i) => item({ start: i, end: i })),
      ...Array.from({ length: 35 }, (_, i) => item({ start: i, end: i, state: 2, hours: 999 })),
    ];
    const rows = backtest(items, [TYPE_ONLY]);
    assert.ok(rows.length > 0);
    assert.ok(rows.every((row) => row.predictions['тип'].p80 === 10));
  });
});

describe('person factors', () => {
  // Медиана класса — 20 часов: первый человек вдвое быстрее, второй вдвое медленнее, третий ровно в медиане.
  const train = [
    ...Array.from({ length: 10 }, () => item({ performer: 1, hours: 10 })),
    ...Array.from({ length: 10 }, () => item({ performer: 2, hours: 40 })),
    ...Array.from({ length: 11 }, () => item({ performer: 3, hours: 20 })),
    item({ performer: 4, hours: 60 }),
  ];

  test('are the usual ratio to the class median, shrunk towards one', () => {
    const exact = personFactors(train, TYPE_ONLY.levels, { shrink: 0 });
    assert.ok(Math.abs(exact.get(1).factor - 0.5) < 1e-9);
    assert.ok(Math.abs(exact.get(2).factor - 2) < 1e-9);
    assert.ok(Math.abs(exact.get(3).factor - 1) < 1e-9);
    assert.ok(Math.abs(exact.get(4).factor - 3) < 1e-9);
    const shrunk = personFactors(train, TYPE_ONLY.levels, { shrink: 5 });
    assert.ok(shrunk.get(1).factor > exact.get(1).factor && shrunk.get(1).factor < 1);
    assert.ok(shrunk.get(4).factor < 1.3, 'one card barely moves the factor');
    assert.equal(shrunk.get(1).n, 10);
  });

  test('scale the forecast for a known person and leave a stranger at one', () => {
    const model = { ...TYPE_ONLY, person: true };
    const slow = predict(train, item({ performer: 2 }), model);
    const fast = predict(train, item({ performer: 1 }), model);
    const stranger = predict(train, item({ performer: 99 }), model);
    assert.ok(fast.p50 < stranger.p50 && stranger.p50 < slow.p50);
  });

  test('stability compares the early and the late half of history', () => {
    // Трое: быстрый, средний и медленный. В первом наборе они такими и остаются, во втором быстрый и медленный меняются местами.
    const history = (flip) => {
      const items = [];
      for (let i = 0; i < 80; i += 1) {
        const late = flip && i >= 40;
        items.push(item({ performer: 1, hours: late ? 20 : 5, start: i, end: i }));
        items.push(item({ performer: 2, hours: 10, start: i, end: i }));
        items.push(item({ performer: 3, hours: late ? 5 : 20, start: i, end: i }));
      }
      return items;
    };
    const steady = personStability(history(false), TYPE_ONLY.levels);
    assert.equal(steady.people, 3);
    assert.ok(Math.abs(steady.correlation - 1) < 1e-9);
    assert.ok(Math.abs(steady.sameSide - 2 / 3) < 1e-9, 'the middle person sits exactly at one and is on neither side');
    assert.ok(Math.abs(steady.typicalShift - 1) < 1e-9);
    assert.equal(steady.range.people, 3);
    const flipped = personStability(history(true), TYPE_ONLY.levels);
    assert.ok(Math.abs(flipped.correlation + 1) < 1e-9);
    assert.equal(flipped.sameSide, 0);
    assert.ok(flipped.typicalShift > 2);
  });
});

describe('calibre', () => {
  const background = Array.from({ length: 10 }, () => item({ hours: 10, start: 0, end: 1 }));

  test('comes only from stages of the same object finished earlier', () => {
    const big = item({ objectId: 100, hours: 40, start: 1, end: 5 });
    const small = item({ objectId: 200, hours: 2, start: 1, end: 5 });
    const usual = item({ objectId: 300, hours: 10, start: 1, end: 5 });
    const late = item({ objectId: 400, hours: 40, start: 1, end: 50 });
    const train = [...background, big, small, usual, late];
    const targets = [
      item({ objectId: 100, type: 'lods/cls', start: 10 }),
      item({ objectId: 200, type: 'lods/cls', start: 10 }),
      item({ objectId: 300, type: 'lods/cls', start: 10 }),
      item({ objectId: 400, type: 'lods/cls', start: 10 }),
      item({ objectId: null, type: 'lods/cls', start: 10 }),
    ];
    const calibre = siblingCalibre(train, targets, { levels: [['type'], []] });
    assert.deepEqual(targets.map((target) => calibre.get(target.id)), ['L', 'S', 'M', 'нет', 'нет']);
  });

  test('buckets cut by actual hours flatter the backtest, which is why they are not allowed', () => {
    const hours = skewedHours(160);
    const items = hours.map((value, i) => item({ hours: value, start: i, end: i + 0.5 }));
    const cheat = { name: 'по факту', levels: [['type', 'size'], ['type'], []], derive: { size: 'oracle' } };
    const rows = backtest(items, [TYPE_ONLY, cheat]);
    assert.ok(score(rows, 'по факту').loss < 0.7 * score(rows, 'тип').loss);
    const verdict = compare(rows, 'по факту', 'тип');
    assert.ok(verdict.distinct && verdict.diff < 0);
  });

  test('the object-size ceiling gives every stage of an object the same label', () => {
    const items = [];
    for (let object = 1; object <= 8; object += 1) {
      for (let stage = 0; stage < 3; stage += 1) items.push(item({ objectId: object, hours: object * 10 }));
    }
    const labels = objectSizeOracle(items);
    for (let object = 1; object <= 8; object += 1) {
      const own = items.filter((entry) => entry.objectId === object).map((entry) => labels.get(entry.id));
      assert.equal(new Set(own).size, 1);
    }
    assert.equal(labels.get(items[0].id), 'S');
    assert.equal(labels.get(items.at(-1).id), 'XL');
  });
});

describe('objects', () => {
  // Объект: оболочка и стадии. Оболочка 1 — две стадии с часами и одна пустая; оболочка 2 — без стадий.
  const shell = item({ id: 9001, type: 'MP asset', hours: 5, performer: 1, start: 1, end: 2 });
  const stageA = item({ type: 'lod00', objectId: 9001, hours: 30, performer: 2, start: 3, end: 10 });
  const stageB = item({ type: 'lods/cls', objectId: 9001, hours: 15, performer: 2, start: 8, end: 20, state: 2 });
  const stageEmpty = item({ type: 'Destr', objectId: 9001, hours: 0, start: null, end: null });
  const whole = item({ id: 9002, type: 'Unique asset', hours: 40, start: 5, end: 6 });
  const nested = item({ id: 9003, type: 'Unique asset', objectId: 9002, hours: 10, start: 7, end: 8 });
  const objects = buildObjects([shell, stageA, stageB, stageEmpty, whole, nested, item({ type: 'lod00', hours: 99 })]);
  const first = objects.find((object) => object.id === 9001);
  const second = objects.find((object) => object.id === 9002);

  test('an object is a top-level shell with its stages; its hours are the shell plus the stages', () => {
    assert.equal(objects.length, 2, 'a shell nested in another object is that object\'s stage, a lone stage is not an object');
    assert.deepEqual([first.hours, first.shellHours, first.timedStages, first.emptyStages, first.openStages], [50, 5, 2, 1, 1]);
    assert.equal(first.performer, 2, 'the main performer is the one with most hours across the family');
    assert.deepEqual([first.start, first.end], [1 * DAY, 20 * DAY]);
    assert.equal(second.hours, 50);
    assert.equal(inSample(first), true, 'an object row fits the same sample rule as a card');
  });

  test('hours under a nested shell belong to the top-level object', () => {
    // Оболочка, в ней вложенная оболочка на 10 часов со своей стадией на 50 часов, и прямая стадия на 20.
    const top = item({ id: 9600, type: 'MP asset', hours: 0, start: 1, end: 2 });
    const inner = item({ id: 9601, type: 'MP asset', objectId: 9600, hours: 10, start: 1, end: 2 });
    const deep = item({ type: 'lod00', objectId: 9601, hours: 50, start: 2, end: 5 });
    const direct = item({ type: 'lods/cls', objectId: 9600, hours: 20, start: 1, end: 3 });
    const [object] = buildObjects([top, inner, deep, direct]);
    assert.equal(object.hours, 80);
    assert.equal(object.members.length, 3);
    assert.equal(object.end, 5 * DAY);
  });

  test('stage shares use only objects with time on two or more stages', () => {
    const shares = stageShares(objects);
    assert.deepEqual([...shares.keys()], ['lod00', 'lods/cls']);
    assert.equal(shares.get('lod00')[0].share, 0.6);
    assert.equal(shares.get('lods/cls')[0].share, 0.3);
  });

  test('shareCheck predicts a stage from the usual share and the known object total', () => {
    const many = [];
    for (let i = 0; i < 8; i += 1) {
      const id = 9100 + i;
      const size = 10 * (i + 1);
      many.push(item({ id, type: 'MP asset', hours: 0, start: i, end: i }));
      many.push(item({ type: 'lod00', objectId: id, hours: 0.75 * size, start: i, end: i }));
      many.push(item({ type: 'lods/cls', objectId: id, hours: 0.25 * size, start: i, end: i }));
    }
    const check = shareCheck(buildObjects(many));
    assert.equal(check.get('lod00').n, 8);
    assert.ok(Math.abs(check.get('lod00').miss - 1) < 1e-9, 'shares are identical, so the forecast is exact');
    assert.ok(Math.abs(check.get('lod00').byRest - 1) < 1e-9, 'the same holds when the stage is forecast from the rest of the object');
    assert.ok(check.get('lod00').byMedian > 1.5, 'the plain median of the stage ignores the object size and misses');
  });
});

describe('bottom-up against top-down', () => {
  // Объект из оболочки без часов и стадий: первая — 60% часов, вторая (если есть) — 40%.
  const family = (id, size, withSecond = true) => [
    item({ id, type: 'MP asset', hours: 0, start: 1, end: 2 }),
    item({ type: 'lod00', objectId: id, hours: 0.6 * size, start: 1, end: 2 }),
    ...(withSecond ? [item({ type: 'lods/cls', objectId: id, hours: 0.4 * size, start: 1, end: 2 })] : []),
  ];

  test('assembling an object from stage averages equals the direct average when every object has the same stages', () => {
    const objects = buildObjects([10, 20, 30, 40, 50, 60].flatMap((size, index) => family(9300 + index, size)));
    const result = bottomUp(objects);
    assert.equal(result.n, 6);
    assert.ok(Math.abs(result.direct - result.assembled) < 1e-9);
    assert.ok(result.direct > 1);
  });

  test('assembling helps when objects differ in which stages they have', () => {
    const objects = buildObjects([
      ...[9400, 9401, 9402, 9403].flatMap((id) => family(id, 100)),
      ...[9404, 9405, 9406, 9407].flatMap((id) => family(id, 100, false)),
    ]);
    const result = bottomUp(objects);
    assert.equal(result.n, 8);
    assert.ok(Math.abs(result.assembled - 1) < 1e-9, 'each object is exactly the sum of its stage averages');
    assert.ok(result.direct > 1.1, 'the direct average mixes objects with and without the second stage');
  });

  test('objects without enough neighbours are skipped', () => {
    assert.equal(bottomUp(buildObjects(family(9500, 10))).n, 0);
  });
});

describe('variants in the title', () => {
  test('counts slash-separated parts of the object title', () => {
    const cardTypes = [{ id: 1, name: 'MP asset' }, { id: 2, name: 'lod00' }];
    const cards = [
      { id: 1, type_id: 1, state: 3, children_count: 1, time_spent_sum: 0, parents: [], members: [], title: 'wall_a/_b/_c' },
      { id: 2, type_id: 2, state: 3, children_count: 0, time_spent_sum: 60, parents: [{ id: 1, type_id: 1 }], members: [], title: 'lod00' },
      { id: 3, type_id: 1, state: 3, children_count: 0, time_spent_sum: 60, parents: [], members: [], title: 'door_a/_b' },
    ];
    const items = buildItems({ cards, cardTypes, customProperties: [], propertyValues: {} });
    assert.deepEqual(items.map((entry) => entry.variants), ['3 и больше', '3 и больше', '2'], 'a stage takes the variants of its object');
  });
});

describe('packages of objects', () => {
  // 30 объектов одного типа: 15 по 10 часов (тема 1, ранние) и 15 по 100 часов (тема 2, поздние).
  const objects = [
    ...Array.from({ length: 15 }, (_, i) => item({ type: 'MP asset', hours: 10, lane: 1, start: i, end: i + 0.5 })),
    ...Array.from({ length: 15 }, (_, i) => item({ type: 'MP asset', hours: 100, lane: 2, start: 100 + i, end: 100.5 + i })),
  ];

  test('random packages average the mix and are repeatable', () => {
    const result = randomPackages(objects, { size: 10, rounds: 300 });
    assert.equal(result.packages, 300);
    assert.ok(result.miss < 1.6, 'a random mix of small and large lands near the average');
    assert.deepEqual(randomPackages(objects, { size: 10, rounds: 300 }), result);
    assert.equal(randomPackages(objects, { size: 28 }).packages, 0, 'too few objects left to forecast from');
  });

  test('a real package of similar objects misses by far more than a random one', () => {
    const byTheme = groupSums(objects, (object) => object.lane);
    assert.equal(byTheme.packages, 2);
    assert.deepEqual(byTheme.rows.map((row) => row.ratio), [0.1, 10], 'each theme is forecast from the other one');
    assert.ok(byTheme.miss > 5);
    const honest = groupSums(objects, (object) => object.lane, { honest: true });
    assert.equal(honest.packages, 1, 'the first theme has no history before it');
    assert.equal(honest.rows[0].ratio, 10);
  });

  test('anchors forecast the rest of a theme from its first finished objects', () => {
    const result = anchors(objects, (object) => object.lane, { first: 3 });
    assert.equal(result.groups, 2);
    assert.ok(Math.abs(result.byAnchors - 1) < 1e-9, 'within a theme all objects are alike');
    assert.equal(result.worstByHistory, 4, 'the general history, mostly small objects, misses the large theme four times over');
  });
});

describe('hourBands', () => {
  test('put each work into one band; the upper edge belongs to the band', () => {
    const bands = hourBands([8, 16, 30, 80, 81, 300], [0, 16, 40, 60, 80]);
    assert.deepEqual(bands.map((band) => band.count), [2, 1, 0, 1, 2], '16 is "up to 16", 80 is "60–80", 81 is "over 80"');
    assert.equal(bands.at(-1).high, Infinity);
    assert.ok(Math.abs(bands.at(-1).hoursShare - 381 / 515) < 1e-12);
    assert.ok(Math.abs(bands[0].countShare - 2 / 6) < 1e-12);
    assert.equal(bands.reduce((a, band) => a + band.count, 0), 6, 'nothing is lost and nothing is counted twice');
  });

  test('an empty list gives empty bands', () => {
    const bands = hourBands([], [0, 40]);
    assert.deepEqual(bands.map((band) => band.count), [0, 0]);
    assert.ok(Number.isNaN(bands[0].countShare));
  });
});

describe('classCoverage', () => {
  test('counts classes, classes of five or more, and the share of cards in them', () => {
    const items = [
      ...Array.from({ length: 6 }, () => item({ complexity: 'Простая' })),
      ...Array.from({ length: 3 }, () => item({ complexity: 'Средняя' })),
      item({ complexity: 'Сложная' }),
    ];
    assert.deepEqual(classCoverage(items, ['type']), { classes: 1, solid: 1, coverage: 1 });
    assert.deepEqual(classCoverage(items, ['type', 'complexity']), { classes: 3, solid: 1, coverage: 0.6 });
  });
});

describe('score and compare', () => {
  const rows = [5, 10, 15, 40].map((actual, i) => ({
    id: i, group: `g${i}`, start: 0, actual, predictions: { a: { p50: 10, p80: 20, mean: 15, level: 0 }, b: { p50: 10, p80: 20, mean: 15, level: 0 } },
  }));

  test('score counts hits against P50 and P80', () => {
    const result = score(rows, 'a', { levelsCount: 2 });
    assert.equal(result.n, 4);
    assert.equal(result.below50, 0.5);
    assert.equal(result.below80, 0.75);
    assert.equal(result.within30, 0.25);
    assert.equal(result.within50, 0.75);
    assert.equal(result.withinFactor, 0.5, 'only 10 and 15 are within 1.5 times of 10');
    assert.ok(Math.abs(result.missFactor - Math.sqrt(3)) < 1e-9);
    assert.equal(result.spread, 2);
    assert.deepEqual(result.levels, [1, 0]);
  });

  test('the loss is the pinball loss of P50 and P80 on the log scale', () => {
    // Факт 40 при P50 = 10 и P80 = 20: 0,5·ln(4) + 0,8·ln(2). Факт 5: 0,5·ln(2) + 0,2·ln(4).
    assert.ok(Math.abs(score([rows[3]], 'a').loss - (0.5 * Math.log(4) + 0.8 * Math.log(2))) < 1e-12);
    assert.ok(Math.abs(score([rows[0]], 'a').loss - (0.5 * Math.log(2) + 0.2 * Math.log(4))) < 1e-12);
  });

  test('compare sees no difference between identical forecasts and is repeatable', () => {
    const first = compare(rows, 'a', 'b');
    assert.equal(first.diff, 0);
    assert.equal(first.distinct, false);
    assert.deepEqual(compare(rows, 'a', 'b'), first);
  });

  test('compare can resample larger groups than single objects', () => {
    // Вариант лучше базы в трёх карточках из четырёх и намного хуже в четвёртой.
    const mixed = rows.map((row, i) => ({
      ...row,
      month: i < 2 ? 'first' : 'second',
      predictions: { a: i === 3 ? { p50: 1, p80: 2, mean: 1, level: 0 } : { p50: row.actual, p80: row.actual * 1.2, mean: row.actual, level: 0 }, b: row.predictions.b },
    }));
    const byCard = compare(mixed, 'a', 'b');
    const byMonth = compare(mixed, 'a', 'b', { groupOf: (row) => row.month });
    assert.equal(byCard.diff, byMonth.diff, 'the point estimate does not depend on grouping');
    assert.notEqual(byMonth.high - byMonth.low, byCard.high - byCard.low, 'the interval does');
    assert.deepEqual(compare([], 'a', 'b'), { diff: NaN, low: NaN, high: NaN, distinct: false });
  });

  test('a forecast closer to the facts gets a lower loss', () => {
    const better = rows.map((row) => ({ ...row, predictions: { a: { p50: row.actual, p80: row.actual * 1.5, mean: row.actual, level: 0 }, b: row.predictions.b } }));
    assert.ok(score(better, 'a').loss < score(better, 'b').loss);
    assert.ok(compare(better, 'a', 'b').diff < 0);
  });
});

describe('bundles', () => {
  test('the sum of medians falls short of the sum of facts when hours are skewed', () => {
    const rows = [10, 10, 100, 10, 10, 100].map((actual, i) => ({
      id: i, group: i < 3 ? 'first' : 'second', actual, predictions: { m: { p50: 10, p80: 50, mean: 40 } },
    }));
    const result = bundles(rows, 'm', (row) => row.group, { minSize: 3 });
    assert.equal(result.bundles, 2);
    assert.equal(result.cards, 6);
    assert.equal(result.actualToP50, 4);
    assert.equal(result.actualToMean, 1);
    assert.equal(result.belowP50, 0);
    assert.equal(result.belowP80, 1);
  });

  test('skips groups that are too small or have no key', () => {
    const rows = [1, 2, 3, 4].map((actual, i) => ({ id: i, group: i < 3 ? 'big' : null, actual, predictions: { m: { p50: 1, p80: 2, mean: 1 } } }));
    assert.equal(bundles(rows, 'm', (row) => row.group, { minSize: 3 }).bundles, 1);
    assert.equal(bundles(rows, 'm', (row) => row.group, { minSize: 4 }).bundles, 0);
  });
});

describe('classTable', () => {
  test('a class below the threshold is listed without statistics', () => {
    const items = [
      ...Array.from({ length: 6 }, (_, i) => item({ complexity: 'Простая', hours: 10 + i, performer: i < 5 ? 1 : 2 })),
      ...Array.from({ length: 3 }, () => item({ complexity: 'Сложная', hours: 80 })),
    ];
    const [large, small] = classTable(items, ['type', 'complexity']);
    assert.deepEqual([large.n, large.p50, large.people], [6, 12.5, 2]);
    assert.ok(Math.abs(large.topShare - 5 / 6) < 1e-9);
    assert.equal(small.n, 3);
    assert.equal(small.p50, undefined);
    assert.equal(small.p80, undefined);
  });
});

describe('spread', () => {
  test('spearman is 1 for the same order and -1 for the reverse', () => {
    assert.equal(spearman([1, 2, 3, 4], [10, 20, 30, 40]), 1);
    assert.equal(spearman([1, 2, 3, 4], [40, 30, 20, 10]), -1);
    assert.ok(Number.isNaN(spearman([1, 2], [2, 1])));
  });

  test('typeResiduals measures a card against the median of its type', () => {
    const items = [item({ hours: 5 }), item({ hours: 10 }), item({ hours: 20 }), item({ type: 'misc', hours: 3 })];
    const residual = typeResiduals(items);
    assert.ok(Math.abs(residual.get(items[0].id) - Math.log(0.5)) < 1e-9);
    assert.equal(residual.get(items[1].id), 0);
    assert.equal(residual.get(items[3].id), 0);
  });

  test('varianceShare is 1 when groups explain everything and 0 when they explain nothing', () => {
    const items = Array.from({ length: 12 }, (_, i) => ({ id: i, group: i % 3, noise: i % 2, value: (i % 3) * 10 }));
    assert.equal(varianceShare(items, (entry) => entry.value, (entry) => entry.group).share, 1);
    const flat = Array.from({ length: 12 }, (_, i) => ({ id: i, group: i % 2, value: [1, 1, 5, 5, 9, 9][Math.floor(i / 2)] }));
    assert.equal(varianceShare(flat, (entry) => entry.value, (entry) => entry.group).share, 0);
  });

  test('varianceShare gives the textbook intraclass correlation in between', () => {
    // Три группы по два значения: средние 2, 6, 10; внутри группы ±1.
    // Между группами 32, внутри 2: (32 − 2) / (32 + (2 − 1)·2) = 30 / 34.
    const items = [1, 3, 5, 7, 9, 11].map((value, i) => ({ id: i, group: Math.floor(i / 2), value }));
    assert.ok(Math.abs(varianceShare(items, (entry) => entry.value, (entry) => entry.group).share - 30 / 34) < 1e-12);
  });

  test('varianceShare is not computed when every group has one card', () => {
    const items = [1, 2, 3, 4].map((value, i) => ({ id: i, value }));
    assert.ok(Number.isNaN(varianceShare(items, (entry) => entry.value, (entry) => entry.id).share));
  });
});
