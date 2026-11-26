// Тексты интерфейса и форматирование для людей. Язык задаётся здесь, в одном месте; переключателя
// в интерфейсе нет. Второй язык: файл словаря с типом Messages и строка в DICTIONARIES.
import { en } from './en';

export type MessageKey = keyof typeof en;
export type Messages = Record<MessageKey, string>;
export type Locale = 'en';

const DICTIONARIES: Record<Locale, Messages> = { en };

export const LOCALE: Locale = 'en';

const messages: Messages = DICTIONARIES[LOCALE];

export type Params = Record<string, string | number>;

function fill(template: string, params: Params | undefined): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (whole, name: string) =>
    Object.hasOwn(params, name) ? String(params[name]) : whole,
  );
}

// Текст по ключу; ключ проверяется типами.
export function t(key: MessageKey, params?: Params): string {
  return fill(messages[key], params);
}

export function isMessageKey(key: string): key is MessageKey {
  return Object.hasOwn(messages, key);
}

// Текст по ключу, который собран из кода базы: если такого ключа нет, показывается запасной текст.
export function tOr(key: string, fallback: string, params?: Params): string {
  return isMessageKey(key) ? t(key, params) : fallback;
}

// Ключи вида '<основа>.one' / '<основа>.other' для множественного числа.
type PluralBase = { [K in MessageKey]: K extends `${infer Base}.other` ? Base : never }[MessageKey];

const pluralRules = new Intl.PluralRules(LOCALE);
const numberFormat = new Intl.NumberFormat(LOCALE);

export function formatNumber(value: number): string {
  return numberFormat.format(value);
}

// Текст с числом: форма слова выбирается правилами языка ({count} подставляется сам).
export function tPlural(base: PluralBase, count: number, params?: Params): string {
  const key = `${base}.${pluralRules.select(count)}`;
  const chosen: MessageKey = isMessageKey(key) ? key : (`${base}.other` as MessageKey);
  return t(chosen, { count: formatNumber(count), ...params });
}

// Дата без времени 'ГГГГ-ММ-ДД'. Считается в UTC, чтобы часовой пояс браузера не сдвинул день.
const dateFormat = new Intl.DateTimeFormat(LOCALE, { dateStyle: 'medium', timeZone: 'UTC' });

export function formatDate(value: string | null | undefined): string {
  if (!value) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return value;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (Number.isNaN(date.getTime())) return value;
  return dateFormat.format(date);
}

// Момент времени из базы — по местному времени браузера.
const dateTimeFormat = new Intl.DateTimeFormat(LOCALE, { dateStyle: 'medium', timeStyle: 'short' });

export function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return dateTimeFormat.format(date);
}

// Название страны по коду ISO; undefined — если браузер такого кода не знает.
let regionNames: Intl.DisplayNames | null | undefined;

export function regionName(code: string): string | undefined {
  if (regionNames === undefined) {
    try {
      regionNames = new Intl.DisplayNames([LOCALE], { type: 'region', fallback: 'none' });
    } catch {
      regionNames = null;
    }
  }
  if (!regionNames) return undefined;
  try {
    return regionNames.of(code) ?? undefined;
  } catch {
    return undefined;
  }
}

const collator = new Intl.Collator(LOCALE);

export function compareText(a: string, b: string): number {
  return collator.compare(a, b);
}
