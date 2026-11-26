-- Привязывает тестовые учётные записи входа (почта и пароль) к тестовым людям MOP.
-- Только для mop-test и только для выдуманных почт в домене mop.example: настоящие люди
-- привязываются сами при первом входе через Google (см. private.link_google_login).
-- Запускается задачей GitHub «Тестовые данные mop-test» после tools/seed/test-users.mjs.

-- Привязываются только пять тестовых учётных записей с подтверждённой почтой: чужая регистрация
-- на другую почту в домене mop.example ни к кому не привяжется.
update public.person_contact pc
set user_id = u.id
from auth.users u
where lower(u.email) = lower(pc.email)
  and lower(pc.email) in (
    'founder@mop.example', 'pm@mop.example', 'teamlead@mop.example', 'celllead@mop.example', 'artist@mop.example'
  )
  and u.email_confirmed_at is not null
  and pc.user_id is distinct from u.id;

select pc.email, (pc.user_id is not null) as linked
from public.person_contact pc
where lower(pc.email) in (
  'founder@mop.example', 'pm@mop.example', 'teamlead@mop.example', 'celllead@mop.example', 'artist@mop.example'
)
order by pc.email;

-- Учётная запись бота Discord (заводит tools/seed/test-users.mjs, если задан секрет
-- MOP_TEST_BOT_PASSWORD). Бот — не человек: если его учётная запись оказалась привязана к человеку,
-- скрипт останавливается до записи в bot_account, иначе бот действовал бы ещё и как этот человек в вебе.
do $$
begin
  if exists (
    select 1
    from public.person_contact pc
    join auth.users u on u.id = pc.user_id
    where lower(u.email) = 'bot@mop.example'
  ) then
    raise exception 'bot_login_linked_to_person'
      using detail = 'The bot login account must not be linked to any person_contact.user_id.';
  end if;
end
$$;

-- Записывает учётную запись бота в bot_account, только если задача в этом запуске получила пароль
-- бота: она передаёт psql -v bot_enabled=1. По умолчанию выключено. Если учётной записи нет, не
-- добавляет ничего. Без пароля ничего и не удаляет: бот, записанный раньше, остаётся.
\if :{?bot_enabled}
\else
\set bot_enabled 0
\endif
\if :bot_enabled
insert into public.bot_account (user_id, name)
select u.id, 'Test bot'
from auth.users u
where lower(u.email) = 'bot@mop.example'
  and u.email_confirmed_at is not null
on conflict do nothing;
\endif

select exists (
  select 1
  from public.bot_account b
  join auth.users u on u.id = b.user_id
  where lower(u.email) = 'bot@mop.example'
) as bot_account_registered;
