-- Завести объект со стадиями и править карточки: кто может (галочка create_cards, Cell Lead в своей
-- ячейке), только в вебе; правила дерева; задание боту на тред.
-- Тест строит свои выдуманные данные и не зависит от файла сидов (в CI он тоже загружен).
begin;

create extension if not exists pgtap with schema extensions;

select plan(47);

-- ---------------------------------------------------------------------------------------------
-- Помощники
-- ---------------------------------------------------------------------------------------------

create schema t;
grant usage on schema t to authenticated, anon;

-- Выдуманные идентификаторы этого файла: человек n, его учётная запись входа и Discord, ячейка n,
-- карточка n. Учётная запись бота — t.uid(99).
create function t.uid(n int) returns uuid language sql immutable
  as $$ select format('a7010000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.pid(n int) returns uuid language sql immutable
  as $$ select format('b7010000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.cell(n int) returns uuid language sql immutable
  as $$ select format('c7010000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.k(n int) returns uuid language sql immutable
  as $$ select format('f7010000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.dc(n int) returns text language sql immutable
  as $$ select '7100000000000000' || lpad(n::text, 2, '0') $$;
create function t.proj() returns uuid language sql immutable
  as $$ select 'e7010000-0000-4000-8000-000000000001'::uuid $$;
create function t.lane(n int) returns uuid language sql immutable
  as $$ select format('e7010000-0000-4000-8000-%s', lpad((10 + n)::text, 12, '0'))::uuid $$;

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
select t.uid(n), format('p%s@cards1.example', n) from unnest(array[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 99]) n;

insert into public.cell (id, name) values
  (t.cell(1), 'Карт1 Альфа'), (t.cell(2), 'Карт1 Бета'), (t.cell(3), 'Карт1 Гамма');

insert into public.person (id, display_name, country_code, timezone)
select t.pid(n), 'Карт1 человек ' || n, 'RU', 'Europe/Moscow' from generate_series(1, 12) n;

insert into public.person_contact (person_id, email, discord_user_id, user_id)
select t.pid(n), format('p%s@cards1.example', n), t.dc(n), t.uid(n) from generate_series(1, 12) n;

insert into public.bot_account (user_id, name) values (t.uid(99), 'Карт1 бот');

insert into public.role_assignment (person_id, role_key, cell_id, valid_from) values
  (t.pid(1), 'founder', null, '2026-01-01'),
  (t.pid(2), 'pm', null, '2026-01-01'),
  (t.pid(3), 'team_lead', null, '2026-01-01'),
  (t.pid(4), 'cell_lead', t.cell(1), '2026-01-01'),
  (t.pid(5), 'cell_lead', t.cell(2), '2026-01-01'),
  (t.pid(6), 'artist', t.cell(1), '2026-01-01'),
  (t.pid(7), 'artist', t.cell(1), '2026-01-01'),
  (t.pid(8), 'artist', t.cell(2), '2026-01-01');

insert into public.project (id, name, kind) values (t.proj(), 'Карт1 Проект', 'client');
insert into public.lane (id, project_id, name) values
  (t.lane(1), t.proj(), 'Карт1 Промзона'), (t.lane(2), t.proj(), 'Карт1 Порт');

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

-- Объект по пайплайну: стадии «по умолчанию» создаются тем же действием.
select t.web(2);
select is(t.try(format($$select public.card_create(%L, 'pm-obj', null, %L, %L)$$,
  t.lane(1), t.pipeline_id('Midpoly asset'), t.cell(1))), 'ok', 'PM заводит объект по пайплайну');
select is(t.try(format($$select public.card_create(%L, 'pm-pick', null, %L, %L, array[%L, %L]::uuid[])$$,
  t.lane(1), t.pipeline_id('Midpoly asset'), t.cell(1), t.type_id('Atlas'), t.type_id('lod00'))), 'ok',
  'PM заводит объект с выбранными стадиями');
select is(t.try(format($$select public.card_create(%L, 'pm-bare', null, %L, null, array[]::uuid[])$$,
  t.lane(2), t.pipeline_id('Midpoly asset'))), 'ok', 'PM заводит объект без стадий и без ячейки');
select is(t.try(format($$select public.card_create(%L, 'pm-solo', %L)$$, t.lane(1), t.type_id('lods/cls'))), 'ok',
  'PM заводит стадию без оболочки');
select is(t.try(format($$select public.card_create(%L, 'pm-daily', %L)$$, t.lane(1), t.type_id('Дейли'))), 'ok',
  'PM заводит задачу');
reset role;

select is(
  (select string_agg(ch.name, ',' order by ch.created_at, ps.position)
   from public.card o join public.card ch on ch.parent_id = o.id
   left join public.pipeline_stage ps on ps.pipeline_id = o.pipeline_id and ps.card_type_id = ch.card_type_id
   where o.name = 'pm-obj'),
  'ref/blockout,lod00,set dressing,lods/cls,Destr,misc',
  'у объекта созданы стадии пайплайна, отмеченные по умолчанию, в порядке пайплайна');
select is(
  (select string_agg(ch.name, ',' order by ps.position)
   from public.card o join public.card ch on ch.parent_id = o.id
   join public.pipeline_stage ps on ps.pipeline_id = o.pipeline_id and ps.card_type_id = ch.card_type_id
   where o.name = 'pm-pick'),
  'lod00,Atlas', 'созданы ровно выбранные стадии, в том числе «по необходимости»');
select is((select count(*)::int from public.card ch join public.card o on o.id = ch.parent_id where o.name = 'pm-bare'),
  0, 'пустой список — объект без стадий');
select is(
  (select array[o.card_type_id::text, o.lane_id::text, ch.lane_id::text, ch.project_id::text, ch.cell_id::text]
   from public.card o join public.card ch on ch.parent_id = o.id where o.name = 'pm-obj' and ch.name = 'lod00'),
  array[t.type_id('MP asset')::text, t.lane(1)::text, t.lane(1)::text, t.proj()::text, t.cell(1)::text],
  'объект получил тип оболочки пайплайна; стадия — тему, проект и ячейку объекта');
select is(
  (select array[s.name, sc.via, sc.actor_person_id::text]
   from public.card c join public.status s on s.id = c.status_id
   join public.status_change sc on sc.card_id = c.id and sc.from_status_id is null
   where c.name = 'pm-obj'),
  array['New', 'web', t.pid(2)::text], 'новая карточка встаёт в первый статус очереди, это записано в историю');
select is(
  (select string_agg(c.name, ',' order by c.name) from public.bot_job j join public.card c on c.id = j.card_id
   where c.name like 'pm-%' and j.kind = 'create_thread'),
  'pm-bare,pm-obj,pm-pick,pm-solo', 'тред заказан для объектов и стадии без оболочки, но не для задачи и не для стадий объекта');

-- Кто ещё заводит.
select t.web(3);
select is(t.try(format($$select public.card_create(%L, 'tl-obj', null, %L, %L)$$,
  t.lane(1), t.pipeline_id('Unique asset'), t.cell(2))), 'ok', 'Team Lead заводит объект');
select t.web(1);
select is(t.try(format($$select public.card_create(%L, 'f-obj', %L)$$, t.lane(1), t.type_id('MP asset'))), 'ok',
  'Founder заводит объект (галочка включена)');
select t.web(4);
select is(t.try(format($$select public.card_create(%L, 'lead-obj', null, %L, %L)$$,
  t.lane(1), t.pipeline_id('Midpoly asset'), t.cell(1))), 'ok', 'Cell Lead заводит объект в своей ячейке');
select is(t.try(format($$select public.card_create(%L, 'lead-other', %L, null, %L)$$,
  t.lane(1), t.type_id('MP asset'), t.cell(2))), 'action_denied', 'Cell Lead не заводит карточку в чужую ячейку');
select is(t.try(format($$select public.card_create(%L, 'lead-none', %L)$$, t.lane(1), t.type_id('MP asset'))),
  'action_denied', 'Cell Lead не заводит карточку без ячейки');
select t.web(6);
select is(t.try(format($$select public.card_create(%L, 'art', %L, null, %L)$$, t.lane(1), t.type_id('MP asset'), t.cell(1))),
  'action_denied', 'художник не заводит карточки');
reset role;

-- Через бота — только веб, какой бы ни была роль.
select t.bot(6);
select is(t.try(format($$select public.card_create(%L, 'art-bot', %L, null, %L)$$, t.lane(1), t.type_id('MP asset'), t.cell(1))),
  'web_only', 'художник через бота: заводить карточки — только в вебе');
select t.bot(4);
select is(t.try(format($$select public.card_create(%L, 'lead-bot', %L, null, %L)$$, t.lane(1), t.type_id('MP asset'), t.cell(1))),
  'web_only', 'Cell Lead через бота не заводит карточку даже в своей ячейке');
select is(t.try(format($$select public.card_add_stage(%L, %L)$$, t.k(1), t.type_id('Dmg'))), 'web_only',
  'Cell Lead через бота не добавляет стадию');
select is(t.try(format($$select public.card_update(%L, 'бот', %L)$$, t.k(2), t.lane(1))), 'web_only',
  'Cell Lead через бота не переименовывает карточку');
select t.bot(2);
select is(t.try(format($$select public.card_create(%L, 'pm-bot', %L)$$, t.lane(1), t.type_id('MP asset'))),
  'web_only', 'PM через бота не заводит карточки');
reset role;
select is((select count(*)::int from public.card where name like '%-bot' or name = 'бот'), 0,
  'ни одна попытка через бота ничего не создала и не переименовала');

-- Добавить стадию.
select t.web(4);
select is(t.try(format($$select public.card_add_stage(%L, %L)$$, t.k(1), t.type_id('Dmg'))), 'ok',
  'Cell Lead добавляет стадию к объекту своей ячейки');
select t.web(5);
select is(t.try(format($$select public.card_add_stage(%L, %L)$$, t.k(1), t.type_id('Atlas'))), 'action_denied',
  'лид соседней ячейки видит объект над своей стадией, но стадию к нему не добавляет');
select is(t.try(format($$select public.card_add_stage(%L, %L)$$, t.k(3), t.type_id('Atlas'))), 'card_not_found',
  'карточку, которую лид не видит, база называет ненайденной');
select t.web(2);
select is(t.try(format($$select public.card_add_stage(%L, %L)$$, t.k(2), t.type_id('Atlas'))), 'card_parent_invalid',
  'к стадии стадию не добавить: глубина — два уровня');
select is(t.try(format($$select public.card_add_stage(%L, %L)$$, t.k(1), t.type_id('MP asset'))), 'card_type_kind_mismatch',
  'стадией может быть только тип-стадия');
select is(t.try(format($$select public.card_create(%L, 'pm-daily-stages', %L, null, null, array[%L]::uuid[])$$,
  t.lane(1), t.type_id('Дейли'), t.type_id('lod00'))), 'card_parent_invalid', 'у задачи стадий не бывает');
select is(t.try(format($$select public.card_create(%L, 'pm-mismatch', %L, %L)$$,
  t.lane(1), t.type_id('Unique asset'), t.pipeline_id('Midpoly asset'))), 'card_type_kind_mismatch',
  'тип объекта должен совпадать с оболочкой пайплайна');
reset role;
update public.lane set is_archived = true where id = t.lane(2);
select t.web(2);
select is(t.try(format($$select public.card_create(%L, 'pm-archived-lane', %L)$$, t.lane(2), t.type_id('MP asset'))),
  'reference_archived', 'в тему из архива карточку не завести');
reset role;
update public.lane set is_archived = false where id = t.lane(2);

-- Дерево проверяет и прямой запрос (мимо функций).
select throws_ok(format($$insert into public.card (project_id, lane_id, parent_id, card_type_id, name, status_id)
  values (%L, %L, %L, %L, 'третий уровень', %L)$$, t.proj(), t.lane(1), t.k(2), t.type_id('Dmg'), t.status_id('New')),
  '23514', 'card_parent_invalid', 'третьего уровня дерева нет даже при прямом запросе');
select throws_ok(format($$insert into public.card (project_id, lane_id, parent_id, card_type_id, name, status_id)
  values (%L, %L, %L, %L, 'под задачей', %L)$$, t.proj(), t.lane(1), t.k(6), t.type_id('Dmg'), t.status_id('New')),
  '23514', 'card_parent_invalid', 'стадия висит только на объекте');
select throws_ok(format($$insert into public.card (project_id, lane_id, parent_id, card_type_id, name, status_id)
  values (%L, %L, %L, %L, 'объект под объектом', %L)$$, t.proj(), t.lane(1), t.k(1), t.type_id('MP asset'), t.status_id('New')),
  '23514', 'card_type_kind_mismatch', 'под объектом — только тип-стадия');

-- Править: название и тема; стадии переезжают вместе с объектом.
select t.web(4);
select is(t.try(format($$select public.card_update(%L, 'k02 новое', %L)$$, t.k(2), t.lane(1))), 'ok',
  'Cell Lead переименовывает стадию своей ячейки');
select is(t.try(format($$select public.card_update(%L, 'k02', %L)$$, t.k(2), t.lane(2))), 'card_parent_invalid',
  'стадию отдельно от объекта в другую тему не перенести');
select t.web(6);
select is(t.try(format($$select public.card_update(%L, 'художник', %L)$$, t.k(2), t.lane(1))), 'action_denied',
  'художник свою карточку не переименовывает');
select t.web(2);
select is(t.try(format($$select public.card_update(%L, 'k01', %L)$$, t.k(1), t.lane(2))), 'ok',
  'PM переносит объект в другую тему');
reset role;
select is((select string_agg(distinct lane_id::text, ',') from public.card where id = t.k(1) or parent_id = t.k(1)),
  t.lane(2)::text, 'стадии объекта переехали в новую тему вместе с ним');
select is((select name from public.card where id = t.k(2)), 'k02 новое', 'название стадии поменялось');

-- Пустая тема — оставить как есть; тема другого проекта и плохое название — машинные коды.
insert into public.project (id, name, kind) values ('e7010000-0000-4000-8000-000000000091', 'Карт1 Другой', 'client');
insert into public.lane (id, project_id, name) values
  ('e7010000-0000-4000-8000-000000000093', 'e7010000-0000-4000-8000-000000000091', 'Карт1 Чужая тема');
select t.web(2);
select is(t.try(format($$select public.card_update(%L, 'k02 ещё новее', null)$$, t.k(2))), 'ok',
  'без темы карточка переименовывается и остаётся в своей теме');
select is(t.try(format($$select public.card_update(%L, null, null)$$, t.k(2))), 'ok', 'без названия и темы ничего не меняется');
select is(t.try(format($$select public.card_update(%L, null, 'e7010000-0000-4000-8000-000000000093')$$, t.k(5))),
  'lane_other_project', 'в тему другого проекта карточку не перенести');
select is(t.try(format($$select public.card_update(%L, '   ', null)$$, t.k(5))), 'card_name_invalid', 'пустое название не сохраняется');
select is(t.try(format($$select public.card_update(%L, %L, null)$$, t.k(5), repeat('я', 201))), 'card_name_invalid',
  'слишком длинное название не сохраняется');
select is(t.try(format($$select public.card_create(%L, '  ', %L)$$, t.lane(1), t.type_id('MP asset'))), 'card_name_invalid',
  'карточку без названия не завести');
reset role;
select is((select array[name, lane_id::text] from public.card where id = t.k(2)), array['k02 ещё новее', t.lane(2)::text],
  'стадия переименована и осталась в теме объекта');

select * from finish();
rollback;
