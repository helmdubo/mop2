// Чужой текст в публичном сообщении бота показывается как есть, без оформления: человек не должен
// суметь написать от имени бота жирным, заголовком, кодом, скрытой ссылкой или «упоминанием».
//
// Оформление снимает escapeMarkdown из discord.js (@discordjs/formatters) со всеми вариантами,
// включая выключенные по умолчанию (заголовки, списки); квадратные скобки скрытых ссылок
// экранируются здесь каждая. Упоминания
// (@everyone, @here, <@…>, <@&…>, <#…>) escapeMarkdown не трогает: в них после «@» и «#»
// вставляется невидимый пробел, и Discord больше не узнаёт их как упоминания. Уведомлений нет и
// так (allowed_mentions пуст), но и показываться как упоминание текст не должен.

import { escapeMarkdown } from 'discord.js';

const ZERO_WIDTH_SPACE = '​';

export function inertText(text: string, maxLength: number): string {
  // Одна строка: перевод строки дал бы начать свою цитату, заголовок или список.
  const oneLine = text.replace(/\s+/g, ' ').trim().slice(0, maxLength);
  const escaped = escapeMarkdown(oneLine, {
    bold: true,
    italic: true,
    underline: true,
    strikethrough: true,
    spoiler: true,
    codeBlock: true,
    codeBlockContent: true,
    inlineCode: true,
    inlineCodeContent: true,
    escape: true,
    heading: true,
    bulletedList: true,
    numberedList: true,
    // Своё экранирование ниже: maskedLink из discord.js ставит одну «\» перед всем отрезком от
    // первой «[» до последней «)», и вторая скрытая ссылка в той же строке остаётся живой.
    maskedLink: false,
  });
  return escaped
    .replace(/[[\]]/g, '\\$&')
    .replace(/^>/, '\\>')
    .replace(/@(everyone|here)/gi, `@${ZERO_WIDTH_SPACE}$1`)
    .replace(/<([@#])/g, `<${ZERO_WIDTH_SPACE}$1`);
}
