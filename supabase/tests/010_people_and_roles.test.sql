-- Люди, ячейки, роли с датами, права-галочки и определение того, кто делает запрос.
-- Каждая проверка прав идёт под конкретной ролью: что разрешено и что запрещено.
-- Тест строит свои выдуманные данные и не зависит от файла сидов (в CI он тоже загружен).
begin;

create extension if not exists pgtap with schema extensions;

select plan(50);

-- Вход под учётной записью: как это делает API (утверждения JWT и заголовки запроса).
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

-- ---------------------------------------------------------------------------------------------
-- Выдуманные данные
-- ---------------------------------------------------------------------------------------------

insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-000000000001', 'founder@t.example'),
  ('a0000000-0000-4000-8000-000000000002', 'pm@t.example'),
  ('a0000000-0000-4000-8000-000000000003', 'artist@t.example'),
  ('a0000000-0000-4000-8000-000000000004', 'stranger@t.example'),
  ('a0000000-0000-4000-8000-000000000005', 'expired@t.example'),
  ('a0000000-0000-4000-8000-000000000006', 'future@t.example'),
  ('a0000000-0000-4000-8000-000000000007', 'former@t.example'),
  ('a0000000-0000-4000-8000-000000000008', 'lead@t.example'),
  ('a0000000-0000-4000-8000-000000000009', 'bot@t.example'),
  ('a0000000-0000-4000-8000-000000000010', 'east@t.example'),
  ('a0000000-0000-4000-8000-000000000011', 'west@t.example');

insert into public.cell (id, name) values
  ('c0000000-0000-4000-8000-000000000001', 'Тест Альфа'),
  ('c0000000-0000-4000-8000-000000000002', 'Тест Бета');

insert into public.person (id, display_name, status, country_code, timezone) values
  ('b0000000-0000-4000-8000-000000000001', 'Тест Основатель', 'employee', 'RU', 'Europe/Moscow'),
  ('b0000000-0000-4000-8000-000000000002', 'Тест Менеджер',   'employee', 'RU', 'Europe/Moscow'),
  ('b0000000-0000-4000-8000-000000000003', 'Тест Художник',   'employee', 'GE', 'Asia/Tbilisi'),
  ('b0000000-0000-4000-8000-000000000005', 'Тест Ушедший PM', 'employee', 'RU', 'Europe/Moscow'),
  ('b0000000-0000-4000-8000-000000000006', 'Тест Будущий PM', 'employee', 'RU', 'Europe/Moscow'),
  ('b0000000-0000-4000-8000-000000000007', 'Тест Бывший',     'former',   'RU', 'Europe/Moscow'),
  ('b0000000-0000-4000-8000-000000000008', 'Тест Лид',        'employee', 'RS', 'Europe/Belgrade'),
  ('b0000000-0000-4000-8000-000000000010', 'Тест Восток',     'employee', 'KI', 'Pacific/Kiritimati'),
  ('b0000000-0000-4000-8000-000000000011', 'Тест Запад',      'employee', 'AS', 'Pacific/Pago_Pago');

insert into public.person_contact (person_id, email, discord_user_id, user_id) values
  ('b0000000-0000-4000-8000-000000000001', 'founder@t.example', '100000000000000001', 'a0000000-0000-4000-8000-000000000001'),
  ('b0000000-0000-4000-8000-000000000002', 'pm@t.example',      null,                 'a0000000-0000-4000-8000-000000000002'),
  ('b0000000-0000-4000-8000-000000000003', 'artist@t.example',  '100000000000000003', 'a0000000-0000-4000-8000-000000000003'),
  ('b0000000-0000-4000-8000-000000000005', 'expired@t.example', null,                 'a0000000-0000-4000-8000-000000000005'),
  ('b0000000-0000-4000-8000-000000000006', 'future@t.example',  null,                 'a0000000-0000-4000-8000-000000000006'),
  ('b0000000-0000-4000-8000-000000000007', 'former@t.example',  null,                 'a0000000-0000-4000-8000-000000000007'),
  ('b0000000-0000-4000-8000-000000000008', 'lead@t.example',    '100000000000000008', 'a0000000-0000-4000-8000-000000000008'),
  ('b0000000-0000-4000-8000-000000000010', 'east@t.example',    null,                 'a0000000-0000-4000-8000-000000000010'),
  ('b0000000-0000-4000-8000-000000000011', 'west@t.example',    null,                 'a0000000-0000-4000-8000-000000000011');

insert into public.bot_account (user_id, name) values ('a0000000-0000-4000-8000-000000000009', 'Тестовый бот');

insert into public.role_assignment (id, person_id, role_key, cell_id, valid_from, valid_to) values
  -- Founder: бессрочно.
  ('d0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'founder', null, '2026-01-01', null),
  -- PM: последний день роли — сегодня по Москве (граница включительно).
  ('d0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000002', 'pm', null, '2026-01-01',
    (now() at time zone 'Europe/Moscow')::date),
  ('d0000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000003', 'artist',
    'c0000000-0000-4000-8000-000000000001', '2026-01-01', null),
  -- Роль закончилась вчера.
  ('d0000000-0000-4000-8000-000000000005', 'b0000000-0000-4000-8000-000000000005', 'pm', null, '2026-01-01',
    (now() at time zone 'Europe/Moscow')::date - 1),
  -- Роль начнётся завтра.
  ('d0000000-0000-4000-8000-000000000006', 'b0000000-0000-4000-8000-000000000006', 'pm', null,
    (now() at time zone 'Europe/Moscow')::date + 1, null),
  -- Бывший сотрудник с незакрытой ролью: доступа всё равно нет.
  ('d0000000-0000-4000-8000-000000000007', 'b0000000-0000-4000-8000-000000000007', 'pm', null, '2026-01-01', null),
  ('d0000000-0000-4000-8000-000000000008', 'b0000000-0000-4000-8000-000000000008', 'cell_lead',
    'c0000000-0000-4000-8000-000000000001', '2026-01-01', null),
  -- Два человека в поясах с разницей больше суток; роль начинается «сегодня» по самому восточному поясу.
  ('d0000000-0000-4000-8000-000000000010', 'b0000000-0000-4000-8000-000000000010', 'pm', null,
    (now() at time zone 'Pacific/Kiritimati')::date, null),
  ('d0000000-0000-4000-8000-000000000011', 'b0000000-0000-4000-8000-000000000011', 'pm', null,
    (now() at time zone 'Pacific/Kiritimati')::date, null);

-- Founder-ы из файла сидов убираем, чтобы проверка «последнего Founder» шла на выдуманных данных теста.
delete from public.role_assignment
where role_key = 'founder' and person_id <> 'b0000000-0000-4000-8000-000000000001';
set constraints all immediate;
set constraints all deferred;

-- ---------------------------------------------------------------------------------------------
-- Устройство базы
-- ---------------------------------------------------------------------------------------------

select is(
  (select count(*)::int from pg_tables where schemaname = 'public' and not rowsecurity),
  0, 'RLS включён на каждой таблице public');

select is(
  (select count(*)::int from information_schema.role_table_grants
   where grantee = 'anon' and table_schema = 'public'),
  0, 'anon не имеет прав ни на одну таблицу public');

select is(
  (select count(*)::int from information_schema.role_table_grants
   where grantee = 'authenticated' and table_schema = 'public'
     and privilege_type in ('TRUNCATE', 'REFERENCES', 'TRIGGER')),
  0, 'authenticated не может очищать таблицы, ссылаться на них и вешать триггеры');

select is(
  (select count(*)::int from public.country_timezone ct
   where not exists (select 1 from pg_timezone_names n where n.name = ct.timezone)),
  0, 'все часовые пояса справочника известны базе');

-- ---------------------------------------------------------------------------------------------
-- Кто видит людей
-- ---------------------------------------------------------------------------------------------

select t.login('a0000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.person where id::text like 'b0000000-%'), 9,
  'Founder видит всех людей, включая бывших');
select is((select count(*)::int from public.person_contact where person_id::text like 'b0000000-%'), 9,
  'Founder видит контакты всех');
reset role;

select t.login('a0000000-0000-4000-8000-000000000002');
select is((select count(*)::int from public.person where id::text like 'b0000000-%'), 9,
  'PM в последний день роли видит список людей (граница valid_to включительно)');
select is((select count(*)::int from public.person_contact), 1,
  'PM видит только свои контакты');
reset role;

select t.login('a0000000-0000-4000-8000-000000000003');
select is((select count(*)::int from public.person where id::text like 'b0000000-%'), 9,
  'художник видит список людей (имена, ячейки, роли)');
select is((select array_agg(person_id::text) from public.person_contact),
  array['b0000000-0000-4000-8000-000000000003'], 'художник видит только свои почту и Discord');
reset role;

select t.login('a0000000-0000-4000-8000-000000000004');
select is(private.current_person_id(), null, 'вошедший, которого нет в MOP, — никто');
select is((select count(*)::int from public.person), 0, 'вошедший, которого нет в MOP, не видит людей');
select is((select count(*)::int from public.role), 0, '… и не видит даже справочник ролей');
reset role;

select t.login('a0000000-0000-4000-8000-000000000005');
select is((select count(*)::int from public.person), 0, 'роль закончилась вчера — доступа нет');
select is((select count(*)::int from public.person_contact), 0, '… и свои контакты тоже не видны');
reset role;

select t.login('a0000000-0000-4000-8000-000000000006');
select is((select count(*)::int from public.person), 0, 'роль начнётся завтра — доступа ещё нет');
select is((select count(*)::int from public.person_contact), 0, '… и свои контакты ещё не видны');
reset role;

select t.login('a0000000-0000-4000-8000-000000000007');
select is((select count(*)::int from public.person), 0, 'бывший сотрудник без доступа, даже с незакрытой ролью');
select is((select count(*)::int from public.person_contact), 0, '… и свои контакты бывшему сотруднику не видны');
reset role;

select t.login('a0000000-0000-4000-8000-000000000010');
select ok(private.is_staff(), 'роль, начавшаяся сегодня по Киритимати, действует у человека в этом поясе');
reset role;

select t.login('a0000000-0000-4000-8000-000000000011');
select ok(not private.is_staff(), 'та же дата начала у человека в Паго-Паго ещё не наступила');
reset role;

-- ---------------------------------------------------------------------------------------------
-- Кто меняет людей и роли
-- ---------------------------------------------------------------------------------------------

select t.login('a0000000-0000-4000-8000-000000000002');
select throws_ok(
  $$insert into public.person (display_name, country_code, timezone) values ('Чужой', 'RU', 'Europe/Moscow')$$,
  '42501', null, 'PM не может завести человека');
update public.person set display_name = 'Взлом' where id = 'b0000000-0000-4000-8000-000000000003';
select throws_ok(
  $$insert into public.role_assignment (person_id, role_key, valid_from)
    values ('b0000000-0000-4000-8000-000000000002', 'founder', '2026-01-01')$$,
  '42501', null, 'PM не может выдать себе роль Founder');
update public.role_permission set enabled = true where role_key = 'artist';
reset role;
select is((select display_name from public.person where id = 'b0000000-0000-4000-8000-000000000003'),
  'Тест Художник', 'PM не может переименовать человека');
select is((select count(*)::int from public.role_permission where role_key = 'artist' and enabled), 0,
  'PM не может включать права ролям');

select t.login('a0000000-0000-4000-8000-000000000001');
select lives_ok(
  $$insert into public.person (id, display_name, country_code, timezone)
    values ('b0000000-0000-4000-8000-000000000020', 'Тест Новичок', 'KZ', 'Asia/Almaty')$$,
  'Founder заводит человека');
select throws_ok(
  $$insert into public.person (display_name, country_code, timezone) values ('Не та страна', 'RU', 'Asia/Almaty')$$,
  '23503', null, 'часовой пояс выбирается только из поясов страны человека');
select throws_ok(
  $$delete from public.person where id = 'b0000000-0000-4000-8000-000000000020'$$,
  '42501', null, 'людей не удаляет никто, даже Founder');
select throws_ok(
  $$update public.person_contact set user_id = 'a0000000-0000-4000-8000-000000000004'
    where person_id = 'b0000000-0000-4000-8000-000000000003'$$,
  '42501', null, 'привязку входа нельзя поменять через API, даже Founder');
select throws_ok(
  $$update public.role_assignment set valid_from = '2099-01-01' where id = 'd0000000-0000-4000-8000-000000000003'$$,
  '42501', null, 'начало назначенной роли не переписать: иначе её можно сдвинуть в будущее и удалить');
select throws_ok(
  $$update public.role_assignment set person_id = 'b0000000-0000-4000-8000-000000000002'
    where id = 'd0000000-0000-4000-8000-000000000003'$$,
  '42501', null, 'роль не переписать на другого человека: только закрыть датой и назначить новую');
select throws_ok(
  $$update public.person set created_at = now() where id = 'b0000000-0000-4000-8000-000000000003'$$,
  '42501', null, 'у человека меняются только имя, статус, страна и пояс');
select lives_ok(
  $$update public.role_permission set enabled = true
    where role_key = 'cell_lead' and permission_key = 'manage_projects'$$,
  'Founder включает право роли галочкой');
delete from public.role_assignment where id = 'd0000000-0000-4000-8000-000000000006';
delete from public.role_assignment where id = 'd0000000-0000-4000-8000-000000000003';
reset role;
select ok(not exists (select 1 from public.role_assignment where id = 'd0000000-0000-4000-8000-000000000006'),
  'Founder удаляет роль, которая ещё не началась');
select ok(exists (select 1 from public.role_assignment where id = 'd0000000-0000-4000-8000-000000000003'),
  'начавшуюся роль удалить нельзя: её закрывают датой окончания');

select t.login('a0000000-0000-4000-8000-000000000003');
select throws_ok(
  $$insert into public.cell (name) values ('Своя ячейка')$$,
  '42501', null, 'художник не может завести ячейку');
reset role;

-- Смена почты отвязывает вход.
update public.person_contact set email = 'artist-new@t.example'
where person_id = 'b0000000-0000-4000-8000-000000000003';
select is((select user_id from public.person_contact where person_id = 'b0000000-0000-4000-8000-000000000003'),
  null, 'после смены почты учётная запись входа отвязана');

-- ---------------------------------------------------------------------------------------------
-- Ограничения на роли
-- ---------------------------------------------------------------------------------------------

select throws_ok(
  $$insert into public.role_assignment (person_id, role_key, cell_id, valid_from)
    values ('b0000000-0000-4000-8000-000000000003', 'artist', 'c0000000-0000-4000-8000-000000000002', '2026-06-01')$$,
  '23P01', null, 'человек не состоит в двух ячейках одновременно');
select throws_ok(
  $$insert into public.role_assignment (person_id, role_key, cell_id, valid_from)
    values ('b0000000-0000-4000-8000-000000000002', 'cell_lead', 'c0000000-0000-4000-8000-000000000001', '2026-06-01')$$,
  '23P01', null, 'у ячейки не бывает двух лидов одновременно');
select throws_ok(
  $$insert into public.role_assignment (person_id, role_key, valid_from)
    values ('b0000000-0000-4000-8000-000000000002', 'artist', '2027-01-01')$$,
  '23514', null, 'художник всегда в ячейке');

-- Второй Founder без привязанного входа: войти он не может, поэтому не считается.
insert into public.person (id, display_name, country_code, timezone) values
  ('b0000000-0000-4000-8000-000000000021', 'Тест Founder без входа', 'RU', 'Europe/Moscow');
insert into public.person_contact (person_id, email) values
  ('b0000000-0000-4000-8000-000000000021', 'founder2@t.example');
insert into public.role_assignment (id, person_id, role_key, cell_id, valid_from, valid_to) values
  ('d0000000-0000-4000-8000-000000000021', 'b0000000-0000-4000-8000-000000000021', 'founder', null, '2026-01-01', null);

set constraints all immediate;
select throws_ok(
  $$update public.role_assignment set valid_to = '2026-12-31' where id = 'd0000000-0000-4000-8000-000000000001'$$,
  '23514', 'last_founder', 'нельзя закрыть роль последнего Founder, который может войти (Founder без входа не в счёт)');
select throws_ok(
  $$update public.person_contact set email = 'founder-typo@t.example'
    where person_id = 'b0000000-0000-4000-8000-000000000001'$$,
  '23514', 'last_founder', 'последний Founder не может сменить себе почту: вход отвяжется, и войти будет некому');
select throws_ok(
  $$update public.person set status = 'former' where id = 'b0000000-0000-4000-8000-000000000001'$$,
  '23514', 'last_founder', 'нельзя уволить последнего действующего Founder');
set constraints all deferred;

-- ---------------------------------------------------------------------------------------------
-- Бот действует от имени человека
-- ---------------------------------------------------------------------------------------------

select t.login('a0000000-0000-4000-8000-000000000009', '100000000000000003');
select is(private.current_person_id(), 'b0000000-0000-4000-8000-000000000003'::uuid,
  'бот с Discord художника действует от имени художника');
select ok(private.has_role('artist'), 'через бота действует роль художника');
reset role;

select t.login('a0000000-0000-4000-8000-000000000009', '100000000000000008');
select ok(private.has_role('cell_lead'), 'через бота действует роль лида ячейки');
reset role;

select t.login('a0000000-0000-4000-8000-000000000009', '100000000000000001');
select ok(not private.is_founder(), 'через бота права Founder не действуют никогда');
select is((select count(*)::int from public.person_contact), 0,
  'Founder через бота не видит контактов: ни чужих, ни своих');
reset role;

select t.login('a0000000-0000-4000-8000-000000000009');
select is(private.current_person_id(), null, 'бот без указания человека — никто');
reset role;

select t.login('a0000000-0000-4000-8000-000000000004', '100000000000000003');
select is(private.current_person_id(), null,
  'обычная учётная запись не может выдать себя за другого человека заголовком');
reset role;

select * from finish();
rollback;
