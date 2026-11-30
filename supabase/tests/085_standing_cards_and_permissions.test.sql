-- Запись времени, часть C: постоянные карточки и новые действия матрицы прав.
--   * постоянная карточка (is_standing) — только верхнего уровня, вида task, тип не delivery, без
--     ответственного и участников; это проверяют триггеры и при прямом запросе к таблице;
--   * отметку ставит и снимает card_set_standing: только веб, только с галочкой create_cards;
--   * новые действия: log_time_web (только веб; Founder, Team Lead, PM) и edit_project_time
--     (и через бота; PM); тип карточки Idle — внутренняя работа.
-- Тест строит свои выдуманные данные и не зависит от файла сидов.
begin;

create extension if not exists pgtap with schema extensions;

select plan(27);

-- ---------------------------------------------------------------------------------------------
-- Помощники
-- ---------------------------------------------------------------------------------------------

create schema t;
grant usage on schema t to authenticated, anon;

create function t.uid(n int) returns uuid language sql immutable
  as $$ select format('a0850000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.pid(n int) returns uuid language sql immutable
  as $$ select format('b0850000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.cell(n int) returns uuid language sql immutable
  as $$ select format('c0850000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.k(n int) returns uuid language sql immutable
  as $$ select format('f0850000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.dc(n int) returns text language sql immutable
  as $$ select '8500000000000000' || lpad(n::text, 2, '0') $$;
create function t.proj() returns uuid language sql immutable
  as $$ select 'e0850000-0000-4000-8000-000000000001'::uuid $$;
create function t.lane() returns uuid language sql immutable
  as $$ select 'e0850000-0000-4000-8000-000000000011'::uuid $$;
create function t.type_id(p_name text) returns uuid language sql stable
  as $$ select id from public.card_type where name = p_name $$;
create function t.status_id(p_name text) returns uuid language sql stable
  as $$ select id from public.status where name = p_name $$;
create function t.standing(n int) returns boolean language sql stable security definer
  as $$ select is_standing from public.card where id = t.k(n) $$;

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
create function t.web(n int) returns void language sql as $$ select t.login(t.uid(n)) $$;
create function t.bot(n int) returns void language sql as $$ select t.login(t.uid(99), t.dc(n)) $$;

create function t.try(p_stmt text)
returns text
language plpgsql
as $$
begin
  execute p_stmt;
  return 'ok';
exception when others then
  return case when sqlerrm ~ '^[a-z][a-z0-9_]*$' then sqlerrm else sqlstate end;
end
$$;

create function t.set(p_card int, p_standing boolean) returns text language sql
  as $$ select t.try(format('select public.card_set_standing(%L, %L)', t.k(p_card), p_standing)) $$;

grant execute on all functions in schema t to authenticated, anon;

-- ---------------------------------------------------------------------------------------------
-- Выдуманные данные
-- ---------------------------------------------------------------------------------------------
-- Люди: 1 Founder, 2 PM, 3 Team Lead, 4 лид ячейки 1, 6 художник ячейки 1.

insert into auth.users (id, email)
select t.uid(n), format('p%s@time5.example', n) from unnest(array[1, 2, 3, 4, 6, 99]) n;
insert into public.cell (id, name) values (t.cell(1), 'Время5 Альфа');
insert into public.person (id, display_name, country_code, timezone)
select t.pid(n), 'Время5 человек ' || n, 'RU', 'Europe/Moscow' from unnest(array[1, 2, 3, 4, 6]) n;
insert into public.person_contact (person_id, email, discord_user_id, user_id)
select t.pid(n), format('p%s@time5.example', n), t.dc(n), t.uid(n) from unnest(array[1, 2, 3, 4, 6]) n;
insert into public.bot_account (user_id, name) values (t.uid(99), 'Время5 бот');
insert into public.role_assignment (person_id, role_key, cell_id, valid_from) values
  (t.pid(1), 'founder', null, '2020-01-01'),
  (t.pid(2), 'pm', null, '2020-01-01'),
  (t.pid(3), 'team_lead', null, '2020-01-01'),
  (t.pid(4), 'cell_lead', t.cell(1), '2020-01-01'),
  (t.pid(6), 'artist', t.cell(1), '2020-01-01');
insert into public.project (id, name, kind) values (t.proj(), 'Время5 Проект', 'client');
insert into public.lane (id, project_id, name) values (t.lane(), t.proj(), 'Время5 Тема');

-- k01 «Ретро» без ячейки; k02 «Дейли» ячейки 1 (её видит лид); k03 задача Task (delivery);
-- k04 объект; k05 «Ретро» с ответственным; k06 «Ретро» с наблюдателем; k07 «Ретро» в архиве;
-- k08 «Обучение» ячейки 1 с ответственным 6; k09 стадия под k04.
insert into public.card (id, project_id, lane_id, card_type_id, name, cell_id, assignee_id, status_id, is_archived)
values
  (t.k(1), t.proj(), t.lane(), t.type_id('Ретро'), 'k01', null, null, t.status_id('New'), false),
  (t.k(2), t.proj(), t.lane(), t.type_id('Дейли'), 'k02', t.cell(1), null, t.status_id('New'), false),
  (t.k(3), t.proj(), t.lane(), t.type_id('Task'), 'k03', null, null, t.status_id('New'), false),
  (t.k(4), t.proj(), t.lane(), t.type_id('MP asset'), 'k04', null, null, t.status_id('New'), false),
  (t.k(5), t.proj(), t.lane(), t.type_id('Ретро'), 'k05', t.cell(1), t.pid(6), t.status_id('New'), false),
  (t.k(6), t.proj(), t.lane(), t.type_id('Ретро'), 'k06', null, null, t.status_id('New'), false),
  (t.k(7), t.proj(), t.lane(), t.type_id('Ретро'), 'k07', null, null, t.status_id('New'), true),
  (t.k(8), t.proj(), t.lane(), t.type_id('Обучение'), 'k08', t.cell(1), t.pid(6), t.status_id('New'), false);
insert into public.card (id, project_id, lane_id, parent_id, card_type_id, name, status_id)
values (t.k(9), t.proj(), t.lane(), t.k(4), t.type_id('lod00'), 'k09', t.status_id('New'));
insert into public.card_member (card_id, person_id, kind) values (t.k(6), t.pid(6), 'watcher');

-- ---------------------------------------------------------------------------------------------
-- Кто ставит отметку
-- ---------------------------------------------------------------------------------------------

select t.web(2);
select is(t.set(1, true), 'ok', 'PM в вебе (галочка create_cards) делает карточку постоянной');
select is(t.standing(1), true, 'отметка стоит');
select t.bot(2);
select is(t.set(1, false), 'web_only', 'через бота — нет');
select t.web(4);
select is(t.set(2, true), 'action_denied', 'Cell Lead без галочки create_cards — нет, даже в своей ячейке');
select t.web(6);
select is(t.set(8, true), 'action_denied', 'художник — нет');
select t.web(3);
select is(t.set(1, false), 'ok', 'Team Lead (галочка create_cards) снимает отметку');
select is(t.standing(1), false, 'отметка снята');
select t.web(1);
select is(t.set(2, true), 'ok', 'Founder ставит отметку');
select is(t.set(7, true), 'card_archived', 'на карточку в архиве — нет');

-- ---------------------------------------------------------------------------------------------
-- Какая карточка бывает постоянной
-- ---------------------------------------------------------------------------------------------

select is(t.set(3, true), 'standing_card_invalid', 'задача для клиента (delivery) постоянной не бывает');
select is(t.set(4, true), 'standing_card_invalid', 'объект — нет');
select is(t.set(9, true), 'standing_card_invalid', 'стадия — нет');
select is(t.set(5, true), 'standing_card_invalid', 'карточка с ответственным — нет');
select is(t.set(6, true), 'standing_card_invalid', 'карточка с участником — нет');
select t.web(2);
select is(t.try(format('select public.card_set_assignee(%L, %L)', t.k(2), t.pid(6))), 'standing_card_invalid',
  'на постоянную карточку не назначить ответственного');
select is(t.try(format('select public.card_add_member(%L, %L, %L)', t.k(2), t.pid(6), 'executor')), 'standing_card_invalid',
  'и не добавить участника');
select is(t.set(2, false), 'ok', 'отметку сняли');
select is(t.try(format('select public.card_set_assignee(%L, %L)', t.k(2), t.pid(6))), 'ok',
  'и ответственного назначить можно');
reset role;

select throws_ok(
  format($$insert into public.card (project_id, lane_id, card_type_id, name, status_id, is_standing)
          values (%L, %L, %L, 'x', %L, true)$$, t.proj(), t.lane(), t.type_id('Task'), t.status_id('New')),
  '23514', 'standing_card_invalid', 'прямой вставкой постоянную delivery-карточку не завести');
select is(
  (select count(*)::int from public.change_log
   where table_name = 'card' and row_key ->> 'id' = t.k(1)::text and action = 'update'
     and (old_data ->> 'is_standing') is distinct from (new_data ->> 'is_standing')),
  2, 'постановка и снятие отметки — в журнале изменений');

-- ---------------------------------------------------------------------------------------------
-- Справочники и права
-- ---------------------------------------------------------------------------------------------

select is((select format('%s|%s', kind, work_class) from public.card_type where name = 'Idle'), 'task|internal',
  'тип карточки Idle — задача внутренней работы');
select is(
  (select array_agg(key || ':' || via_bot order by position) from public.permission
   where key in ('log_time_web', 'edit_project_time')),
  array['log_time_web:false', 'edit_project_time:true'],
  'вести время в вебе — только веб; исправлять время проекта — и через бота');
select is(
  (select string_agg(format('%s=%s', q.permission_key, q.roles), ' ' order by q.permission_key)
   from (select permission_key, string_agg(role_key, ',' order by role_key) as roles
         from public.role_permission
         where enabled and permission_key in ('log_time_web', 'edit_project_time')
         group by permission_key) q),
  'edit_project_time=pm log_time_web=founder,pm,team_lead',
  'стартовые галочки новых действий');
select is((select count(*)::int from public.role_permission where permission_key in ('log_time_web', 'edit_project_time')),
  10, 'у каждой из пяти ролей есть галочка каждого нового действия');
select is((select count(*)::int from public.permission where name ~ '[Ѐ-ӿ]' or description ~ '[Ѐ-ӿ]'), 0,
  'названия и описания новых прав — по-английски');
select t.web(1);
select is(t.try($$update public.permission set via_bot = false where key = 'edit_project_time'$$), '42501',
  'канал действия Founder не меняет');
reset role;
select is((select via_bot from public.permission where key = 'edit_project_time'), true, 'флаг на месте');

select * from finish();
rollback;
