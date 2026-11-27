// ТОЛЬКО ДЛЯ ПРОБЫ (шаг 2, часть A). Правило дня работы для /logwork и /logedit, которые ничего не
// сохраняют в MOP. В части C это правило переезжает в базу (день считается по часовому поясу
// человека), а эта копия удаляется: по правилам проекта логика живёт в базе и API, в боте её нет.
//
// День — настоящая дата календаря, не позже «сегодня». Без дня — сегодня. Вписать можно так:
// ГГГГ-ММ-ДД, ДД.ММ.ГГГГ или ДД.ММ (день и месяц — одна или две цифры).
// ДД.ММ без года — этот год; если такой день этого года ещё не наступил, а тот же день прошлого
// года был не раньше чем RECENT_PAST_DAYS назад (после Нового года вписывают конец декабря), —
// прошлый год; иначе это день в будущем.
// «Сегодня» передаётся снаружи: функции не смотрят на часы компьютера, кроме localToday.

export type WorkDateResult = { ok: true; date: string } | { ok: false; reason: 'format' | 'future' };

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DOTTED = /^(\d{1,2})\.(\d{1,2})(?:\.(\d{4}))?$/;
const DAY_MS = 24 * 60 * 60 * 1000;

export const RECENT_PAST_DAYS = 31;

function isoOf(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

export function isCalendarDate(text: string): boolean {
  const match = ISO_DATE.exec(text);
  if (!match) return false;
  return isoOf(Number(match[1]), Number(match[2]), Number(match[3])) === text;
}

function assertToday(today: string): void {
  if (!isCalendarDate(today)) throw new Error('today must be a calendar date YYYY-MM-DD');
}

// День на n дней позже (n < 0 — раньше).
export function addDays(iso: string, n: number): string {
  assertToday(iso);
  return new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

export function parseWorkDate(input: string | null | undefined, today: string): WorkDateResult {
  assertToday(today);
  const text = (input ?? '').trim();
  if (!text) return { ok: true, date: today };

  let date: string | null = null;
  if (ISO_DATE.test(text)) {
    date = isCalendarDate(text) ? text : null;
  } else {
    const dotted = DOTTED.exec(text);
    if (dotted) {
      const [day, month] = [Number(dotted[1]), Number(dotted[2])];
      const thisYear = Number(today.slice(0, 4));
      if (dotted[3] !== undefined) {
        date = isoOf(Number(dotted[3]), month, day);
      } else {
        date = isoOf(thisYear, month, day);
        const lastYear = isoOf(thisYear - 1, month, day);
        if (date !== null && date > today && lastYear !== null && daysBetween(lastYear, today) <= RECENT_PAST_DAYS) {
          date = lastYear;
        }
        // 29.02 в невисокосном году: прошлый год тоже может не подойти.
        if (date === null && lastYear !== null && daysBetween(lastYear, today) <= RECENT_PAST_DAYS) date = lastYear;
      }
    }
  }
  if (date === null) return { ok: false, reason: 'format' };
  // Строки одного формата ГГГГ-ММ-ДД сравниваются как даты.
  if (date > today) return { ok: false, reason: 'future' };
  return { ok: true, date };
}

// Сегодня и предыдущие дни, всего count, начиная с сегодня.
export function recentDays(today: string, count: number): string[] {
  assertToday(today);
  return Array.from({ length: count }, (_, i) => addDays(today, -i));
}

// Сегодняшняя дата в часовом поясе человека (имя пояса IANA из MOP). Неизвестный пояс — null.
export function todayInZone(timeZone: string, now: Date): string | null {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    const iso = `${part('year')}-${part('month')}-${part('day')}`;
    return isCalendarDate(iso) ? iso : null;
  } catch {
    return null;
  }
}

// Сегодняшняя дата по часам этого компьютера: запасной вариант, если MOP не назвал день человека.
export function localToday(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
