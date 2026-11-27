-- Журнал изменений: пишется сам, видит только Founder, исправить или удалить нельзя никому.
begin;

create extension if not exists pgtap with schema extensions;

select plan(17);

create schema t;
grant usage on schema t to authenticated;
create function t.login(p_uid uuid, p_discord text default null)
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('request.headers',
    case when p_discord is null then '{}' else jsonb_build_object('x-mop-discord-user-id', p_discord)::text end,
    true);
  perform set_config('role', 'authenticated', true);
end
$$;
grant execute on function t.login(uuid, text) to authenticated;

insert into auth.users (id, email) values
  ('a1000000-0000-4000-8000-000000000001', 'founder@t.example'),
  ('a1000000-0000-4000-8000-000000000002', 'pm@t.example'),
  ('a1000000-0000-4000-8000-000000000003', 'lead@t.example'),
  ('a1000000-0000-4000-8000-000000000009', 'bot@t.example');

insert into public.cell (id, name) values ('c1000000-0000-4000-8000-000000000001', 'Журнал Альфа');

insert into public.person (id, display_name, country_code, timezone) values
  ('b1000000-0000-4000-8000-000000000001', 'Журнал Основатель', 'RU', 'Europe/Moscow'),
  ('b1000000-0000-4000-8000-000000000002', 'Журнал Менеджер', 'RU', 'Europe/Moscow'),
  ('b1000000-0000-4000-8000-000000000003', 'Журнал Лид', 'RU', 'Europe/Moscow');

insert into public.person_contact (person_id, email, discord_user_id, user_id) values
  ('b1000000-0000-4000-8000-000000000001', 'founder@t.example', null, 'a1000000-0000-4000-8000-000000000001'),
  ('b1000000-0000-4000-8000-000000000002', 'pm@t.example', null, 'a1000000-0000-4000-8000-000000000002'),
  ('b1000000-0000-4000-8000-000000000003', 'lead@t.example', '200000000000000003', 'a1000000-0000-4000-8000-000000000003');

insert into public.bot_account (user_id, name) values ('a1000000-0000-4000-8000-000000000009', 'Журнал бот');

insert into public.role_assignment (person_id, role_key, cell_id, valid_from) values
  ('b1000000-0000-4000-8000-000000000001', 'founder', null, '2026-01-01'),
  ('b1000000-0000-4000-8000-000000000002', 'pm', null, '2026-01-01'),
  ('b1000000-0000-4000-8000-000000000003', 'cell_lead', 'c1000000-0000-4000-8000-000000000001', '2026-01-01');

select is(
  (select via from public.change_log
   where table_name = 'cell' and row_key ->> 'id' = 'c1000000-0000-4000-8000-000000000001' and action = 'insert'),
  'system', 'изменение без входа (миграция, загрузка данных) записано как системное');

-- Founder в вебе.
select t.login('a1000000-0000-4000-8000-000000000001');
insert into public.cell (id, name) values ('c1000000-0000-4000-8000-000000000002', 'Журнал Бета');
update public.cell set name = 'Журнал Бета 2' where id = 'c1000000-0000-4000-8000-000000000002';
update public.cell set name = 'Журнал Бета 2' where id = 'c1000000-0000-4000-8000-000000000002';
update public.role_permission set enabled = true where role_key = 'cell_lead' and permission_key = 'manage_projects';
reset role;

select is(
  (select actor_person_id from public.change_log
   where table_name = 'cell' and row_key ->> 'id' = 'c1000000-0000-4000-8000-000000000002' and action = 'insert'),
  'b1000000-0000-4000-8000-000000000001'::uuid, 'в журнале видно, кто завёл ячейку');
select is(
  (select via from public.change_log
   where table_name = 'cell' and row_key ->> 'id' = 'c1000000-0000-4000-8000-000000000002' and action = 'insert'),
  'web', '… и что это сделано через веб');
select is(
  (select array[old_data ->> 'name', new_data ->> 'name'] from public.change_log
   where table_name = 'cell' and row_key ->> 'id' = 'c1000000-0000-4000-8000-000000000002' and action = 'update'),
  array['Журнал Бета', 'Журнал Бета 2'], 'в журнале видно, что было и что стало');
select is(
  (select count(*)::int from public.change_log
   where table_name = 'cell' and row_key ->> 'id' = 'c1000000-0000-4000-8000-000000000002' and action = 'update'),
  1, 'сохранение без изменений не пишет лишнюю запись');
select is(
  (select row_key from public.change_log
   where table_name = 'role_permission' and action = 'update'
     and row_key ->> 'role_key' = 'cell_lead' and row_key ->> 'permission_key' = 'manage_projects'),
  '{"role_key": "cell_lead", "permission_key": "manage_projects"}'::jsonb,
  'переключение галочки прав записано в журнал');

-- Лид ячейки через бота убирает в архив карточку своей ячейки. (Проект через бота с шага 2 не
-- завести даже с включённой галочкой: это действие только для веба, permission.via_bot.)
insert into public.project (id, name, kind) values ('e1000000-0000-4000-8000-000000000001', 'Журнал Проект', 'internal');
insert into public.lane (id, project_id, name)
  values ('e1000000-0000-4000-8000-000000000002', 'e1000000-0000-4000-8000-000000000001', 'Журнал Тема');
insert into public.card (id, project_id, lane_id, card_type_id, name, cell_id, status_id)
select 'f1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001',
  'e1000000-0000-4000-8000-000000000002', ct.id, 'Журнал карточка', 'c1000000-0000-4000-8000-000000000001', s.id
from public.card_type ct, public.status s
where ct.name = 'Task' and s.name = 'New';
select t.login('a1000000-0000-4000-8000-000000000009', '200000000000000003');
select public.card_archive('f1000000-0000-4000-8000-000000000001');
reset role;

select is(
  (select array[via, actor_person_id::text] from public.change_log
   where table_name = 'card' and row_key ->> 'id' = 'f1000000-0000-4000-8000-000000000001' and action = 'update'),
  array['bot', 'b1000000-0000-4000-8000-000000000003'],
  'действие через бота записано как бот от имени человека');

-- Кто видит журнал.
select t.login('a1000000-0000-4000-8000-000000000001');
select ok((select count(*) from public.change_log) > 0, 'Founder видит журнал');
select throws_ok(
  $$insert into public.change_log (via, table_name, row_key, action) values ('web', 'cell', '{}', 'insert')$$,
  '42501', null, 'даже Founder не может дописать запись в журнал руками');
select throws_ok($$update public.change_log set via = 'bot' where table_name = 'cell'$$,
  '42501', null, 'Founder не может исправить запись журнала');
select throws_ok($$delete from public.change_log where table_name = 'cell'$$,
  '42501', null, 'Founder не может удалить запись журнала');
reset role;

select t.login('a1000000-0000-4000-8000-000000000002');
select is((select count(*)::int from public.change_log), 0, 'PM журнал не видит');
reset role;

select t.login('a1000000-0000-4000-8000-000000000003');
select is((select count(*)::int from public.change_log), 0, 'Cell Lead журнал не видит');
reset role;

-- Даже владелец базы не правит журнал без снятия защиты.
select throws_ok($$update public.change_log set via = 'bot'$$, '42501', 'change_log_append_only',
  'исправить журнал прямым запросом нельзя');
select throws_ok($$delete from public.change_log$$, '42501', 'change_log_append_only',
  'удалить записи журнала прямым запросом нельзя');
select throws_ok($$truncate public.change_log$$, '42501', 'change_log_append_only',
  'очистить журнал нельзя');
select is(
  (select count(*)::int from information_schema.role_table_grants
   where table_schema = 'public' and table_name = 'change_log'
     and grantee in ('anon', 'authenticated') and privilege_type <> 'SELECT'),
  0, 'у пользователей API есть только чтение журнала');

select * from finish();
rollback;
