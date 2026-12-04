// Тесты разбора формы записей времени. Все данные выдуманы. Запуск: npm test
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  barChart, creationWeekdays, daySummary, densityChart, entryDelays, entrySessions, entrySizes, humps, multiplesShare, page,
  personDays, personMonths, repeatRuns, runSummary, scatterChart, sessionSummary,
} from './forensics.mjs';

let nextId = 1;
// Запись времени: человек, карточка, день работы, минуты и момент, когда запись внесена.
function log(user, card, day, minutes, created = `${day}T17:00:00.000Z`) {
  return { id: nextId++, user_id: user, card_id: card, for_date: day, time_spent: minutes, created, updated: created };
}

describe('entry sizes', () => {
  test('counts how many entries sit on round values', () => {
    const result = entrySizes([log(1, 1, '2026-03-02', 30), log(1, 1, '2026-03-02', 30), log(1, 2, '2026-03-02', 60), log(1, 2, '2026-03-03', 450), log(1, 2, '2026-03-04', 25)]);
    assert.equal(result.n, 5);
    assert.equal(result.five, 1);
    assert.equal(result.half, 0.8);
    assert.equal(result.hour, 0.2);
    assert.deepEqual(result.top[0], { minutes: 30, share: 0.4 });
  });

  test('reports entries longer than a working day separately', () => {
    const result = entrySizes([log(1, 1, '2026-03-02', 60), log(1, 9, '2026-03-02', 2400)]);
    assert.equal(result.overDay, 1);
    assert.ok(Math.abs(result.overDayShare - 2400 / 2460) < 1e-12);
  });
});

describe('person days', () => {
  const logs = [
    log(1, 10, '2026-03-02', 30), log(1, 11, '2026-03-02', 450),
    log(1, 10, '2026-03-03', 30), log(1, 11, '2026-03-03', 450),
    log(1, 11, '2026-03-04', 300),
    log(2, 11, '2026-03-02', 480),
    log(2, 12, '2026-03-07', 600),
    log(2, 99, '2026-03-03', 2400),
  ];
  const kindOf = (entry) => (entry.card_id === 10 ? 'внутреннее' : 'производство');
  const days = personDays(logs, { kindOf });

  test('sum a person\'s entries per day and skip lump entries', () => {
    assert.equal(days.length, 5, 'the 40-hour entry is not a day');
    const first = days.find((day) => day.user === 1 && day.day === '2026-03-02');
    assert.deepEqual([first.minutes, first.entries, first.cards.size, first.largest], [480, 2, 2, 450]);
    assert.equal(first.kinds.get('внутреннее'), 30);
    assert.equal(first.kinds.get('производство'), 450);
  });

  test('the norm is the most frequent daily sum, not a preset number', () => {
    const summary = daySummary(days);
    assert.equal(summary.norm, 480);
    assert.equal(summary.exact, 0.6);
    assert.equal(summary.over, 0.2);
    assert.equal(summary.under, 0.2);
    assert.equal(summary.weekend, 0.2, '2026-03-07 is a Saturday');
    assert.equal(summary.oneEntry, 0.6);
  });
});

describe('when entries are made', () => {
  test('delay is the number of days between the work day and the moment of entry', () => {
    const result = entryDelays([
      log(1, 1, '2026-03-02', 60, '2026-03-02T18:00:00.000Z'),
      log(1, 1, '2026-03-02', 60, '2026-03-03T09:00:00.000Z'),
      log(1, 1, '2026-03-02', 60, '2026-03-06T09:00:00.000Z'),
      log(1, 1, '2026-03-02', 60, '2026-04-20T09:00:00.000Z'),
    ]);
    assert.deepEqual([result.sameDay, result.nextDay, result.week, result.later], [0.25, 0.25, 0.25, 0.25]);
    assert.equal(result.before, 0);
  });

  test('a session is a run of entries made close together; it may cover many work days', () => {
    const logs = [
      log(1, 1, '2026-03-02', 480, '2026-03-02T17:00:00.000Z'),
      log(1, 1, '2026-03-03', 480, '2026-03-09T08:00:00.000Z'),
      log(1, 1, '2026-03-04', 480, '2026-03-09T08:05:00.000Z'),
      log(1, 1, '2026-03-05', 480, '2026-03-09T08:10:00.000Z'),
      log(2, 1, '2026-03-05', 480, '2026-03-09T08:10:00.000Z'),
    ];
    const sessions = entrySessions(logs);
    assert.equal(sessions.length, 3, 'another person is another session');
    assert.deepEqual(sessions.map((session) => session.days.size).sort(), [1, 1, 3]);
    const summary = sessionSummary(sessions);
    assert.equal(summary.oneDay, 0.4);
    assert.equal(summary.fewDays, 0.6);
    assert.equal(summary.longest, 3);
  });

  test('weekday shares follow the moment of entry', () => {
    const shares = creationWeekdays([
      log(1, 1, '2026-03-02', 60, '2026-03-02T10:00:00.000Z'),
      log(1, 1, '2026-03-03', 60, '2026-03-09T10:00:00.000Z'),
      log(1, 1, '2026-03-04', 60, '2026-03-04T10:00:00.000Z'),
      log(1, 1, '2026-03-05', 60, '2026-03-08T10:00:00.000Z'),
    ]);
    assert.equal(shares[1], 0.5, 'two entries were made on Mondays');
    assert.equal(shares[3], 0.25);
    assert.equal(shares[0], 0.25);
  });
});

describe('repeats', () => {
  test('a run is the same daily sum on one card by one person across working days', () => {
    const logs = [
      log(1, 5, '2026-03-05', 450), log(1, 5, '2026-03-06', 450),
      log(1, 5, '2026-03-09', 450), log(1, 5, '2026-03-10', 300),
      log(1, 5, '2026-03-10', 150), log(1, 5, '2026-03-11', 60),
      log(2, 5, '2026-03-11', 450),
    ];
    const runs = repeatRuns(logs).sort((a, b) => b.length - a.length);
    assert.deepEqual(runs[0], { length: 4, minutes: 450 }, 'the weekend does not break the run; two entries of one day add up');
    assert.equal(runs.length, 3);
    const summary = runSummary(runs);
    assert.ok(Math.abs(summary.from3 - 1800 / 2310) < 1e-12);
    assert.equal(summary.from5, 0);
    assert.equal(summary.longest, 4);
  });

  test('a long gap breaks the run', () => {
    const runs = repeatRuns([log(1, 5, '2026-03-02', 450), log(1, 5, '2026-03-12', 450)]);
    assert.deepEqual(runs.map((run) => run.length), [1, 1]);
  });
});

describe('totals', () => {
  test('multiplesShare finds values on a round step', () => {
    assert.equal(multiplesShare([7.5, 15, 8, 10], 7.5), 0.5);
    assert.equal(multiplesShare([7.5, 15, 8, 10], 8), 0.25);
    assert.ok(Number.isNaN(multiplesShare([], 8)));
  });

  test('humps counts one hill for one cluster and two for two clusters far apart', () => {
    const around = (centre, count) => Array.from({ length: count }, (_, i) => centre * (0.8 + (0.4 * i) / (count - 1)));
    const one = humps(around(20, 40));
    assert.equal(one.count, 1);
    assert.ok(one.peaks[0] > 15 && one.peaks[0] < 25);
    const two = humps([...around(5, 40), ...around(200, 40)]);
    assert.equal(two.count, 2);
    assert.ok(two.peaks[0] < 10 && two.peaks[1] > 100);
    assert.ok(Number.isNaN(humps([1, 2, 3]).count), 'too few values to draw a shape');
  });
});

describe('person months', () => {
  test('give the share of days at the norm and the share of hours entered in batches', () => {
    const logs = [];
    // Первый человек: 12 дней по 8 часов, всё внесено одним сеансом в конце.
    for (let day = 1; day <= 12; day += 1) logs.push(log(1, 5, `2026-03-${String(day).padStart(2, '0')}`, 480, `2026-03-13T09:${String(day).padStart(2, '0')}:00.000Z`));
    // Второй: 12 дней по 7 часов, каждый внесён в тот же день.
    for (let day = 1; day <= 12; day += 1) logs.push(log(2, 5, `2026-03-${String(day).padStart(2, '0')}`, 420));
    const months = personMonths(personDays(logs), entrySessions(logs), { norm: 480 });
    const first = months.find((month) => month.user === 1);
    const second = months.find((month) => month.user === 2);
    assert.deepEqual([first.days, first.exactShare, first.batchShare, first.hours], [12, 1, 1, 96]);
    assert.deepEqual([second.exactShare, second.batchShare], [0, 0]);
    assert.equal(personMonths(personDays(logs.slice(0, 5)), entrySessions(logs.slice(0, 5)), { norm: 480 }).length, 0, 'months with few days are left out');
  });
});

describe('drawing', () => {
  test('charts are self-contained svg and escape text', () => {
    const bars = barChart([{ label: 'a<b', value: 2.5, mark: true }, { label: 'c', value: 1 }], { unit: '%' });
    assert.ok(bars.startsWith('<svg') && bars.endsWith('</svg>'));
    assert.ok(bars.includes('a&lt;b') && !bars.includes('a<b'));
    assert.ok(bars.includes('2,5%'), 'numbers in text use a decimal comma');
    assert.ok(!bars.includes('http'), 'nothing is loaded from outside');
    const dots = scatterChart([{ x: 0.5, y: 0.5 }], { xLabel: 'x', yLabel: 'y' });
    assert.equal((dots.match(/<circle/g) || []).length, 1);
    const curve = densityChart(humps(Array.from({ length: 20 }, (_, i) => 10 + i)).density, [{ x: 1, label: '10 ч' }]);
    assert.ok(curve.includes('<path'));
    assert.equal(densityChart([], []), '');
  });

  test('the page has the people table only when it is given', () => {
    const section = { title: 'Раздел', lead: 'Подпись', chart: '<svg></svg>', notes: ['Заметка 1.5'] };
    const bare = page({ title: 'Страница', intro: ['Вступление'], sections: [section] });
    assert.ok(bare.startsWith('<!doctype html>'));
    assert.ok(bare.includes('Заметка 1,5'));
    assert.ok(!bare.includes('<table>'));
    assert.ok(!/<script|<link|src=/.test(bare), 'no scripts and no external files');
    const full = page({ title: 'Страница', intro: [], sections: [section], people: { title: 'Люди', warning: 'Не рейтинг', header: ['кто', 'дней'], rows: [['Выдуманный человек', 3]] } });
    assert.ok(full.includes('<table>') && full.includes('Выдуманный человек') && full.includes('Не рейтинг'));
  });
});
