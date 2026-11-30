-- Художнику открыт веб (миграция 20261127120000_artist_web_access): «кто я» пускает его в веб,
-- но права остаются прежними — свои карточки на просмотр, справочники и люди на чтение, записать
-- через веб он не может ничего из действий лидов, PM и Founder. Бывший художник и художник с
-- закончившейся ролью в веб не входят.
-- Тест строит свои выдуманные данные и не зависит от файла сидов.
begin;

create extension if not exists pgtap with schema extensions;

select plan(17);

create schema t;
grant usage on schema t to authenticated, anon;

create function t.uid(n int) returns uuid language sql immutable
  as $$ select format('a7900000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.pid(n int) returns uuid language sql immutable
  as $$ select format('b7900000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.cell(n int) returns uuid language sql immutable
  as $$ select format('c7900000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.k(n int) returns uuid language sql immutable
  as $$ select format('f7900000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.proj() returns uuid language sql immutable
  as $$ select 'e7900000-0000-4000-8000-000000000001'::uuid $$;
create function t.lane() returns uuid language sql immutable
  as $$ select 'e7900000-0000-4000-8000-000000000011'::uuid $$;
create function t.type_id(p_name text) returns uuid language sql stable
  as $$ select id from public.card_type where name = p_name $$;
create function t.status_id(p_name text) returns uuid language sql stable
  as $$ select id from public.status where name = p_name $$;

create function t.login(p_uid uuid)
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('request.headers', '{}', true);
  perform set_config('role', 'authenticated', true);
end
$$;
create function t.web(n int) returns void language sql as $$ select t.login(t.uid(n)) $$;

-- Выполняет запрос: 'ok', машинный код ошибки базы или SQLSTATE.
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

-- Сколько строк запроса видит текущая роль (нет права на таблицу — 0, другая ошибка — -1).
create function t.n(p_query text)
returns int
language plpgsql
as $$
declare
  v_count int;
begin
  execute format('select count(*) from (%s) q', p_query) into v_count;
  return v_count;
exception
  when insufficient_privilege then return 0;
  when others then return -1;
end
$$;

grant execute on all functions in schema t to authenticated, anon;

-- Люди: 1 Founder, 2 художник ячейки 1, 3 художник ячейки 1 (сосед), 4 лид ячейки 1,
-- 5 художник с закончившейся ролью, 6 бывший художник.
insert into auth.users (id, email)
select t.uid(n), format('p%s@artweb.example', n) from generate_series(1, 6) n;

insert into public.cell (id, name) values (t.cell(1), 'Худвеб Альфа');

insert into public.person (id, display_name, country_code, timezone)
select t.pid(n), 'Худвеб человек ' || n, 'RU', 'Europe/Moscow' from generate_series(1, 5) n;
insert into public.person (id, display_name, status, country_code, timezone) values
  (t.pid(6), 'Худвеб человек 6', 'former', 'RU', 'Europe/Moscow');

insert into public.person_contact (person_id, email, user_id)
select t.pid(n), format('p%s@artweb.example', n), t.uid(n) from generate_series(1, 6) n;

insert into public.role_assignment (person_id, role_key, cell_id, valid_from, valid_to) values
  (t.pid(1), 'founder', null, '2026-01-01', null),
  (t.pid(2), 'artist', t.cell(1), '2026-01-01', null),
  (t.pid(3), 'artist', t.cell(1), '2026-01-01', null),
  (t.pid(4), 'cell_lead', t.cell(1), '2026-01-01', null),
  (t.pid(5), 'artist', t.cell(1), '2025-01-01', '2025-12-31'),
  (t.pid(6), 'artist', t.cell(1), '2026-01-01', null);

insert into public.project (id, name, kind) values (t.proj(), 'Худвеб Проект', 'client');
insert into public.lane (id, project_id, name) values (t.lane(), t.proj(), 'Худвеб Тема');

-- k1 — карточка художника 2, k2 — карточка соседа 3 (под postgres, мимо функций).
insert into public.card (id, project_id, lane_id, card_type_id, name, cell_id, assignee_id, status_id) values
  (t.k(1), t.proj(), t.lane(), t.type_id('lods/cls'), 'k1', t.cell(1), t.pid(2), t.status_id('New')),
  (t.k(2), t.proj(), t.lane(), t.type_id('lods/cls'), 'k2', t.cell(1), t.pid(3), t.status_id('New'));

-- ---------------------------------------------------------------------------------------------
-- Флаги ролей
-- ---------------------------------------------------------------------------------------------

select is((select web_allowed from public.role where key = 'artist'), true, 'у роли художника веб включён');
select is(
  (select array_agg(key order by key) from public.role where web_allowed),
  array['artist', 'cell_lead', 'founder', 'pm', 'team_lead'],
  'у остальных ролей веб остался включённым');
select is((select bot_allowed from public.role where key = 'artist'), true,
  'работа художника через Discord не тронута');

-- ---------------------------------------------------------------------------------------------
-- Разрешено: художник входит в веб и видит свою карточку
-- ---------------------------------------------------------------------------------------------

select t.web(2);
select is((public.whoami() ->> 'web_access')::boolean, true, 'художник входит в веб');
select is((public.whoami() -> 'permissions'), '[]'::jsonb, '… и действий матрицы прав у него нет');
select is(t.n(format('select 1 from public.card where project_id = %L', t.proj())), 1,
  'в вебе художник видит только свою карточку, карточку соседа — нет');
select is(t.n('select 1 from public.person where id in (select t.pid(n) from generate_series(1, 6) n)'), 6,
  'список людей художник читает, как любой сотрудник (так задумано на шаге 1)');

-- ---------------------------------------------------------------------------------------------
-- Запрещено: художник в вебе не меняет ничего из действий лидов, PM и Founder
-- ---------------------------------------------------------------------------------------------

select is(t.try(format('select public.card_create(%L, %L, %L)', t.lane(), 'новый', t.type_id('lods/cls'))),
  'action_denied', 'художник не заводит карточки');
select is(t.try(format('select public.card_hold(%L, %L)', t.k(1), 'причина')),
  'action_denied', 'художник не ставит «On hold» даже на свою карточку');
select is(t.try(format('select public.card_archive(%L)', t.k(1))),
  'action_denied', 'художник не убирает свою карточку в архив');
select is(t.try(format('select public.card_set_assignee(%L, %L)', t.k(1), t.pid(3))),
  'action_denied', 'художник не назначает ответственного');
select is(t.try(format('select public.project_set_pm(%L, null)', t.proj())),
  'action_denied', 'художник не ставит PM проекта');
select is(t.n(format('select 1 from public.person_contact where person_id <> %L', t.pid(2))), 0,
  'чужих почт и Discord художник не видит');
select is(t.n('select 1 from public.change_log'), 0, 'журнал изменений художнику закрыт');
reset role;

-- ---------------------------------------------------------------------------------------------
-- Без действующей роли художника веб закрыт
-- ---------------------------------------------------------------------------------------------

select t.web(5);
select is((public.whoami() ->> 'web_access')::boolean, false, 'художник с закончившейся ролью в веб не входит');
reset role;

select t.web(6);
select is((public.whoami() ->> 'web_access')::boolean, false, 'бывший художник в веб не входит');
select is(t.n(format('select 1 from public.card where project_id = %L', t.proj())), 0,
  '… и карточек, даже бывших своих, не видит');
reset role;

select * from finish();
rollback;
