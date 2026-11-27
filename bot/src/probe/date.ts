// ТОЛЬКО ДЛЯ ПРОБЫ (шаг 2, часть A). Правило дня работы для /logwork, который ничего не сохраняет.
// В части C это правило переезжает в базу (день считается по часовому поясу человека), а эта
// копия удаляется: по правилам проекта логика живёт в базе и API, в боте её нет.
//
// День — ГГГГ-ММ-ДД, настоящая дата календаря, не позже «сегодня». Без дня — сегодня.
// «Сегодня» передаётся снаружи: функция не смотрит на часы компьютера.

export type WorkDateResult = { ok: true; date: string } | { ok: false; reason: 'format' | 'future' };

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isCalendarDate(text: string): boolean {
  const match = ISO_DATE.exec(text);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function parseWorkDate(input: string | null | undefined, today: string): WorkDateResult {
  if (!isCalendarDate(today)) throw new Error('today must be a calendar date YYYY-MM-DD');
  const text = (input ?? '').trim();
  if (!text) return { ok: true, date: today };
  if (!isCalendarDate(text)) return { ok: false, reason: 'format' };
  // Строки одного формата ГГГГ-ММ-ДД сравниваются как даты.
  if (text > today) return { ok: false, reason: 'future' };
  return { ok: true, date: text };
}

// Сегодняшняя дата по часам этого компьютера: запасной вариант, если MOP не назвал день человека.
export function localToday(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
