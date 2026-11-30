-- PM через бота (с шага 2 role.bot_allowed у PM включён). Через бота действует только то, что бриф
-- даёт PM в Discord: «On hold» и архив (permission.via_bot), а с части C — ещё правка записей времени
-- в его проектах (edit_project_time, по просьбе Founder 2026-11-27; её проверяет 082_time_edit_and_cap)
-- и запись своего времени (зашита, 081_time_log). Тест повторяет КАЖДУЮ запись, которую PM делает в
-- вебе в справочниках, проектах и карточках (справочники и проекты из 050_write_denials и политик
-- шага 1, карточки шага 2, постоянная карточка части C, «начать за ответственного», «вернуть в
-- очередь» PM проекта и перетаскивание на доске из 20261128120000): через бота строка не меняется,
-- затем в вебе та же запись проходит — значит, проверка не впустую.
-- Тест строит свои выдуманные данные и не зависит от файла сидов (в CI он тоже загружен).
begin;

create extension if not exists pgtap with schema extensions;

select plan(71);

-- ---------------------------------------------------------------------------------------------
-- Помощники
-- ---------------------------------------------------------------------------------------------

create schema t;
grant usage on schema t to authenticated, anon;

-- Выдуманные идентификаторы этого файла: человек n, его учётная запись входа и Discord, ячейка n,
-- карточка n. Учётная запись бота — t.uid(99).
create function t.uid(n int) returns uuid language sql immutable
  as $$ select format('a7060000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.pid(n int) returns uuid language sql immutable
  as $$ select format('b7060000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.cell(n int) returns uuid language sql immutable
  as $$ select format('c7060000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.k(n int) returns uuid language sql immutable
  as $$ select format('f7060000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.dc(n int) returns text language sql immutable
  as $$ select '7600000000000000' || lpad(n::text, 2, '0') $$;
create function t.proj() returns uuid language sql immutable
  as $$ select 'e7060000-0000-4000-8000-000000000001'::uuid $$;
create function t.lane(n int) returns uuid language sql immutable
  as $$ select format('e7060000-0000-4000-8000-%s', lpad((10 + n)::text, 12, '0'))::uuid $$;

-- Стартовые справочники по названию (под postgres).
create function t.type_id(p_name text) returns uuid language sql stable
  as $$ select id from public.card_type where name = p_name $$;
create function t.status_id(p_name text) returns uuid language sql stable
  as $$ select id from public.status where name = p_name $$;
create function t.pipeline_id(p_name text) returns uuid language sql stable
  as $$ select id from public.pipeline where name = p_name $$;
create function t.today() returns date language sql stable
  as $$ select (now() at time zone 'Europe/Moscow')::date $$;

-- Вход: как это делает API (утверждения JWT и заголовки запроса).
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
-- Человек n в вебе; человек n через бота; сам бот без человека.
create function t.web(n int) returns void language sql as $$ select t.login(t.uid(n)) $$;
create function t.bot(n int) returns void language sql as $$ select t.login(t.uid(99), t.dc(n)) $$;
create function t.botself() returns void language sql as $$ select t.login(t.uid(99)) $$;
-- Выйти: запрос снова «без входа» (как миграция или загрузка данных). После неё — reset role.
create function t.logout() returns void language sql as $$
  select set_config('request.jwt.claims', '{}', true), set_config('request.headers', '{}', true)
$$;

-- Выполняет запрос: 'ok', машинный код ошибки базы или SQLSTATE. Ошибка не обрывает транзакцию теста.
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

-- Названия карточек проекта этого файла, которые видит текущая роль, через запятую.
create function t.cards()
returns text
language plpgsql
as $$
declare
  v text;
begin
  select coalesce(string_agg(c.name, ',' order by c.name), '') into v
  from public.card c where c.project_id = t.proj();
  return v;
exception
  when insufficient_privilege then return '';
  when others then return 'error ' || sqlstate;
end
$$;

-- Видит ли текущая роль карточку n.
create function t.sees(n int) returns boolean language sql
  as $$ select t.n(format('select 1 from public.card where id = %L', t.k(n))) = 1 $$;

grant execute on all functions in schema t to authenticated, anon;

-- ---------------------------------------------------------------------------------------------
-- Выдуманные данные
-- ---------------------------------------------------------------------------------------------
-- Люди: 1 Founder, 2 PM, 3 Team Lead, 4 лид ячейки 1, 5 лид ячейки 2, 6 и 7 художники ячейки 1,
-- 8 художник ячейки 2; 9–12 без ролей (файл даёт им роли сам, если нужно).

insert into auth.users (id, email)
select t.uid(n), format('p%s@cards6.example', n) from unnest(array[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 99]) n;

insert into public.cell (id, name) values
  (t.cell(1), 'Карт6 Альфа'), (t.cell(2), 'Карт6 Бета'), (t.cell(3), 'Карт6 Гамма');

insert into public.person (id, display_name, country_code, timezone)
select t.pid(n), 'Карт6 человек ' || n, 'RU', 'Europe/Moscow' from generate_series(1, 12) n;

insert into public.person_contact (person_id, email, discord_user_id, user_id)
select t.pid(n), format('p%s@cards6.example', n), t.dc(n), t.uid(n) from generate_series(1, 12) n;

insert into public.bot_account (user_id, name) values (t.uid(99), 'Карт6 бот');

insert into public.role_assignment (person_id, role_key, cell_id, valid_from) values
  (t.pid(1), 'founder', null, '2026-01-01'),
  (t.pid(2), 'pm', null, '2026-01-01'),
  (t.pid(3), 'team_lead', null, '2026-01-01'),
  (t.pid(4), 'cell_lead', t.cell(1), '2026-01-01'),
  (t.pid(5), 'cell_lead', t.cell(2), '2026-01-01'),
  (t.pid(6), 'artist', t.cell(1), '2026-01-01'),
  (t.pid(7), 'artist', t.cell(1), '2026-01-01'),
  (t.pid(8), 'artist', t.cell(2), '2026-01-01');

insert into public.project (id, name, kind) values (t.proj(), 'Карт6 Проект', 'client');
insert into public.lane (id, project_id, name) values
  (t.lane(1), t.proj(), 'Карт6 Промзона'), (t.lane(2), t.proj(), 'Карт6 Порт');

-- Карточки (под postgres, мимо функций; триггеры дерева, истории и журнала работают):
--   k01 объект ячейки 1 по пайплайну Midpoly asset, без ответственного;
--   k02 его стадия lod00, ячейка 1, ответственный 6;   k03 стадия ref/blockout, ячейка 1, ответственный 7;
--   k04 стадия set dressing, ячейка 2, ответственный 8;
--   k05 объект ячейки 2 без стадий, ответственный 8, в теме 2;
--   k06 стадия без оболочки, ячейка 2, ответственный 8, проверяющий заменён на лида ячейки 1;
--   k07 объект без ячейки.
insert into public.card (id, project_id, lane_id, card_type_id, pipeline_id, name, cell_id, assignee_id, reviewer_id, status_id)
values
  (t.k(1), t.proj(), t.lane(1), t.type_id('MP asset'), t.pipeline_id('Midpoly asset'), 'k01', t.cell(1), null, null, t.status_id('New')),
  (t.k(5), t.proj(), t.lane(2), t.type_id('MP asset'), null, 'k05', t.cell(2), t.pid(8), null, t.status_id('New')),
  (t.k(6), t.proj(), t.lane(1), t.type_id('lods/cls'), null, 'k06', t.cell(2), t.pid(8), t.pid(4), t.status_id('New')),
  (t.k(7), t.proj(), t.lane(1), t.type_id('MP asset'), null, 'k07', null, null, null, t.status_id('New'));
insert into public.card (id, project_id, lane_id, parent_id, card_type_id, name, cell_id, assignee_id, status_id)
values
  (t.k(2), t.proj(), t.lane(1), t.k(1), t.type_id('lod00'), 'k02', t.cell(1), t.pid(6), t.status_id('New')),
  (t.k(3), t.proj(), t.lane(1), t.k(1), t.type_id('ref/blockout'), 'k03', t.cell(1), t.pid(7), t.status_id('New')),
  (t.k(4), t.proj(), t.lane(1), t.k(1), t.type_id('set dressing'), 'k04', t.cell(2), t.pid(8), t.status_id('New'));

-- ---------------------------------------------------------------------------------------------
-- Проверки
-- ---------------------------------------------------------------------------------------------

-- Строки, на которых пробуют записи.
insert into public.project (id, name, kind) values ('e7060000-0000-4000-8000-000000000091', 'Карт6 Проект-архив', 'internal');
insert into public.lane (id, project_id, name) values (t.lane(3), t.proj(), 'Карт6 Тема 3');
insert into public.status (id, name, category, position) values
  ('e7060000-0000-4000-8000-000000000081', 'Карт6 Статус 1', 'work', 91),
  ('e7060000-0000-4000-8000-000000000082', 'Карт6 Статус 2', 'work', 92);
insert into public.card_type (id, name, kind, work_class) values
  ('e7060000-0000-4000-8000-000000000071', 'Карт6 Тип 1', 'stage', 'delivery'),
  ('e7060000-0000-4000-8000-000000000072', 'Карт6 Тип 2', 'stage', 'delivery'),
  ('e7060000-0000-4000-8000-000000000073', 'Карт6 Тип 3', 'stage', 'delivery'),
  ('e7060000-0000-4000-8000-000000000074', 'Карт6 Тип 4', 'stage', 'delivery'),
  ('e7060000-0000-4000-8000-000000000075', 'Карт6 Тип 5', 'stage', 'delivery');
insert into public.pipeline (id, name, object_card_type_id) values
  ('e7060000-0000-4000-8000-000000000061', 'Карт6 Пайплайн 1', t.type_id('MP asset')),
  ('e7060000-0000-4000-8000-000000000062', 'Карт6 Пайплайн 2', t.type_id('MP asset'));
insert into public.pipeline_stage (pipeline_id, card_type_id, position) values
  ('e7060000-0000-4000-8000-000000000061', 'e7060000-0000-4000-8000-000000000074', 10),
  ('e7060000-0000-4000-8000-000000000061', 'e7060000-0000-4000-8000-000000000075', 20);
insert into public.card_member (card_id, person_id, kind) values (t.k(4), t.pid(7), 'executor');
-- PM 2 — PM проекта: за ответственного он начинает карточку только в вебе.
update public.project set pm_person_id = t.pid(2) where id = t.proj();
-- k04 в работе: её PM проекта возвращает в очередь.
update public.card set status_id = t.status_id('In Progress') where id = t.k(4);
insert into public.card (id, project_id, lane_id, card_type_id, name, status_id)
values (t.k(20), t.proj(), t.lane(1), t.type_id('Ретро'), 'k20', t.status_id('New'));

create table t.write_case (
  key text primary key,
  ord int not null unique,
  stmt text not null,
  probe text not null,
  baseline text,
  bot_code text,
  web_code text
);

insert into t.write_case (key, ord, stmt, probe) values
  ('project_insert', 10,
    $$insert into public.project (name, kind) values ('Карт6 новый проект', 'internal')$$,
    $$select count(*)::text from public.project where name = 'Карт6 новый проект'$$),
  ('project_rename', 20,
    $$update public.project set name = 'Карт6 Проект переименован' where id = 'e7060000-0000-4000-8000-000000000001'$$,
    $$select name from public.project where id = 'e7060000-0000-4000-8000-000000000001'$$),
  ('project_archive', 30,
    $$update public.project set is_archived = true where id = 'e7060000-0000-4000-8000-000000000091'$$,
    $$select is_archived::text from public.project where id = 'e7060000-0000-4000-8000-000000000091'$$),
  ('lane_insert', 40,
    $$insert into public.lane (project_id, name) values ('e7060000-0000-4000-8000-000000000001', 'Карт6 новая тема')$$,
    $$select count(*)::text from public.lane where name = 'Карт6 новая тема'$$),
  ('lane_rename', 50,
    $$update public.lane set name = 'Карт6 Порт переименован' where id = 'e7060000-0000-4000-8000-000000000012'$$,
    $$select name from public.lane where id = 'e7060000-0000-4000-8000-000000000012'$$),
  ('lane_archive', 60,
    $$update public.lane set is_archived = true where id = 'e7060000-0000-4000-8000-000000000013'$$,
    $$select is_archived::text from public.lane where id = 'e7060000-0000-4000-8000-000000000013'$$),
  ('status_insert', 70,
    $$insert into public.status (name, category, position) values ('Карт6 новый статус', 'work', 93)$$,
    $$select count(*)::text from public.status where name = 'Карт6 новый статус'$$),
  ('status_rename', 80,
    $$update public.status set name = 'Карт6 Статус переименован' where id = 'e7060000-0000-4000-8000-000000000081'$$,
    $$select name from public.status where id = 'e7060000-0000-4000-8000-000000000081'$$),
  ('status_archive', 90,
    $$update public.status set is_archived = true where id = 'e7060000-0000-4000-8000-000000000082'$$,
    $$select is_archived::text from public.status where id = 'e7060000-0000-4000-8000-000000000082'$$),
  ('card_type_insert', 100,
    $$insert into public.card_type (name, kind, work_class) values ('Карт6 новый тип', 'stage', 'delivery')$$,
    $$select count(*)::text from public.card_type where name = 'Карт6 новый тип'$$),
  ('card_type_rename', 110,
    $$update public.card_type set name = 'Карт6 Тип переименован' where id = 'e7060000-0000-4000-8000-000000000071'$$,
    $$select name from public.card_type where id = 'e7060000-0000-4000-8000-000000000071'$$),
  ('card_type_work_class', 120,
    $$update public.card_type set work_class = 'internal' where id = 'e7060000-0000-4000-8000-000000000072'$$,
    $$select work_class from public.card_type where id = 'e7060000-0000-4000-8000-000000000072'$$),
  ('card_type_archive', 130,
    $$update public.card_type set is_archived = true where id = 'e7060000-0000-4000-8000-000000000072'$$,
    $$select is_archived::text from public.card_type where id = 'e7060000-0000-4000-8000-000000000072'$$),
  ('pipeline_insert', 140,
    $$insert into public.pipeline (name, object_card_type_id)
      select 'Карт6 новый пайплайн', id from public.card_type where name = 'MP asset'$$,
    $$select count(*)::text from public.pipeline where name = 'Карт6 новый пайплайн'$$),
  ('pipeline_rename', 150,
    $$update public.pipeline set name = 'Карт6 Пайплайн переименован' where id = 'e7060000-0000-4000-8000-000000000061'$$,
    $$select name from public.pipeline where id = 'e7060000-0000-4000-8000-000000000061'$$),
  ('pipeline_archive', 160,
    $$update public.pipeline set is_archived = true where id = 'e7060000-0000-4000-8000-000000000062'$$,
    $$select is_archived::text from public.pipeline where id = 'e7060000-0000-4000-8000-000000000062'$$),
  ('pipeline_stage_insert', 170,
    $$insert into public.pipeline_stage (pipeline_id, card_type_id, position)
      values ('e7060000-0000-4000-8000-000000000061', 'e7060000-0000-4000-8000-000000000073', 30)$$,
    $$select count(*)::text from public.pipeline_stage
      where pipeline_id = 'e7060000-0000-4000-8000-000000000061' and card_type_id = 'e7060000-0000-4000-8000-000000000073'$$),
  ('pipeline_stage_update', 180,
    $$update public.pipeline_stage set position = 999
      where pipeline_id = 'e7060000-0000-4000-8000-000000000061' and card_type_id = 'e7060000-0000-4000-8000-000000000074'$$,
    $$select position::text from public.pipeline_stage
      where pipeline_id = 'e7060000-0000-4000-8000-000000000061' and card_type_id = 'e7060000-0000-4000-8000-000000000074'$$),
  ('pipeline_stage_delete', 190,
    $$delete from public.pipeline_stage
      where pipeline_id = 'e7060000-0000-4000-8000-000000000061' and card_type_id = 'e7060000-0000-4000-8000-000000000075'$$,
    $$select count(*)::text from public.pipeline_stage
      where pipeline_id = 'e7060000-0000-4000-8000-000000000061' and card_type_id = 'e7060000-0000-4000-8000-000000000075'$$),
  -- Карточки шага 2.
  ('card_create', 200,
    $$select public.card_create('e7060000-0000-4000-8000-000000000011', 'Карт6 новая карточка',
      (select id from public.card_type where name = 'MP asset'))$$,
    $$select count(*)::text from public.card where name = 'Карт6 новая карточка'$$),
  ('card_add_stage', 210,
    $$select public.card_add_stage('f7060000-0000-4000-8000-000000000001',
      (select id from public.card_type where name = 'Dmg'))$$,
    $$select count(*)::text from public.card where parent_id = 'f7060000-0000-4000-8000-000000000001'$$),
  ('card_update', 220,
    $$select public.card_update('f7060000-0000-4000-8000-000000000005', 'k05 переименован',
      'e7060000-0000-4000-8000-000000000012')$$,
    $$select name from public.card where id = 'f7060000-0000-4000-8000-000000000005'$$),
  ('card_set_cell', 230,
    $$select public.card_set_cell('f7060000-0000-4000-8000-000000000007', 'c7060000-0000-4000-8000-000000000001')$$,
    $$select coalesce(cell_id::text, 'нет') from public.card where id = 'f7060000-0000-4000-8000-000000000007'$$),
  ('card_set_assignee', 240,
    $$select public.card_set_assignee('f7060000-0000-4000-8000-000000000003', 'b7060000-0000-4000-8000-000000000006')$$,
    $$select coalesce(assignee_id::text, 'нет') from public.card where id = 'f7060000-0000-4000-8000-000000000003'$$),
  ('card_set_reviewer', 250,
    $$select public.card_set_reviewer('f7060000-0000-4000-8000-000000000003', 'b7060000-0000-4000-8000-000000000005')$$,
    $$select coalesce(reviewer_id::text, 'нет') from public.card where id = 'f7060000-0000-4000-8000-000000000003'$$),
  ('card_add_member', 260,
    $$select public.card_add_member('f7060000-0000-4000-8000-000000000002', 'b7060000-0000-4000-8000-000000000008', 'watcher')$$,
    $$select count(*)::text from public.card_member where card_id = 'f7060000-0000-4000-8000-000000000002'$$),
  ('card_remove_member', 270,
    $$select public.card_remove_member('f7060000-0000-4000-8000-000000000004', 'b7060000-0000-4000-8000-000000000007')$$,
    $$select count(*)::text from public.card_member where card_id = 'f7060000-0000-4000-8000-000000000004'$$),
  -- Постоянная карточка части C.
  ('card_set_standing', 280,
    $$select public.card_set_standing('f7060000-0000-4000-8000-000000000020', true)$$,
    $$select is_standing::text from public.card where id = 'f7060000-0000-4000-8000-000000000020'$$),
  -- Начать за ответственного и перетащить на доске (PM проекта, 20261128120000).
  ('card_take', 290,
    $$select public.card_take('f7060000-0000-4000-8000-000000000005')$$,
    $$select status_id::text from public.card where id = 'f7060000-0000-4000-8000-000000000005'$$),
  ('card_move', 300,
    $$select public.card_move('f7060000-0000-4000-8000-000000000006', (select id from public.status where name = 'In Progress'))$$,
    $$select status_id::text from public.card where id = 'f7060000-0000-4000-8000-000000000006'$$),
  ('card_requeue', 310,
    $$select public.card_requeue('f7060000-0000-4000-8000-000000000004')$$,
    $$select status_id::text from public.card where id = 'f7060000-0000-4000-8000-000000000004'$$);

grant select, update on t.write_case to authenticated;

-- Значение проверки (под postgres: RLS не мешает).
create function t.peek(p_query text) returns text language plpgsql as $$
declare
  v text;
begin
  execute p_query into v;
  return v;
end
$$;

-- Под ролью того, кто пробует: все записи по порядку; итог — в bot_code или web_code.
create function t.attempt_all(p_channel text) returns void language plpgsql as $$
declare
  c record;
begin
  for c in select * from t.write_case order by ord loop
    if p_channel = 'bot' then
      update t.write_case set bot_code = t.try(c.stmt) where key = c.key;
    else
      update t.write_case set web_code = t.try(c.stmt) where key = c.key;
    end if;
  end loop;
end
$$;
grant execute on function t.attempt_all(text) to authenticated;

update t.write_case set baseline = t.peek(probe);
select is((select count(*)::int from t.write_case where baseline is null), 0, 'у каждой записи есть что проверять');

-- 62 утверждения — строки двух запросов select ниже: каждый даёт по утверждению на каждую из 31 записи

-- Через бота: ни одна запись не прошла.
select t.bot(2);
select is(format('%s / %s / %s', private.request_via(), private.current_person_id(), private.has_role('pm')::text),
  format('bot / %s / true', t.pid(2)), 'запрос идёт через бота от PM, и роль PM через бота действует');
select t.attempt_all('bot');
reset role;
select is(t.peek(probe), baseline, format('PM через бота не может: %s [%s]', key, bot_code))
from t.write_case order by ord;

-- В вебе: каждая запись проходит (проверка смотрит туда, куда надо).
select t.web(2);
select t.attempt_all('web');
reset role;
select isnt(t.peek(probe), baseline, format('PM в вебе может: %s [%s]', key, web_code))
from t.write_case order by ord;

-- Синтаксическая ошибка или неизвестное имя прошли бы как «запрет» впустую.
select is((select string_agg(key || ':' || bot_code, ', ') from t.write_case
  where (bot_code like '42%' and bot_code <> '42501') or bot_code like '22%' or bot_code = 'P0001'), null::text,
  'каждая попытка через бота — рабочий запрос: без синтаксических ошибок и неизвестных имён');

-- Что PM через бота может: «On hold» и архив.
select t.bot(2);
select is(t.try(format($$select public.card_hold(%L, 'ждём клиента')$$, t.k(2))), 'ok', 'PM через бота ставит «On hold»');
select is(t.try(format($$select public.card_archive(%L)$$, t.k(6))), 'ok', 'PM через бота убирает в архив');
select is(public.whoami() -> 'permissions', '["hold_cards", "archive_cards", "edit_project_time"]'::jsonb,
  'через бота у PM только «On hold», архив и (с части C) правка времени своих проектов');
select t.web(2);
select is(public.whoami() -> 'permissions',
  '["edit_dictionaries", "manage_projects", "create_cards", "distribute_cards", "assign_cards", "hold_cards", "archive_cards", "log_time_web", "edit_project_time"]'::jsonb,
  'в вебе у PM все его действия');
reset role;
update public.role_permission set enabled = false where role_key = 'pm' and permission_key = 'hold_cards';
select t.bot(2);
select is(t.try(format($$select public.card_hold(%L, 'ждём')$$, t.k(3))), 'action_denied',
  'снятая галочка снимает «On hold» у PM и через бота');
reset role;

-- Канал действия зашит: Founder его не меняет.
select t.web(1);
select is(t.try($$update public.permission set via_bot = true where key = 'edit_dictionaries'$$), '42501',
  'Founder не переключает, работает ли действие через бота');
reset role;

select * from finish();
rollback;
