import { en, type MessageKey, type Messages } from './en.js';

const messages: Messages = en;

// Язык названий дней недели и месяцев в подсказках («Fri 27 Nov»): их даёт встроенный Intl.
export const dateLocale = 'en-GB';

// Текст по ключу с подстановкой {name}. Подстановка без значения остаётся как есть.
export function t(key: MessageKey, values: Record<string, string | number> = {}): string {
  return messages[key].replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in values ? String(values[name]) : whole,
  );
}

// Подпись по ключу, которого может не быть в словаре (например, роль из базы).
export function tOptional(key: string): string | undefined {
  return Object.hasOwn(messages, key) ? messages[key as MessageKey] : undefined;
}

export type { MessageKey };
