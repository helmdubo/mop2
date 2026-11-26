// Единственное место, где задаётся заголовок «от имени кого» (решения шага 1, «Бот от имени
// человека»). База находит человека по person_contact.discord_user_id и применяет его права через
// RLS. Если живая проверка шлюза покажет, что заголовок не доходит, механизм меняется здесь.
//
// Модуль ничего не импортирует, чтобы тест мог прочитать имя заголовка без клиента Supabase.

export const DISCORD_USER_HEADER = 'x-mop-discord-user-id';

type HeaderTarget<T> = { setHeader(name: string, value: string): T };

// Помечает один запрос PostgREST: setHeader из @supabase/postgrest-js меняет заголовки только
// этого запроса, а не всего клиента.
export function onBehalfOf<T>(request: HeaderTarget<T>, discordUserId: string): T {
  if (!/^\d{17,20}$/.test(discordUserId)) throw new Error('Discord user id must be 17 to 20 digits');
  return request.setHeader(DISCORD_USER_HEADER, discordUserId);
}
