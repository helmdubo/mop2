// ТОЛЬКО ДЛЯ ПРОБЫ (шаг 2, часть A). Срок жизни ссылки на вложение Discord.
// Ссылка подписана, параметр ex — время окончания в секундах Unix, шестнадцатеричным числом.
// Саму ссылку бот никуда не печатает и не пишет в журнал.

export function parseCdnExpiry(url: string): Date | null {
  let ex: string | null;
  try {
    ex = new URL(url).searchParams.get('ex');
  } catch {
    return null;
  }
  if (!ex || !/^[0-9a-f]{1,12}$/i.test(ex)) return null;
  const seconds = Number.parseInt(ex, 16);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  return new Date(seconds * 1000);
}

// Вложение считается картинкой по типу содержимого, а если типа нет — по размерам.
export function isImageAttachment(att: { contentType: string | null; width: number | null }): boolean {
  if (att.contentType) return att.contentType.toLowerCase().startsWith('image/');
  return att.width !== null && att.width > 0;
}
