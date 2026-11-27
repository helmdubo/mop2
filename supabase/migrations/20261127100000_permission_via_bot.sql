-- Шаг 2, часть B, подготовка: какие действия из матрицы прав работают через бота Discord.
--
-- До этой миграции флаг role.bot_allowed открывал через бота ВСЕ права роли: включи его у PM —
-- и PM из Discord менял бы справочники и проекты. По брифу («Discord и роли») PM в Discord только
-- ставит «On hold», убирает в архив и отмечает приёмку клиентом.
--
-- Поэтому у каждого действия матрицы теперь есть зашитый флаг permission.via_bot: работает ли это
-- действие, когда запрос идёт через учётную запись бота. Founder его не меняет (права на запись нет):
-- галочками он включает действие для роли, а канал задан правилами продукта. Через веб всё как раньше.
--   * edit_dictionaries и manage_projects — только веб (via_bot = false).
--   * Действия карточек добавляет следующая миграция (20261127100100_cards.sql) со своими флагами.
--
-- После этого включается работа PM через бота (role.bot_allowed): видит он через бота то же, что в
-- вебе, а меняет только то, что разрешают действия с via_bot. Все права PM на запись идут через
-- private.can(): зашитых прав на запись у PM нет (люди, ячейки, роли, галочки — только Founder).

alter table public.permission add column via_bot boolean not null default false;

comment on column public.permission.via_bot is
  'Whether the action works for requests through the Discord bot account. Hard-wired by migrations, not a checkbox.';

-- Включено ли действие хотя бы для одной действующей роли текущего человека — и работает ли оно
-- в канале запроса: через бота только действия с via_bot. Прочее как в 20261126100000.
create or replace function private.can(p_permission_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from private.active_roles() a
    join public.role_permission rp on rp.role_key = a.role_key
    join public.permission p on p.key = rp.permission_key
    where rp.permission_key = p_permission_key
      and rp.enabled
      and (private.request_via() = 'web' or p.via_bot)
  )
$$;

-- PM действует из Discord с шага 2 (бриф редакции 124).
update public.role set bot_allowed = true where key = 'pm';

do $$
begin
  if exists (select 1 from public.permission where via_bot) then
    raise exception 'permission_via_bot_unexpected'
      using detail = 'No step-1 action may work through the bot';
  end if;
  if (select array_agg(key order by key) from public.role where bot_allowed)
     is distinct from array['artist', 'cell_lead', 'pm'] then
    raise exception 'permission_via_bot_roles'
      using detail = 'Expected exactly artist, cell_lead and pm to work through the bot';
  end if;
end
$$;
