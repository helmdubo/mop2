-- Привязка входа через Google к человеку MOP и ответ «кто я».
begin;

create extension if not exists pgtap with schema extensions;

select plan(24);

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

insert into public.cell (id, name) values ('c4000000-0000-4000-8000-000000000001', 'Вход Альфа');

insert into public.person (id, display_name, country_code, timezone) values
  ('b4000000-0000-4000-8000-000000000001', 'Вход Лид', 'RU', 'Europe/Moscow'),
  ('b4000000-0000-4000-8000-000000000002', 'Вход Художник', 'RU', 'Europe/Moscow'),
  ('b4000000-0000-4000-8000-000000000003', 'Вход Без подтверждения', 'RU', 'Europe/Moscow'),
  ('b4000000-0000-4000-8000-000000000004', 'Вход Пароль и Google', 'RU', 'Europe/Moscow'),
  ('b4000000-0000-4000-8000-000000000005', 'Вход Только пароль', 'RU', 'Europe/Moscow'),
  ('b4000000-0000-4000-8000-000000000006', 'Вход Founder', 'RU', 'Europe/Moscow'),
  ('b4000000-0000-4000-8000-000000000007', 'Вход Занятый', 'RU', 'Europe/Moscow');

insert into public.person (id, display_name, status, country_code, timezone) values
  ('b4000000-0000-4000-8000-000000000008', 'Вход Бывший', 'former', 'RU', 'Europe/Moscow');

insert into public.person (id, display_name, country_code, timezone) values
  ('b4000000-0000-4000-8000-000000000009', 'Вход Google с паролем', 'RU', 'Europe/Moscow');

-- Founder вписал почты; учётные записи входа ещё не привязаны (кроме Founder и «занятого»).
insert into auth.users (id, email) values
  ('a4000000-0000-4000-8000-000000000001', 'lead.google@t.example'),
  ('a4000000-0000-4000-8000-000000000002', 'artist@t.example'),
  ('a4000000-0000-4000-8000-000000000003', 'unverified@t.example'),
  ('a4000000-0000-4000-8000-000000000004', 'mixed@t.example'),
  ('a4000000-0000-4000-8000-000000000005', 'password@t.example'),
  ('a4000000-0000-4000-8000-000000000006', 'founder@t.example'),
  ('a4000000-0000-4000-8000-000000000007', 'taken@t.example'),
  ('a4000000-0000-4000-8000-000000000008', 'taken@t.example.org'),
  ('a4000000-0000-4000-8000-000000000009', 'bot@t.example'),
  ('a4000000-0000-4000-8000-000000000010', 'stranger@t.example');

-- Учётная запись, у которой остался пароль, хотя способ входа по почте от неё отвязан.
insert into auth.users (id, email, encrypted_password) values
  ('a4000000-0000-4000-8000-000000000011', 'gpass@t.example', '$2a$10$abcdefghijklmnopqrstuv');

insert into public.person_contact (person_id, email, discord_user_id, user_id) values
  ('b4000000-0000-4000-8000-000000000001', 'Lead.Google@t.example', null, null),
  ('b4000000-0000-4000-8000-000000000002', 'artist@t.example', '400000000000000002', 'a4000000-0000-4000-8000-000000000002'),
  ('b4000000-0000-4000-8000-000000000003', 'unverified@t.example', null, null),
  ('b4000000-0000-4000-8000-000000000004', 'mixed@t.example', null, null),
  ('b4000000-0000-4000-8000-000000000005', 'password@t.example', null, null),
  ('b4000000-0000-4000-8000-000000000006', 'founder@t.example', '400000000000000006', 'a4000000-0000-4000-8000-000000000006'),
  ('b4000000-0000-4000-8000-000000000007', 'taken@t.example', null, 'a4000000-0000-4000-8000-000000000007'),
  ('b4000000-0000-4000-8000-000000000009', 'gpass@t.example', null, null);

insert into auth.identities (provider_id, user_id, identity_data, provider) values
  ('g-001', 'a4000000-0000-4000-8000-000000000001',
    '{"email": "lead.google@t.example", "email_verified": true}', 'google'),
  ('g-003', 'a4000000-0000-4000-8000-000000000003',
    '{"email": "unverified@t.example", "email_verified": false}', 'google'),
  ('g-004', 'a4000000-0000-4000-8000-000000000004',
    '{"email": "mixed@t.example", "email_verified": true}', 'google'),
  ('a4000000-0000-4000-8000-000000000004', 'a4000000-0000-4000-8000-000000000004',
    '{"email": "mixed@t.example", "email_verified": true}', 'email'),
  ('a4000000-0000-4000-8000-000000000005', 'a4000000-0000-4000-8000-000000000005',
    '{"email": "password@t.example", "email_verified": true}', 'email'),
  ('g-008', 'a4000000-0000-4000-8000-000000000008',
    '{"email": "taken@t.example", "email_verified": true}', 'google'),
  ('g-010', 'a4000000-0000-4000-8000-000000000010',
    '{"email": "stranger@t.example", "email_verified": true}', 'google'),
  ('g-011', 'a4000000-0000-4000-8000-000000000011',
    '{"email": "gpass@t.example", "email_verified": true}', 'google');

insert into public.bot_account (user_id, name) values ('a4000000-0000-4000-8000-000000000009', 'Вход бот');

insert into public.role_assignment (id, person_id, role_key, cell_id, valid_from, valid_to) values
  ('d4000000-0000-4000-8000-000000000001', 'b4000000-0000-4000-8000-000000000001', 'cell_lead',
    'c4000000-0000-4000-8000-000000000001', '2026-01-01', null),
  ('d4000000-0000-4000-8000-000000000002', 'b4000000-0000-4000-8000-000000000002', 'artist',
    'c4000000-0000-4000-8000-000000000001', '2026-01-01', null),
  ('d4000000-0000-4000-8000-000000000003', 'b4000000-0000-4000-8000-000000000003', 'pm', null, '2026-01-01', null),
  ('d4000000-0000-4000-8000-000000000004', 'b4000000-0000-4000-8000-000000000004', 'pm', null, '2026-01-01', null),
  ('d4000000-0000-4000-8000-000000000005', 'b4000000-0000-4000-8000-000000000005', 'pm', null, '2026-01-01', null),
  ('d4000000-0000-4000-8000-000000000006', 'b4000000-0000-4000-8000-000000000006', 'founder', null, '2026-01-01', null),
  ('d4000000-0000-4000-8000-000000000007', 'b4000000-0000-4000-8000-000000000006', 'pm', null, '2025-01-01', '2025-12-31'),
  ('d4000000-0000-4000-8000-000000000008', 'b4000000-0000-4000-8000-000000000006', 'team_lead', null, '2099-01-01', null),
  ('d4000000-0000-4000-8000-000000000009', 'b4000000-0000-4000-8000-000000000008', 'pm', null, '2026-01-01', null);

-- ---------------------------------------------------------------------------------------------
-- Привязка входа через Google
-- ---------------------------------------------------------------------------------------------

select t.login('a4000000-0000-4000-8000-000000000001');
select is((public.whoami() -> 'person' ->> 'id'), 'b4000000-0000-4000-8000-000000000001',
  'первый вход через Google с почтой человека привязывает его (регистр почты не важен)');
select is((public.whoami() -> 'roles' -> 0 ->> 'role_key'), 'cell_lead', '… и показывает его действующую роль');
select is((public.whoami() ->> 'web_access')::boolean, true, 'лиду ячейки открыт веб');
reset role;

select t.login('a4000000-0000-4000-8000-000000000003');
select is((public.whoami() -> 'person'), 'null'::jsonb, 'почта, не подтверждённая Google, не привязывается');
reset role;

select t.login('a4000000-0000-4000-8000-000000000004');
select is((public.whoami() -> 'person'), 'null'::jsonb,
  'учётная запись с паролем и Google вместе не привязывается (защита от входа под чужой почтой)');
reset role;

select t.login('a4000000-0000-4000-8000-000000000011');
select is((public.whoami() -> 'person'), 'null'::jsonb,
  'учётная запись с паролем не привязывается, даже если вход по почте от неё отвязан');
reset role;

select t.login('a4000000-0000-4000-8000-000000000005');
select is((public.whoami() -> 'person'), 'null'::jsonb, 'учётная запись только с паролем сама не привязывается');
reset role;

select t.login('a4000000-0000-4000-8000-000000000008');
select is((public.whoami() -> 'person'), 'null'::jsonb, 'человек, уже привязанный к другой учётной записи, не перепривязывается');
reset role;
select is((select user_id from public.person_contact where person_id = 'b4000000-0000-4000-8000-000000000007'),
  'a4000000-0000-4000-8000-000000000007'::uuid, '… прежняя привязка не тронута');

select t.login('a4000000-0000-4000-8000-000000000010');
select is((public.whoami() ->> 'is_staff')::boolean, false, 'вошедший через Google, которого нет в MOP, — без доступа');
select is((public.whoami() ->> 'web_access')::boolean, false, '… и веб ему закрыт');
reset role;

-- ---------------------------------------------------------------------------------------------
-- «Кто я» по ролям
-- ---------------------------------------------------------------------------------------------

select t.login('a4000000-0000-4000-8000-000000000006');
select is((public.whoami() ->> 'is_founder')::boolean, true, 'Founder узнаёт, что он Founder');
select is((public.whoami() -> 'permissions'),
  '["edit_dictionaries", "manage_projects", "create_cards", "distribute_cards", "assign_cards", "log_time_web"]'::jsonb,
  'у Founder включены справочники, проекты, (с шага 2) заводить, распределять и назначать карточки и вести время в вебе');
select is(jsonb_array_length(public.whoami() -> 'roles'), 1,
  'в действующих ролях нет закончившейся и ещё не начавшейся');
select is(
  (select array_agg(public.state(ra) order by ra.id) from public.role_assignment ra
   where ra.person_id = 'b4000000-0000-4000-8000-000000000006'),
  array['active', 'ended', 'future'], 'у каждой роли видно состояние: действует, закончилась, начнётся');
select is(
  (select public.state(ra) from public.role_assignment ra where ra.id = 'd4000000-0000-4000-8000-000000000009'),
  'ended', 'незакрытая роль бывшего сотрудника показывается закончившейся');
reset role;

select t.login('a4000000-0000-4000-8000-000000000002');
select is((public.whoami() ->> 'is_staff')::boolean, true, 'художник — сотрудник с доступом');
select is((public.whoami() ->> 'web_access')::boolean, true,
  'веб художнику открыт (с шага 2: его карточки на просмотр, действия — в Discord)');
select is((public.whoami() -> 'permissions'), '[]'::jsonb, 'у художника нет действий со справочниками');
reset role;

select t.login('a4000000-0000-4000-8000-000000000009', '400000000000000002');
select is((public.whoami() ->> 'via'), 'bot', 'запрос бота виден как запрос бота');
select is((public.whoami() -> 'person' ->> 'id'), 'b4000000-0000-4000-8000-000000000002',
  'бот получает «кто я» художника по его Discord');
reset role;

select t.login('a4000000-0000-4000-8000-000000000009', '400000000000000006');
select is((public.whoami() -> 'roles'), '[]'::jsonb, 'через бота у Founder нет действующих ролей');
select is((public.whoami() ->> 'is_founder')::boolean, false, '… и прав Founder тоже');
reset role;

set local role anon;
select throws_ok($$select public.whoami()$$, '42501', null, 'без входа «кто я» недоступно');
reset role;

select * from finish();
rollback;
