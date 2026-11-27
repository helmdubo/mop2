// ТОЛЬКО ДЛЯ ПРОБЫ (шаг 2, часть A). Подсказки для /logwork (день работы) и /logedit (своя
// запись): какие варианты предлагаются, в каком порядке, как называются и как сужаются по
// вписанному. Подписи — из словаря. В части C подсказки отдаёт база, а этот файл удаляется.

import { dateLocale, t } from '../i18n/index.js';
import { addDays, parseWorkDate, recentDays } from './date.js';
import type { Entry } from './entries.js';
import { CHOICE, clip, matchesTyped } from './suggest.js';
import { splitMinutes } from './time.js';

export type Choice = { name: string; value: string };

// Сколько дней подсказывается: сегодня и ещё 13 дней назад.
export const DAYS_SUGGESTED = 14;

const dayFormat = new Intl.DateTimeFormat(dateLocale, {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

// «Fri 27 Nov» для 2026-11-27. День календаря, а не момент времени: часовой пояс здесь не нужен.
// Порядок и разделители задаются здесь, а не данными Intl, которые разнятся между версиями Node.
export function dayName(iso: string): string {
  const parts = dayFormat.formatToParts(new Date(`${iso}T00:00:00Z`));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('weekday')} ${part('day')} ${part('month')}`;
}

export function dayLabel(iso: string, today: string): string {
  const day = dayName(iso);
  if (iso === today) return t('logwork.day.today', { day });
  if (iso === addDays(today, -1)) return t('logwork.day.yesterday', { day });
  return day;
}

// Вписанная дата, которую бот может прочитать, — единственная подсказка. Иначе сегодня и прошлые
// дни, последние первыми, суженные по вписанному: по числу, месяцу, дню недели, «today»,
// «yesterday». Год и месяц числом в сужении не участвуют: иначе «1» находило бы все дни ноября.
export function dayChoices(today: string, typed: string): Choice[] {
  const text = typed.trim();
  if (text) {
    const parsed = parseWorkDate(text, today);
    if (parsed.ok) return [{ name: dayLabel(parsed.date, today), value: parsed.date }];
  }
  return recentDays(today, DAYS_SUGGESTED)
    .map((iso) => ({ name: dayLabel(iso, today), value: iso }))
    .filter((choice) => matchesTyped(choice.name, text))
    .slice(0, CHOICE.count);
}

export function shortDuration(minutes: number): string {
  const { h, m } = splitMinutes(minutes);
  if (h && m) return t('duration.short.hm', { h, m });
  return h ? t('duration.short.h', { h }) : t('duration.short.m', { m });
}

// «Thu 26 Nov · 3h 30m · first words of the comment», не длиннее предела Discord.
export function entryLabel(entry: Pick<Entry, 'date' | 'minutes' | 'comment'>): string {
  const values = { day: dayName(entry.date), duration: shortDuration(entry.minutes) };
  const room = CHOICE.name - t('logedit.choice', { ...values, comment: '' }).length;
  return t('logedit.choice', { ...values, comment: clip(entry.comment, room) });
}

// Свои записи, которые можно править, в том порядке, в каком их отдало хранилище (последние
// сделанные первыми), суженные по дню, времени или словам комментария.
export function entryChoices(entries: readonly Entry[], typed: string): Choice[] {
  const haystack = (entry: Entry) =>
    `${dayName(entry.date)} ${shortDuration(entry.minutes)} ${entry.comment}`;
  return entries
    .filter((entry) => !entry.voided)
    .filter((entry) => matchesTyped(haystack(entry), typed))
    .slice(0, CHOICE.count)
    .map((entry) => ({ name: entryLabel(entry), value: entry.id }));
}
