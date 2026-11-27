// ТОЛЬКО ДЛЯ ПРОБЫ (шаг 2, часть A). Правила команды /showing: какую картинку бот принимает,
// откуда её скачивает и сколько осталось жить ссылке. В части B решение о показах живёт в базе,
// а этот файл удаляется.
//
// Ссылки на вложения никуда не печатаются и не пишутся в журнал.

import { splitMinutes } from './time.js';

// Предел размера картинки: 8 МиБ. Бот без бустов сервера загружает файл до 10 МиБ; запас — на
// случай, если Discord посчитает размер иначе.
export const SHOWING_MAX_BYTES = 8 * 1024 * 1024;

// Сколько ждать скачивания картинки с Discord.
export const SHOWING_DOWNLOAD_TIMEOUT_MS = 15_000;

// Типы картинок, которые Discord показывает прямо в сообщении. Имя файла у копии бота — своё,
// по типу, а не то, что прислал человек.
const IMAGE_TYPES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
};

export type ShowingAttachment = { contentType: string | null; size: number };

export type ShowingCheck = { ok: true; fileName: string } | { ok: false; reason: 'not_image' | 'too_large' };

export function checkShowingAttachment(att: ShowingAttachment): ShowingCheck {
  const type = att.contentType?.split(';')[0]?.trim().toLowerCase() ?? '';
  const ext = IMAGE_TYPES[type];
  if (!ext) return { ok: false, reason: 'not_image' };
  if (!Number.isFinite(att.size) || att.size <= 0 || att.size > SHOWING_MAX_BYTES) {
    return { ok: false, reason: 'too_large' };
  }
  return { ok: true, fileName: `showing.${ext}` };
}

// Бот скачивает картинку только с серверов вложений Discord и только по https.
const DISCORD_CDN_HOSTS = new Set(['cdn.discordapp.com', 'media.discordapp.net']);

export function isDiscordCdnUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && DISCORD_CDN_HOSTS.has(parsed.hostname);
  } catch {
    return false;
  }
}

export function timeLeft(until: Date, now: Date): { h: number; m: number } {
  return splitMinutes(Math.max(0, Math.round((until.getTime() - now.getTime()) / 60000)));
}
