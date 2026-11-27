// ТОЛЬКО ДЛЯ ПРОБЫ (шаг 2, часть A). Как бот сужает подсказки по тому, что человек начал вписывать,
// и как укладывает подсказку в пределы Discord. В части C подсказки отдаёт база, а этот файл
// удаляется вместе с пробами.
//
// Пределы Discord для ответа на подсказку: не больше 25 вариантов, у варианта название от 1 до
// 100 символов и значение-строка до 100 символов. discord.js их не проверяет, поэтому проверяет бот.

export const CHOICE = { count: 25, name: 100, value: 100 } as const;

const words = (text: string) =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

// Каждое вписанное слово — начало какого-то слова подсказки (порядок не важен).
// «26» находит «Thu 26 Nov», «nov» — все дни ноября, «yest» — «Yesterday», «fix lod» — запись с
// комментарием «fixed the lod00».
export function matchesTyped(haystack: string, typed: string): boolean {
  const wanted = words(typed);
  if (wanted.length === 0) return true;
  const have = words(haystack);
  return wanted.every((w) => have.some((h) => h.startsWith(w)));
}

// Пробелы и переводы строк — одним пробелом.
export function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

// Обрезает текст по границе слова с «…» в конце так, чтобы в нём было не больше max символов и
// по кодовым точкам, и по единицам UTF-16 (как бы Discord ни считал, предел не будет превышен), и
// чтобы эмодзи не разрезалось пополам. Пустой текст остаётся пустым.
export function clip(text: string, max: number): string {
  const line = oneLine(text);
  if (line.length <= max) return line;
  const chars = [...line];
  while (chars.length > 0 && chars.join('').length > max - 1) chars.pop();
  const cut = chars.join('');
  const atWord = cut.replace(/\s+\S*$/, '');
  return `${atWord.length >= cut.length / 2 ? atWord : cut}…`;
}
