// Где бот работает: только на сервере DISCORD_GUILD_ID и только в каналах категории
// DISCORD_CATEGORY_ID. Для треда и поста форума категория — у родительского канала.
// Если что-то неизвестно (канала нет в кэше, родитель не найден), ответ — «нельзя».
//
// Функция чистая: на вход простые данные, без discord.js, чтобы её можно было проверить тестом.

export type ChannelPlace = {
  guildId: string | null;
  // Канал, где вызвана команда, — тред (в том числе пост форума).
  isThread: boolean;
  // У обычного канала — его категория; у треда — канал, в котором тред.
  parentId: string | null;
  // Только для треда: категория родительского канала.
  parentCategoryId: string | null;
};

export type Allowed = { guildId: string; categoryId: string };

export function categoryOf(place: ChannelPlace): string | null {
  return place.isThread ? place.parentCategoryId : place.parentId;
}

export function isAllowedPlace(place: ChannelPlace | null, allowed: Allowed): boolean {
  if (!place) return false;
  if (!place.guildId || place.guildId !== allowed.guildId) return false;
  const category = categoryOf(place);
  return category !== null && category === allowed.categoryId;
}
