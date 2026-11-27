// ТОЛЬКО ДЛЯ ПРОБЫ (шаг 2, часть A). Разбор времени для /logwork, который ничего не сохраняет.
// В части C это правило переезжает в базу, а эта копия удаляется: по правилам проекта логика
// живёт в базе и API, в боте её нет.
//
// Форматы: 1h 40m, 1h40m, 1h, 60m, 420m (регистр не важен, пробелы необязательны).
// С часами минуты — от 0 до 59 (1h 90m не принимается; 90m — принимается).
// Всего больше 0 и не больше 24 часов.

export type DurationResult =
  | { ok: true; minutes: number }
  | { ok: false; reason: 'format' | 'minutes_over_59' | 'zero' | 'too_long' };

export const MAX_MINUTES = 24 * 60;

// Цифр не больше четырёх: длинные строки цифр отвергаются как неверный формат, а не переполняются.
const PATTERN = /^(?:(\d{1,4})\s*h)?\s*(?:(\d{1,4})\s*m)?$/i;

export function parseDuration(input: string): DurationResult {
  const text = input.trim();
  const match = PATTERN.exec(text);
  if (!text || !match || (match[1] === undefined && match[2] === undefined)) {
    return { ok: false, reason: 'format' };
  }
  const hours = match[1] === undefined ? 0 : Number(match[1]);
  const mins = match[2] === undefined ? 0 : Number(match[2]);
  if (match[1] !== undefined && mins > 59) return { ok: false, reason: 'minutes_over_59' };
  const minutes = hours * 60 + mins;
  if (minutes === 0) return { ok: false, reason: 'zero' };
  if (minutes > MAX_MINUTES) return { ok: false, reason: 'too_long' };
  return { ok: true, minutes };
}

export function splitMinutes(minutes: number): { h: number; m: number } {
  return { h: Math.floor(minutes / 60), m: minutes % 60 };
}

// Время в том виде, в каком его вписывают (3h 30m, 2h, 45m): им заполняется форма правки, и
// parseDuration читает его обратно. От языка интерфейса не зависит.
export function formatDuration(minutes: number): string {
  const { h, m } = splitMinutes(minutes);
  if (h && m) return `${h}h ${m}m`;
  return h ? `${h}h` : `${m}m`;
}
