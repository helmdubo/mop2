-- Статусы: между категориями — только действием, внутри категории — свободно; каждая смена пишется
-- в историю, история только дописывается. Статус объекта со стадиями выводится из стадий.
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
  as $$ select format('a7030000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.pid(n int) returns uuid language sql immutable
  as $$ select format('b7030000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.cell(n int) returns uuid language sql immutable
  as $$ select format('c7030000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.k(n int) returns uuid language sql immutable
  as $$ select format('f7030000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.dc(n int) returns text language sql immutable
  as $$ select '7300000000000000' || lpad(n::text, 2, '0') $$;
create function t.proj() returns uuid language sql immutable
  as $$ select 'e7030000-0000-4000-8000-000000000001'::uuid $$;
create function t.lane(n int) returns uuid language sql immutable
  as $$ select format('e7030000-0000-4000-8000-%s', lpad((10 + n)::text, 12, '0'))::uuid $$;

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
select t.uid(n), format('p%s@cards3.example', n) from unnest(array[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 99]) n;

insert into public.cell (id, name) values
  (t.cell(1), 'Карт3 Альфа'), (t.cell(2), 'Карт3 Бета'), (t.cell(3), 'Карт3 Гамма');

insert into public.person (id, display_name, country_code, timezone)
select t.pid(n), 'Карт3 человек ' || n, 'RU', 'Europe/Moscow' from generate_series(1, 12) n;

insert into public.person_contact (person_id, email, discord_user_id, user_id)
select t.pid(n), format('p%s@cards3.example', n), t.dc(n), t.uid(n) from generate_series(1, 12) n;

insert into public.bot_account (user_id, name) values (t.uid(99), 'Карт3 бот');

insert into public.role_assignment (person_id, role_key, cell_id, valid_from) values
  (t.pid(1), 'founder', null, '2026-01-01'),
  (t.pid(2), 'pm', null, '2026-01-01'),
  (t.pid(3), 'team_lead', null, '2026-01-01'),
  (t.pid(4), 'cell_lead', t.cell(1), '2026-01-01'),
  (t.pid(5), 'cell_lead', t.cell(2), '2026-01-01'),
  (t.pid(6), 'artist', t.cell(1), '2026-01-01'),
  (t.pid(7), 'artist', t.cell(1), '2026-01-01'),
  (t.pid(8), 'artist', t.cell(2), '2026-01-01');

insert into public.project (id, name, kind) values (t.proj(), 'Карт3 Проект', 'client');
insert into public.lane (id, project_id, name) values
  (t.lane(1), t.proj(), 'Карт3 Промзона'), (t.lane(2), t.proj(), 'Карт3 Порт');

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

insert into public.status (name, category, position, is_archived) values
  ('Карт Ждёт', 'queue', 15, false),
  ('Карт Полировка', 'work', 25, false),
  ('Карт Старый', 'work', 26, true),
  ('Карт У клиента', 'review', 35, false);

-- Взять в работу: ответственный, из очереди.
select t.bot(6);
select is(t.try(format($$select public.card_take(%L)$$, t.k(2))), 'ok', 'художник через бота берёт свою карточку в работу');
reset role;
select is((select s.name from public.card c join public.status s on s.id = c.status_id where c.id = t.k(2)), 'In Progress',
  'карточка в первом статусе работы');
select is(
  (select array[f.name, s.name, sc.via, sc.actor_person_id::text]
   from public.status_change sc join public.status f on f.id = sc.from_status_id join public.status s on s.id = sc.to_status_id
   where sc.card_id = t.k(2)),
  array['New', 'In Progress', 'bot', t.pid(6)::text], 'смена записана в историю: из какого, в какой, через бота, от кого');
select t.bot(6);
select is(t.try(format($$select public.card_take(%L)$$, t.k(2))), 'card_not_in_queue', 'начатую карточку второй раз не взять');
select t.bot(7);
select is(t.try(format($$select public.card_take(%L)$$, t.k(2))), 'card_not_found', 'чужую карточку художник не видит и не берёт');
-- За ответственного карточку начинают лид её ячейки и PM её проекта, только в вебе (миграция
-- 20261128120000, подробно — 087_card_move).
select t.bot(4);
select is(t.try(format($$select public.card_take(%L)$$, t.k(3))), 'web_only',
  'лид ячейки через бота за ответственного в работу не берёт: только в вебе');
select t.web(2);
select is(t.try(format($$select public.card_take(%L)$$, t.k(3))), 'action_denied',
  'PM, не поставленный на проект, за ответственного в работу не берёт');
select public.card_hold(t.k(3), 'ждём клиента');
select t.web(7);
select is(t.try(format($$select public.card_take(%L)$$, t.k(3))), 'card_on_hold', 'карточку с «On hold» в работу не взять');
reset role;
select t.web(2);
select public.card_release(t.k(3));
select t.web(7);
select is(t.try(format($$select public.card_take(%L)$$, t.k(3))), 'ok',
  'художник может взять карточку и из веба (база разрешает; веб кнопок не покажет)');
reset role;

-- Объект со стадиями своим статусом не управляет.
update public.card set assignee_id = t.pid(6) where id = t.k(1);
select t.web(6);
select is(t.try(format($$select public.card_take(%L)$$, t.k(1))), 'card_is_shell', 'объект со стадиями в работу не взять');
select is(t.try(format($$select public.card_set_status(%L, %L)$$, t.k(1), t.status_id('Карт Ждёт'))), 'card_is_shell',
  'статус объекта со стадиями вручную не ставится');
reset role;

-- Внутри категории.
select t.bot(6);
select is(t.try(format($$select public.card_set_status(%L, %L)$$, t.k(2), t.status_id('Карт Полировка'))), 'ok',
  'ответственный меняет статус внутри категории «Работа»');
select is(t.try(format($$select public.card_set_status(%L, %L)$$, t.k(2), t.status_id('In Review'))), 'card_wrong_category',
  'в другую категорию статус не переставить: только действием');
select is(t.try(format($$select public.card_set_status(%L, %L)$$, t.k(2), t.status_id('New'))), 'card_wrong_category',
  'и назад в очередь тоже');
select is(t.try(format($$select public.card_set_status(%L, %L)$$, t.k(2), t.status_id('Карт Старый'))), 'status_archived',
  'в статус из архива не переставить');
reset role;
-- Карточка на ревью (переводит туда часть D; здесь — прямым запросом под postgres, без входа).
select t.logout();
update public.card set status_id = t.status_id('In Review') where id = t.k(3);
select is((select via from public.status_change where card_id = t.k(3) order by id desc limit 1), 'system',
  'смена мимо входа записана как системная');
select t.web(7);
select is(t.try(format($$select public.card_set_status(%L, %L)$$, t.k(3), t.status_id('Карт У клиента'))), 'action_denied',
  'после отправки на ревью ответственный статус не меняет');
select t.web(4);
select is(t.try(format($$select public.card_set_status(%L, %L)$$, t.k(3), t.status_id('Карт У клиента'))), 'ok',
  'лид ячейки меняет статус внутри категории «Ревью»');
select t.web(5);
select is(t.try(format($$select public.card_set_status(%L, %L)$$, t.k(4), t.status_id('Карт Ждёт'))), 'ok',
  'лид ячейки меняет статус внутри категории «Очередь»');
select t.web(2);
select is(t.try(format($$update public.card set status_id = %L where id = %L$$, t.status_id('Done'), t.k(2))), '42501',
  'статус не записать в карточку напрямую');
reset role;

-- История статусов только дописывается.
select throws_ok(format($$update public.status_change set via = 'web' where card_id = %L$$, t.k(2)), '42501',
  'history_append_only', 'историю статусов не исправить даже прямым запросом');
select throws_ok(format($$delete from public.status_change where card_id = %L$$, t.k(2)), '42501',
  'history_append_only', 'историю статусов не удалить');
select throws_ok($$truncate public.status_change$$, '42501', 'history_append_only', 'историю статусов не очистить');

-- Объект стоит в столбце своей самой отстающей стадии не в архиве (решение Founder 2026-11-27,
-- миграция 20261127130000). Порядок столбцов: категория, position, название, id. Собственный
-- статус объекта k01 — New; при стадиях не в архиве он не участвует.
-- Статусы этого файла: очередь New (10), «Карт Ждёт» (15, как Ready в сценарии 004); работа
-- In Progress (20), «Карт Полировка» (25), «Карт Старый» (26, в архиве справочника); ревью
-- In Review (30), «Карт У клиента» (35); готово Done (40).
create function t.eff(n int) returns text language sql
  as $$ select s.name from public.card c join public.status s on s.id = public.effective_status_id(c) where c.id = t.k(n) $$;
-- Пример Founder: ref/blockout (k03) — Done, lod00 (k02) — In Progress, set dressing (k04) — New.
update public.card set status_id = t.status_id('Done') where id = t.k(3);
update public.card set status_id = t.status_id('In Progress') where id = t.k(2);
update public.card set status_id = t.status_id('New') where id = t.k(4);
select is(t.eff(1), 'New', 'одна стадия ещё в New — объект в New (пример Founder)');
-- Два столбца очереди.
update public.card set status_id = t.status_id('Карт Ждёт') where id in (t.k(2), t.k(3), t.k(4));
select is(t.eff(1), 'Карт Ждёт', 'все стадии во втором столбце очереди — объект там же, а не в своём New');
update public.card set status_id = t.status_id('New') where id = t.k(4);
select is(t.eff(1), 'New', 'одна стадия осталась в New — объект в New');
-- Два столбца работы.
update public.card set status_id = t.status_id('In Progress') where id = t.k(2);
update public.card set status_id = t.status_id('Карт Полировка') where id in (t.k(3), t.k(4));
select is(t.eff(1), 'In Progress', 'стадии в двух столбцах работы — объект в левом из них');
update public.card set status_id = t.status_id('Карт Полировка') where id = t.k(2);
select is(t.eff(1), 'Карт Полировка', 'все стадии во втором столбце работы — объект там же');
-- Работа, ревью, готово.
update public.card set status_id = t.status_id('In Review') where id = t.k(3);
update public.card set status_id = t.status_id('Done') where id = t.k(4);
select is(t.eff(1), 'Карт Полировка', 'все стадии начаты, одна ещё в работе — объект в её столбце');
update public.card set status_id = t.status_id('Карт У клиента') where id = t.k(2);
select is(t.eff(1), 'In Review', 'все на ревью или готовы — объект в самом левом столбце ревью среди стадий');
update public.card set status_id = t.status_id('Done') where id in (t.k(2), t.k(3));
select is(t.eff(1), 'Done', 'все стадии готовы — объект готов');
update public.card set status_id = t.status_id('In Progress') where id = t.k(2);
select is(t.eff(1), 'In Progress', 'одна стадия вернулась из «готово» в работу — объект снова в работе');
update public.card set status_id = t.status_id('Карт Старый') where id = t.k(2);
select is(t.eff(1), 'Карт Старый', 'стадия в статусе из архива справочника — объект показывает этот статус как есть');
update public.card set status_id = t.status_id('Done') where id = t.k(2);
update public.card set status_id = t.status_id('New') where id = t.k(4);
update public.card set is_archived = true where id = t.k(4);
select is(t.eff(1), 'Done', 'стадия в архиве в очереди в расчёт не идёт');
update public.card set status_id = t.status_id('New') where id in (t.k(2), t.k(3));
select is(t.eff(1), 'New', 'стадии не начаты — объект в New');
select is(t.eff(5), 'New', 'у карточки без стадий статус — её собственный');
select t.web(6);
select is((select public.effective_status_id(c) from public.card c where c.id = t.k(1)), t.status_id('New'),
  'художник видит выведенный статус объекта над своей стадией');
select t.web(9);
select is(public.effective_status_id(jsonb_populate_record(null::public.card, jsonb_build_object('id', t.k(1))))::text, null::text,
  'тот, кто объект не видит, выведенного статуса не получает');
reset role;
update public.card set status_id = t.status_id('Done') where id in (t.k(2), t.k(3));
update public.card set is_archived = true where id in (t.k(2), t.k(3));
-- Спрашивает PM: после t.web(9) в сессии остался вход человека 9, который объект не видит.
select t.web(2);
select is(t.eff(1), 'New', 'все стадии в архиве — у объекта его собственный статус');
reset role;

-- Карточка в архиве: действия со статусом — отказ.
select t.bot(8);
select is(t.try(format($$select public.card_take(%L)$$, t.k(4))), 'card_archived', 'карточку в архиве в работу не взять');
reset role;

select * from finish();
rollback;
