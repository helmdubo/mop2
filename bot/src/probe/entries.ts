// ТОЛЬКО ДЛЯ ПРОБЫ (шаг 2, часть A). Записи времени пробы /logwork и /logedit живут только в памяти
// бота: у каждого человека не больше PER_PERSON записей, после перезапуска их нет. В MOP и на диск
// ничего не пишется, в журнал о записях не попадает ничего. В части C записи, их проверка, правка
// и отметка «аннулирована» живут в базе (time_entry, time_entry_revision), а этот файл удаляется.
//
// Чья запись — решает только автор взаимодействия (interaction.user.id), которого передаёт
// обработчик. Номер записи случайный и о владельце ничего не говорит: чужой номер не находится.

import { randomUUID } from 'node:crypto';
import { parseWorkDate } from './date.js';
import { cleanComment } from './forms.js';
import { parseDuration, type DurationResult } from './time.js';

export const PER_PERSON = 25;
// Предел людей в памяти, чтобы память бота не росла без конца; первым забывается тот, кто
// записывал давнее всех.
export const MAX_PEOPLE = 1000;

export type EntryValue = { minutes: number; date: string; comment: string };
export type Entry = Readonly<EntryValue & { id: string; ownerId: string; voided: boolean }>;

export type EntryStore = {
  add(ownerId: string, value: EntryValue): Entry;
  // Свои записи, последние сделанные — первыми.
  list(ownerId: string): Entry[];
  get(ownerId: string, id: string): Entry | undefined;
  update(ownerId: string, id: string, value: EntryValue): { before: Entry; after: Entry } | undefined;
  voidEntry(ownerId: string, id: string): Entry | undefined;
};

export function createEntryStore(opts: { perPerson?: number; maxPeople?: number; newId?: () => string } = {}): EntryStore {
  const perPerson = opts.perPerson ?? PER_PERSON;
  const maxPeople = opts.maxPeople ?? MAX_PEOPLE;
  const newId = opts.newId ?? randomUUID;
  // Порядок ключей Map — порядок, в котором люди записывали последний раз.
  const byOwner = new Map<string, Entry[]>();

  const own = (ownerId: string, id: string) => {
    const entries = byOwner.get(ownerId) ?? [];
    const index = entries.findIndex((e) => e.id === id && e.ownerId === ownerId);
    return { entries, index };
  };

  return {
    add(ownerId, value) {
      const entry: Entry = Object.freeze({ ...value, id: newId(), ownerId, voided: false });
      const entries = [entry, ...(byOwner.get(ownerId) ?? [])].slice(0, perPerson);
      byOwner.delete(ownerId);
      byOwner.set(ownerId, entries);
      while (byOwner.size > maxPeople) {
        const oldest = byOwner.keys().next().value;
        if (oldest === undefined) break;
        byOwner.delete(oldest);
      }
      return entry;
    },
    list(ownerId) {
      return [...(byOwner.get(ownerId) ?? [])];
    },
    get(ownerId, id) {
      const { entries, index } = own(ownerId, id);
      return index < 0 ? undefined : entries[index];
    },
    update(ownerId, id, value) {
      const { entries, index } = own(ownerId, id);
      const before = entries[index];
      if (!before || before.voided) return undefined;
      const after: Entry = Object.freeze({ ...before, ...value });
      entries[index] = after;
      return { before, after };
    },
    voidEntry(ownerId, id) {
      const { entries, index } = own(ownerId, id);
      const before = entries[index];
      if (!before || before.voided) return undefined;
      const after: Entry = Object.freeze({ ...before, voided: true });
      entries[index] = after;
      return after;
    },
  };
}

// Проверка того, что человек вписал в /logwork или в форму правки. Время и комментарий
// проверяются без «сегодня» (до вопроса в MOP), день — с ним.

export type EntryError = Extract<DurationResult, { ok: false }>['reason'] | 'comment_empty' | 'date_format' | 'date_future';

export type TimeAndComment = { ok: true; minutes: number; comment: string } | { ok: false; reason: EntryError };

export function checkTimeAndComment(time: string, comment: string): TimeAndComment {
  const duration = parseDuration(time);
  if (!duration.ok) return { ok: false, reason: duration.reason };
  const clean = cleanComment(comment);
  if (!clean) return { ok: false, reason: 'comment_empty' };
  return { ok: true, minutes: duration.minutes, comment: clean };
}

export type EntryCheck = { ok: true; value: EntryValue } | { ok: false; reason: EntryError };

export function checkEntry(input: { time: string; comment: string; date: string | null }, today: string): EntryCheck {
  const first = checkTimeAndComment(input.time, input.comment);
  if (!first.ok) return first;
  const day = parseWorkDate(input.date, today);
  if (!day.ok) return { ok: false, reason: day.reason === 'future' ? 'date_future' : 'date_format' };
  return { ok: true, value: { minutes: first.minutes, comment: first.comment, date: day.date } };
}

// Что поменялось: было → стало, только изменённые поля, в порядке время, день, комментарий.
export type EntryChange =
  | { field: 'minutes'; was: number; became: number }
  | { field: 'date'; was: string; became: string }
  | { field: 'comment'; was: string; became: string };

export function entryChanges(before: EntryValue, after: EntryValue): EntryChange[] {
  const changes: EntryChange[] = [];
  if (before.minutes !== after.minutes) changes.push({ field: 'minutes', was: before.minutes, became: after.minutes });
  if (before.date !== after.date) changes.push({ field: 'date', was: before.date, became: after.date });
  if (before.comment !== after.comment) changes.push({ field: 'comment', was: before.comment, became: after.comment });
  return changes;
}
