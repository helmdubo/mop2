-- Кто какие карточки видит, по ролям, в вебе и через бота. Вместе с карточкой — её история статусов
-- и «On hold» и её участники; очередь бота — только Founder.
-- Тест строит свои выдуманные данные и не зависит от файла сидов (в CI он тоже загружен).
begin;

create extension if not exists pgtap with schema extensions;

select plan(40);

-- ---------------------------------------------------------------------------------------------
-- Помощники
-- ---------------------------------------------------------------------------------------------

create schema t;
grant usage on schema t to authenticated, anon;

-- Выдуманные идентификаторы этого файла: человек n, его учётная запись входа и Discord, ячейка n,
-- карточка n. Учётная запись бота — t.uid(99).
create function t.uid(n int) returns uuid language sql immutable
  as $$ select format('a7000000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.pid(n int) returns uuid language sql immutable
  as $$ select format('b7000000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.cell(n int) returns uuid language sql immutable
  as $$ select format('c7000000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.k(n int) returns uuid language sql immutable
  as $$ select format('f7000000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.dc(n int) returns text language sql immutable
  as $$ select '7000000000000000' || lpad(n::text, 2, '0') $$;
create function t.proj() returns uuid language sql immutable
  as $$ select 'e7000000-0000-4000-8000-000000000001'::uuid $$;
create function t.lane(n int) returns uuid language sql immutable
  as $$ select format('e7000000-0000-4000-8000-%s', lpad((10 + n)::text, 12, '0'))::uuid $$;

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
select t.uid(n), format('p%s@cards0.example', n) from unnest(array[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 99]) n;

insert into public.cell (id, name) values
  (t.cell(1), 'Карт0 Альфа'), (t.cell(2), 'Карт0 Бета'), (t.cell(3), 'Карт0 Гамма');

insert into public.person (id, display_name, country_code, timezone)
select t.pid(n), 'Карт0 человек ' || n, 'RU', 'Europe/Moscow' from generate_series(1, 12) n;

insert into public.person_contact (person_id, email, discord_user_id, user_id)
select t.pid(n), format('p%s@cards0.example', n), t.dc(n), t.uid(n) from generate_series(1, 12) n;

insert into public.bot_account (user_id, name) values (t.uid(99), 'Карт0 бот');

insert into public.role_assignment (person_id, role_key, cell_id, valid_from) values
  (t.pid(1), 'founder', null, '2026-01-01'),
  (t.pid(2), 'pm', null, '2026-01-01'),
  (t.pid(3), 'team_lead', null, '2026-01-01'),
  (t.pid(4), 'cell_lead', t.cell(1), '2026-01-01'),
  (t.pid(5), 'cell_lead', t.cell(2), '2026-01-01'),
  (t.pid(6), 'artist', t.cell(1), '2026-01-01'),
  (t.pid(7), 'artist', t.cell(1), '2026-01-01'),
  (t.pid(8), 'artist', t.cell(2), '2026-01-01');

insert into public.project (id, name, kind) values (t.proj(), 'Карт0 Проект', 'client');
insert into public.lane (id, project_id, name) values
  (t.lane(1), t.proj(), 'Карт0 Промзона'), (t.lane(2), t.proj(), 'Карт0 Порт');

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

select is((select web_allowed from public.role where key = 'artist'), true,
  'флаг веба у художника включила ветка веба (миграция 20261127120000), видимость карточек от него не зависит');

-- Художник: свои карточки и объект над своей стадией, но не соседние стадии.
select t.web(6);
select is(t.cards(), 'k01,k02', 'художник в вебе видит свою стадию и объект над ней, без соседних стадий');
select is(t.n(format('select distinct card_id from public.status_change where card_id in (%L, %L, %L, %L)',
  t.k(1), t.k(2), t.k(3), t.k(4))), 2, 'художник видит историю статусов только этих двух карточек');
select is(t.n('select 1 from public.bot_job'), 0, 'художник не видит очередь бота');
select t.bot(6);
select is(t.cards(), 'k01,k02', 'художник через бота видит то же, что в вебе');
select t.bot(8);
select is(t.cards(), 'k01,k04,k05,k06', 'художник другой ячейки: свои карточки и объект над своей стадией');
reset role;

-- Cell Lead: своя ячейка, карточки, где он проверяющий, и объекты над ними; не соседняя ячейка.
select t.web(4);
select is(t.cards(), 'k01,k02,k03,k06',
  'Cell Lead видит карточки своей ячейки и карточку другой ячейки, где он проверяющий, но не стадию соседней ячейки');
select t.bot(4);
select is(t.cards(), 'k01,k02,k03,k06', 'Cell Lead через бота видит то же');
select t.web(5);
select is(t.cards(), 'k01,k04,k05,k06',
  'лид второй ячейки видит свою ячейку и объект над её стадией, но не стадии первой ячейки');
reset role;

-- Team Lead, PM, Founder — всё; через бота из них работает только PM.
select t.web(3);
select is(t.cards(), 'k01,k02,k03,k04,k05,k06,k07', 'Team Lead видит все карточки');
select t.web(2);
select is(t.cards(), 'k01,k02,k03,k04,k05,k06,k07', 'PM видит все карточки');
select is(t.n('select 1 from public.bot_job'), 0, 'PM не видит очередь бота');
select t.web(1);
select is(t.cards(), 'k01,k02,k03,k04,k05,k06,k07', 'Founder видит все карточки');
select is(t.n(format('select 1 from public.bot_job where card_id in (%L, %L, %L, %L)',
  t.k(1), t.k(5), t.k(6), t.k(7))), 4, 'Founder видит очередь бота: треды для объектов и стадии без оболочки');
select t.bot(2);
select is(t.cards(), 'k01,k02,k03,k04,k05,k06,k07', 'PM через бота видит все карточки');
select t.bot(3);
select is(t.cards(), '', 'Team Lead через бота не видит ничего');
select t.bot(1);
select is(t.cards(), '', 'Founder через бота не видит ничего');
select t.web(9);
select is(t.cards(), '', 'вошедший без роли не видит ничего');
select t.botself();
select is(t.cards(), '', 'сам бот без человека не видит карточек');
reset role;

select t.logout();
set local role anon;
select is(t.cards(), '', 'без входа не видно ничего');
reset role;

-- «On hold» и участники идут за карточкой.
select t.web(2);
select public.card_hold(t.k(2), 'ждём референс');
select public.card_hold(t.k(3), 'ждём клиента');
select public.card_add_member(t.k(3), t.pid(8), 'watcher');
reset role;
select t.web(6);
select is(t.n(format('select 1 from public.on_hold_change where card_id in (%L, %L)', t.k(2), t.k(3))), 1,
  'художник видит историю «On hold» только своей карточки');
select is(t.n(format('select 1 from public.card_member where card_id = %L', t.k(3))), 0,
  'художник не видит участников чужой карточки');
select t.web(8);
select is(t.n(format('select 1 from public.card_member where card_id = %L', t.k(3))), 1,
  'наблюдатель видит строку своего участия');
reset role;

-- Писать в таблицы напрямую не может никто: только действия.
select t.web(1);
select is(t.try(format($$insert into public.card (project_id, lane_id, card_type_id, name, status_id)
  values (%L, %L, %L, 'взлом', %L)$$, t.proj(), t.lane(1), t.k(1), t.k(1))), '42501',
  'Founder не вставляет карточку в таблицу напрямую');
select is(t.try(format($$update public.card set name = 'взлом' where id = %L$$, t.k(2))), '42501',
  'Founder не меняет карточку напрямую');
select is(t.try(format($$delete from public.card where id = %L$$, t.k(2))), '42501',
  'карточку не удаляет никто');
select is(t.try(format($$insert into public.card_member (card_id, person_id, kind) values (%L, %L, 'watcher')$$,
  t.k(2), t.pid(9))), '42501', 'участника не вставить в таблицу напрямую');
select is(t.try($$insert into public.bot_job (kind, card_id) select 'post_message', id from public.card limit 1$$),
  '42501', 'задание бота не вставить напрямую');
reset role;

-- Вычисляемые поля можно вызвать как /rpc/<имя> со строкой, собранной самим вызывающим (API собирает
-- её из JSON). О карточке, которую человек не видит, ответ тот же, что о несуществующей.
create function t.leak(p_id uuid)
returns text
language plpgsql
as $$
declare
  v_reviewer text;
  v_board_by_id text;
  v_board_by_parent text;
  v_status text;
begin
  v_reviewer := public.current_reviewer_id(jsonb_populate_record(null::public.card, jsonb_build_object('id', p_id)));
  v_board_by_id := public.is_on_board(jsonb_populate_record(null::public.card, jsonb_build_object('id', p_id)));
  v_board_by_parent := public.is_on_board(jsonb_populate_record(null::public.card,
    jsonb_build_object('id', gen_random_uuid(), 'parent_id', p_id)));
  v_status := public.effective_status_id(jsonb_populate_record(null::public.card,
    jsonb_build_object('id', p_id, 'status_id', p_id)));
  return concat_ws('/', coalesce(v_reviewer, '-'), coalesce(v_board_by_id, '-'),
    coalesce(v_board_by_parent, '-'), coalesce(v_status, '-'));
exception when others then
  return sqlstate;
end
$$;
grant execute on function t.leak(uuid) to authenticated, anon;

select t.web(9);
select is(t.leak(t.k(3)), '-/-/-/-', 'вошедший без роли через /rpc ничего не узнаёт о карточке');
select is(t.leak(t.k(3)), t.leak(gen_random_uuid()), '… ответ тот же, что о несуществующей');
select t.web(6);
select is(t.leak(t.k(3)), '-/-/-/-', 'художник, который не на карточке, через /rpc ничего о ней не узнаёт');
select is(t.leak(t.k(3)), t.leak(gen_random_uuid()), '… ответ тот же, что о несуществующей');
select t.web(5);
select is(t.leak(t.k(3)), '-/-/-/-', 'лид соседней ячейки через /rpc ничего не узнаёт о карточке');
select is(t.leak(t.k(3)), t.leak(gen_random_uuid()), '… ответ тот же, что о несуществующей');
select t.web(4);
select is(t.leak(t.k(3)), format('%s/true/-/%s', t.pid(4), t.status_id('New')),
  'лид ячейки карточки получает проверяющего, «на доске» и статус');
reset role;
select t.logout();
set local role anon;
-- Каждый вызов — отдельным запросом (execute), как в API: PL/pgSQL в одной транзакции переиспользует
-- уже проверенное выражение и проверку прав повторно не делает.
select is(
  array[
    t.try(format($$select public.current_reviewer_id(jsonb_populate_record(null::public.card, %L::jsonb))$$,
      jsonb_build_object('id', t.k(3)))),
    t.try(format($$select public.is_on_board(jsonb_populate_record(null::public.card, %L::jsonb))$$,
      jsonb_build_object('id', t.k(3)))),
    t.try(format($$select public.effective_status_id(jsonb_populate_record(null::public.card, %L::jsonb))$$,
      jsonb_build_object('id', t.k(3))))
  ],
  array['42501', '42501', '42501'], 'без входа вычисляемые поля не вызвать');
select is(
  array[
    t.try(format($$select public.card_create(%L, 'anon', %L)$$, t.lane(1), t.k(1))),
    t.try(format($$select public.card_take(%L)$$, t.k(2))),
    t.try(format($$select public.card_set_status(%L, %L)$$, t.k(2), t.k(2))),
    t.try(format($$select public.card_hold(%L, 'x')$$, t.k(2))),
    t.try(format($$select public.card_archive(%L)$$, t.k(2))),
    t.try(format($$select public.card_set_assignee(%L, %L)$$, t.k(2), t.pid(6))),
    t.try(format($$select public.card_add_member(%L, %L, 'watcher')$$, t.k(2), t.pid(6))),
    t.try(format($$select public.project_set_pm(%L, %L)$$, t.proj(), t.pid(2)))
  ],
  array['42501', '42501', '42501', '42501', '42501', '42501', '42501', '42501'],
  'без входа ни одно действие с карточками не вызвать');
reset role;

-- Роль, которая ещё не началась, ничего не открывает.
insert into public.role_assignment (person_id, role_key, cell_id, valid_from) values
  (t.pid(10), 'pm', null, '2099-01-01');
select t.web(10);
select is(t.cards(), '', 'человек с ролью, которая ещё не началась, карточек не видит');
select is(t.try(format($$select public.card_hold(%L, 'рано')$$, t.k(2))), 'card_not_found', '… и действовать с ними не может');
reset role;

-- Бывший сотрудник теряет видимость, даже если роль не закрыта.
update public.person set status = 'former' where id = t.pid(6);
select t.web(6);
select is(t.cards(), '', 'бывший сотрудник не видит своих карточек');
reset role;

select * from finish();
rollback;
