// Форма записей времени: что по ней видно о том, как их заполняли. Приём взят у тех, кто по форме
// распределений ищет «вбросы» на выборах: честные данные ложатся плавно, заполненные по правилу
// или задним числом дают пики и ровные цифры. Здесь только расчёты и рисование графиков в SVG:
// файлов модуль не читает. Запуск — tools/kaiten/rcf-report.mjs, команды forensics и local.
//
// Пик — это вопрос, а не обвинение. У каждого есть невинное объяснение: люди округляют, норма дня
// может быть правилом студии, запись задним числом — привычка. Выводов о людях модуль не делает.
import { quantile } from './rcf.mjs';

const DAY = 86400000;
const sum = (values) => values.reduce((a, b) => a + b, 0);
const dayOf = (log) => String(log.for_date).slice(0, 10);

// ---------- Размер одной записи ----------

export function entrySizes(logs) {
  const minutes = logs.map((log) => log.time_spent || 0).filter((value) => value > 0);
  const n = minutes.length;
  const share = (test) => (n ? minutes.filter(test).length / n : NaN);
  const counts = new Map();
  for (const value of minutes) counts.set(value, (counts.get(value) || 0) + 1);
  return {
    n,
    hour: share((value) => value % 60 === 0),
    half: share((value) => value % 30 === 0),
    quarter: share((value) => value % 15 === 0),
    five: share((value) => value % 5 === 0),
    top: [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([value, count]) => ({ minutes: value, share: count / n })),
    overDay: minutes.filter((value) => value > 600).length,
    overDayShare: n ? sum(minutes.filter((value) => value > 600)) / sum(minutes) : NaN,
  };
}

// ---------- День человека ----------

// Записи длиннее longEntry минут — это не день работы, а разовая сумма (отпуск одной записью):
// в дни человека они не идут, иначе один «день» окажется на 80 часов.
export function personDays(logs, { kindOf = () => 'работа', longEntry = 600 } = {}) {
  const days = new Map();
  for (const log of logs) {
    if (!(log.time_spent > 0) || log.time_spent > longEntry) continue;
    const key = `${log.user_id}|${dayOf(log)}`;
    if (!days.has(key)) days.set(key, { user: log.user_id, day: dayOf(log), minutes: 0, entries: 0, cards: new Set(), kinds: new Map(), largest: 0 });
    const entry = days.get(key);
    entry.minutes += log.time_spent;
    entry.entries += 1;
    entry.cards.add(log.card_id);
    entry.largest = Math.max(entry.largest, log.time_spent);
    const kind = kindOf(log);
    entry.kinds.set(kind, (entry.kinds.get(kind) || 0) + log.time_spent);
  }
  return [...days.values()];
}

// Норма дня — самая частая сумма за день. Она не задаётся заранее: её показывают сами данные.
export function daySummary(days) {
  const n = days.length;
  const counts = new Map();
  for (const day of days) counts.set(day.minutes, (counts.get(day.minutes) || 0) + 1);
  const [norm, atNorm] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] ?? [NaN, 0];
  const share = (test) => (n ? days.filter(test).length / n : NaN);
  const weekday = (day) => new Date(`${day.day}T00:00:00Z`).getUTCDay();
  return {
    n,
    norm,
    exact: n ? atNorm / n : NaN,
    near: share((day) => Math.abs(day.minutes - norm) <= 30),
    over: share((day) => day.minutes > norm + 30),
    under: share((day) => day.minutes < norm - 30),
    weekend: share((day) => [0, 6].includes(weekday(day))),
    oneEntry: share((day) => day.entries === 1),
    entries: quantile(days.map((day) => day.entries), 0.5),
    cards: quantile(days.map((day) => day.cards.size), 0.5),
  };
}

// ---------- Когда запись внесена ----------

// Задержка — сколько дней прошло от дня работы до момента, когда запись создана.
export function entryDelays(logs) {
  const delays = logs.filter((log) => log.created && log.for_date).map((log) => Math.floor((Date.parse(log.created) - Date.parse(dayOf(log))) / DAY));
  const n = delays.length;
  const share = (test) => (n ? delays.filter(test).length / n : NaN);
  return {
    n,
    sameDay: share((d) => d === 0),
    nextDay: share((d) => d === 1),
    week: share((d) => d >= 2 && d <= 7),
    month: share((d) => d >= 8 && d <= 30),
    later: share((d) => d > 30),
    before: share((d) => d < 0),
    median: quantile(delays, 0.5),
    p90: quantile(delays, 0.9),
  };
}

// Сеанс записи — записи одного человека, созданные подряд с промежутком не больше gapMinutes.
// Сеанс, который покрывает много разных дней работы, — это время, восстановленное по памяти.
export function entrySessions(logs, { gapMinutes = 30 } = {}) {
  const byUser = new Map();
  for (const log of logs) {
    if (!log.created || !(log.time_spent > 0)) continue;
    if (!byUser.has(log.user_id)) byUser.set(log.user_id, []);
    byUser.get(log.user_id).push(log);
  }
  const sessions = [];
  for (const [user, list] of byUser) {
    list.sort((a, b) => Date.parse(a.created) - Date.parse(b.created));
    let current = null;
    for (const log of list) {
      const moment = Date.parse(log.created);
      if (!current || moment - current.last > gapMinutes * 60000) {
        current = { user, start: moment, last: moment, minutes: 0, entries: 0, days: new Set(), logs: [] };
        sessions.push(current);
      }
      current.last = moment;
      current.minutes += log.time_spent;
      current.entries += 1;
      current.days.add(dayOf(log));
      current.logs.push(log);
    }
  }
  return sessions;
}

export function sessionSummary(sessions) {
  const total = sum(sessions.map((session) => session.minutes));
  const share = (test) => (total ? sum(sessions.filter(test).map((session) => session.minutes)) / total : NaN);
  return {
    sessions: sessions.length,
    oneDay: share((session) => session.days.size === 1),
    twoDays: share((session) => session.days.size === 2),
    fewDays: share((session) => session.days.size >= 3 && session.days.size <= 5),
    manyDays: share((session) => session.days.size >= 6),
    longest: sessions.length ? Math.max(...sessions.map((session) => session.days.size)) : 0,
  };
}

// Доля записей по дню недели, когда их вносили (0 — воскресенье).
export function creationWeekdays(logs) {
  const counts = Array(7).fill(0);
  for (const log of logs) if (log.created) counts[new Date(log.created).getUTCDay()] += 1;
  const total = sum(counts);
  return counts.map((count) => (total ? count / total : NaN));
}

// ---------- Повторы ----------

// Серия — один человек пишет на одну карточку одну и ту же сумму несколько рабочих дней подряд
// (разрыв до maxGapDays дней покрывает выходные). Длинная серия ровных дней — признак того, что
// время не замеряли, а проставляли.
export function repeatRuns(logs, { maxGapDays = 4 } = {}) {
  const byPair = new Map();
  for (const log of logs) {
    if (!(log.time_spent > 0)) continue;
    const key = `${log.user_id}|${log.card_id}`;
    if (!byPair.has(key)) byPair.set(key, new Map());
    const days = byPair.get(key);
    days.set(dayOf(log), (days.get(dayOf(log)) || 0) + log.time_spent);
  }
  const runs = [];
  for (const days of byPair.values()) {
    const sequence = [...days.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
    let length = 1;
    for (let i = 1; i <= sequence.length; i += 1) {
      const same = i < sequence.length && sequence[i][1] === sequence[i - 1][1]
        && (Date.parse(sequence[i][0]) - Date.parse(sequence[i - 1][0])) / DAY <= maxGapDays;
      if (same) length += 1;
      else {
        runs.push({ length, minutes: sequence[i - 1][1] });
        length = 1;
      }
    }
  }
  return runs;
}

export function runSummary(runs) {
  const total = sum(runs.map((run) => run.length * run.minutes));
  const share = (min) => (total ? sum(runs.filter((run) => run.length >= min).map((run) => run.length * run.minutes)) / total : NaN);
  return { from3: share(3), from5: share(5), from10: share(10), longest: runs.length ? Math.max(...runs.map((run) => run.length)) : 0 };
}

// ---------- Итоги ----------

// Доля значений, кратных шагу (с допуском на дробные часы).
export function multiplesShare(values, step) {
  if (!values.length) return NaN;
  return values.filter((value) => Math.abs(value / step - Math.round(value / step)) < 1e-9).length / values.length;
}

// Сколько горбов у распределения в логарифмической шкале. Сглаженная плотность, горб считается,
// если он заметен: не ниже prominence от самого высокого и отделён провалом.
export function humps(values, { bandwidth = 0.18, prominence = 0.08, steps = 120 } = {}) {
  const logs = values.filter((value) => value > 0).map((value) => Math.log10(value));
  if (logs.length < 10) return { count: NaN, peaks: [], density: [] };
  const low = Math.min(...logs) - 3 * bandwidth;
  const high = Math.max(...logs) + 3 * bandwidth;
  const density = Array.from({ length: steps }, (_, i) => {
    const x = low + ((high - low) * i) / (steps - 1);
    return { x, y: sum(logs.map((value) => Math.exp(-0.5 * ((x - value) / bandwidth) ** 2))) / logs.length };
  });
  const top = Math.max(...density.map((point) => point.y));
  // peaks — где стоят засчитанные горбы, в исходных единицах (часах).
  const peaks = [];
  let valley = Infinity;
  let lastPeak = null;
  for (let i = 1; i < density.length - 1; i += 1) {
    const y = density[i].y;
    valley = Math.min(valley, y);
    if (y > density[i - 1].y && y >= density[i + 1].y && y >= prominence * top) {
      if (lastPeak === null || (Math.min(lastPeak, y) - valley) >= prominence * top) {
        peaks.push(10 ** density[i].x);
        lastPeak = y;
        valley = y;
      } else if (y > lastPeak) {
        lastPeak = y;
        peaks[peaks.length - 1] = 10 ** density[i].x;
      }
    }
  }
  return { count: peaks.length, peaks, density };
}

// ---------- Человеко-месяцы: точки для картинки ----------

// Точка — один человек за один месяц: какая доля его дней закрыта ровно в норму и какая доля часов
// внесена сеансами, покрывающими три дня и больше. Имён в точке нет.
export function personMonths(days, sessions, { norm, minDays = 10 } = {}) {
  const late = new Map();
  const all = new Map();
  for (const session of sessions) {
    for (const log of session.logs) {
      const key = `${session.user}|${dayOf(log).slice(0, 7)}`;
      all.set(key, (all.get(key) || 0) + log.time_spent);
      if (session.days.size >= 3) late.set(key, (late.get(key) || 0) + log.time_spent);
    }
  }
  const months = new Map();
  for (const day of days) {
    const key = `${day.user}|${day.day.slice(0, 7)}`;
    if (!months.has(key)) months.set(key, { user: day.user, month: day.day.slice(0, 7), days: 0, exact: 0, minutes: 0 });
    const entry = months.get(key);
    entry.days += 1;
    entry.minutes += day.minutes;
    if (day.minutes === norm) entry.exact += 1;
  }
  return [...months.entries()].filter(([, entry]) => entry.days >= minDays).map(([key, entry]) => ({
    user: entry.user,
    month: entry.month,
    days: entry.days,
    hours: entry.minutes / 60,
    exactShare: entry.exact / entry.days,
    batchShare: all.get(key) ? (late.get(key) || 0) / all.get(key) : 0,
  }));
}

// ---------- Рисование: SVG без внешних библиотек ----------

// Текст для страницы: спецсимволы экранируются, десятичная точка в числах заменяется запятой.
const escape = (text) => String(text).replace(/(\d)\.(\d)/g, '$1,$2').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const round = (value) => Math.round(value * 10) / 10;

// Столбики. bars: [{ label, value, mark? }]; mark выделяет столбик цветом.
export function barChart(bars, { width = 760, height = 260, unit = '', format = (value) => round(value) } = {}) {
  const left = 46;
  const bottom = 46;
  const top = 14;
  const plotWidth = width - left - 10;
  const plotHeight = height - top - bottom;
  const max = Math.max(...bars.map((bar) => bar.value), 1e-9);
  const step = plotWidth / bars.length;
  const body = bars.map((bar, index) => {
    const barHeight = (bar.value / max) * plotHeight;
    const x = left + index * step + step * 0.12;
    const y = top + plotHeight - barHeight;
    const label = bars.length <= 26 || index % Math.ceil(bars.length / 26) === 0
      ? `<text x="${round(x + step * 0.38)}" y="${height - bottom + 16}" class="tick" text-anchor="middle">${escape(bar.label)}</text>` : '';
    const value = bar.value >= max * 0.04 && bars.length <= 16
      ? `<text x="${round(x + step * 0.38)}" y="${round(y - 4)}" class="value" text-anchor="middle">${escape(format(bar.value))}${escape(unit)}</text>` : '';
    return `<rect x="${round(x)}" y="${round(y)}" width="${round(step * 0.76)}" height="${round(barHeight)}" class="${bar.mark ? 'bar mark' : 'bar'}"><title>${escape(bar.label)}: ${escape(format(bar.value))}${escape(unit)}</title></rect>${label}${value}`;
  }).join('');
  return `<svg viewBox="0 0 ${width} ${height}" role="img"><line x1="${left}" y1="${top + plotHeight}" x2="${width - 10}" y2="${top + plotHeight}" class="axis"/><text x="${left - 6}" y="${top + 10}" class="tick" text-anchor="end">${escape(format(max))}${escape(unit)}</text><text x="${left - 6}" y="${top + plotHeight}" class="tick" text-anchor="end">0</text>${body}</svg>`;
}

// Точки. points: [{ x, y, size? }], оси от 0 до 1 показываются в процентах.
export function scatterChart(points, { width = 760, height = 420, xLabel = '', yLabel = '' } = {}) {
  const left = 60;
  const bottom = 50;
  const top = 14;
  const plotWidth = width - left - 16;
  const plotHeight = height - top - bottom;
  const px = (x) => left + x * plotWidth;
  const py = (y) => top + (1 - y) * plotHeight;
  const grid = [0, 0.25, 0.5, 0.75, 1].map((value) => (
    `<line x1="${px(value)}" y1="${top}" x2="${px(value)}" y2="${top + plotHeight}" class="grid"/>`
    + `<line x1="${left}" y1="${py(value)}" x2="${left + plotWidth}" y2="${py(value)}" class="grid"/>`
    + `<text x="${px(value)}" y="${top + plotHeight + 16}" class="tick" text-anchor="middle">${Math.round(value * 100)}%</text>`
    + `<text x="${left - 6}" y="${py(value) + 4}" class="tick" text-anchor="end">${Math.round(value * 100)}%</text>`
  )).join('');
  const dots = points.map((point) => `<circle cx="${round(px(point.x))}" cy="${round(py(point.y))}" r="${round(point.size ?? 4)}" class="dot"/>`).join('');
  return `<svg viewBox="0 0 ${width} ${height}" role="img">${grid}${dots}<text x="${left + plotWidth / 2}" y="${height - 8}" class="label" text-anchor="middle">${escape(xLabel)}</text><text x="14" y="${top + plotHeight / 2}" class="label" text-anchor="middle" transform="rotate(-90 14 ${top + plotHeight / 2})">${escape(yLabel)}</text></svg>`;
}

// Кривая плотности: для распределений в логарифмической шкале. ticks: [{ x, label }].
export function densityChart(density, ticks, { width = 760, height = 240 } = {}) {
  if (!density.length) return '';
  const left = 20;
  const bottom = 40;
  const top = 10;
  const plotWidth = width - left - 20;
  const plotHeight = height - top - bottom;
  const low = density[0].x;
  const high = density.at(-1).x;
  const max = Math.max(...density.map((point) => point.y));
  const px = (x) => left + ((x - low) / (high - low)) * plotWidth;
  const py = (y) => top + (1 - y / max) * plotHeight;
  const path = density.map((point, index) => `${index ? 'L' : 'M'}${round(px(point.x))},${round(py(point.y))}`).join(' ');
  const marks = ticks.filter((tick) => tick.x >= low && tick.x <= high).map((tick) => (
    `<line x1="${round(px(tick.x))}" y1="${top}" x2="${round(px(tick.x))}" y2="${top + plotHeight}" class="grid"/>`
    + `<text x="${round(px(tick.x))}" y="${top + plotHeight + 16}" class="tick" text-anchor="middle">${escape(tick.label)}</text>`
  )).join('');
  return `<svg viewBox="0 0 ${width} ${height}" role="img">${marks}<path d="${path} L${round(px(high))},${top + plotHeight} L${round(px(low))},${top + plotHeight} Z" class="area"/><path d="${path}" class="curve"/></svg>`;
}

// Страница целиком. sections: [{ title, lead, chart, notes: [строки] }], people: таблица только для локального файла.
export function page({ title, intro, sections, people = null }) {
  const style = `
    :root { color-scheme: light dark; --ink: #1f2933; --soft: #52606d; --bar: #7b8794; --mark: #c2410c; --line: #cbd2d9; --bg: #fbfaf7; --card: #ffffff; }
    @media (prefers-color-scheme: dark) { :root { --ink: #e4e7eb; --soft: #9aa5b1; --bar: #7b8794; --mark: #fb923c; --line: #3e4c59; --bg: #171a1d; --card: #1f2428; } }
    body { margin: 0; padding: 24px 16px 60px; background: var(--bg); color: var(--ink); font: 15px/1.5 "IBM Plex Mono", Consolas, "Courier New", monospace; }
    main { max-width: 860px; margin: 0 auto; }
    h1 { font-size: 22px; margin: 0 0 12px; } h2 { font-size: 17px; margin: 0 0 6px; }
    p { margin: 6px 0; } .lead { color: var(--soft); }
    section { background: var(--card); border: 1px solid var(--line); border-radius: 6px; padding: 16px 18px; margin: 18px 0; }
    svg { width: 100%; height: auto; display: block; margin: 10px 0 4px; }
    .bar { fill: var(--bar); } .bar.mark { fill: var(--mark); } .dot { fill: var(--mark); fill-opacity: 0.45; }
    .axis, .grid { stroke: var(--line); stroke-width: 1; } .curve { fill: none; stroke: var(--mark); stroke-width: 2; } .area { fill: var(--mark); fill-opacity: 0.12; }
    .tick { fill: var(--soft); font-size: 11px; } .value { fill: var(--ink); font-size: 11px; } .label { fill: var(--soft); font-size: 12px; }
    ul { margin: 8px 0 0; padding-left: 20px; } li { margin: 4px 0; }
    table { border-collapse: collapse; width: 100%; font-size: 13px; } th, td { border-bottom: 1px solid var(--line); padding: 5px 8px; text-align: right; } th:first-child, td:first-child { text-align: left; }
    .warn { border-left: 4px solid var(--mark); padding-left: 12px; }
  `;
  const block = (section) => `<section><h2>${escape(section.title)}</h2><p class="lead">${escape(section.lead)}</p>${section.chart}<ul>${section.notes.map((note) => `<li>${escape(note)}</li>`).join('')}</ul></section>`;
  const table = people ? `<section><h2>${escape(people.title)}</h2><p class="warn">${escape(people.warning)}</p><table><tr>${people.header.map((cell) => `<th>${escape(cell)}</th>`).join('')}</tr>${people.rows.map((row) => `<tr>${row.map((cell) => `<td>${escape(cell)}</td>`).join('')}</tr>`).join('')}</table></section>` : '';
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(title)}</title><style>${style}</style></head><body><main><h1>${escape(title)}</h1>${intro.map((line) => `<p>${escape(line)}</p>`).join('')}${sections.map(block).join('')}${table}</main></body></html>`;
}
