-- Распределение по ячейкам, ответственный, проверяющий. Проверяющий по умолчанию не хранится:
-- пусто — лид ячейки карточки на сегодня; хранится только замена.
-- Тест строит свои выдуманные данные и не зависит от файла сидов (в CI он тоже загружен).
begin;

create extension if not exists pgtap with schema extensions;

select plan(41);

-- ---------------------------------------------------------------------------------------------
-- Помощники
-- ---------------------------------------------------------------------------------------------

create schema t;
grant usage on schema t to authenticated, anon;

-- Выдуманные идентификаторы этого файла: человек n, его учётная запись входа и Discord, ячейка n,
-- карточка n. Учётная запись бота — t.uid(99).
create function t.uid(n int) returns uuid language sql immutable
  as $$ select format('a7020000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.pid(n int) returns uuid language sql immutable
  as $$ select format('b7020000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.cell(n int) returns uuid language sql immutable
  as $$ select format('c7020000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.k(n int) returns uuid language sql immutable
  as $$ select format('f7020000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.dc(n int) returns text language sql immutable
  as $$ select '7200000000000000' || lpad(n::text, 2, '0') $$;
create function t.proj() returns uuid language sql immutable
  as $$ select 'e7020000-0000-4000-8000-000000000001'::uuid $$;
create function t.lane(n int) returns uuid language sql immutable
  as $$ select format('e7020000-0000-4000-8000-%s', lpad((10 + n)::text, 12, '0'))::uuid $$;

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
select t.uid(n), format('p%s@cards2.example', n) from unnest(array[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 99]) n;

insert into public.cell (id, name) values
  (t.cell(1), 'Карт2 Альфа'), (t.cell(2), 'Карт2 Бета'), (t.cell(3), 'Карт2 Гамма');

insert into public.person (id, display_name, country_code, timezone)
select t.pid(n), 'Карт2 человек ' || n, 'RU', 'Europe/Moscow' from generate_series(1, 12) n;

insert into public.person_contact (person_id, email, discord_user_id, user_id)
select t.pid(n), format('p%s@cards2.example', n), t.dc(n), t.uid(n) from generate_series(1, 12) n;

insert into public.bot_account (user_id, name) values (t.uid(99), 'Карт2 бот');

insert into public.role_assignment (person_id, role_key, cell_id, valid_from) values
  (t.pid(1), 'founder', null, '2026-01-01'),
  (t.pid(2), 'pm', null, '2026-01-01'),
  (t.pid(3), 'team_lead', null, '2026-01-01'),
  (t.pid(4), 'cell_lead', t.cell(1), '2026-01-01'),
  (t.pid(5), 'cell_lead', t.cell(2), '2026-01-01'),
  (t.pid(6), 'artist', t.cell(1), '2026-01-01'),
  (t.pid(7), 'artist', t.cell(1), '2026-01-01'),
  (t.pid(8), 'artist', t.cell(2), '2026-01-01');

insert into public.project (id, name, kind) values (t.proj(), 'Карт2 Проект', 'client');
insert into public.lane (id, project_id, name) values
  (t.lane(1), t.proj(), 'Карт2 Промзона'), (t.lane(2), t.proj(), 'Карт2 Порт');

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

-- Третья ячейка с лидом (человек 10) — для переноса карточки.
insert into public.role_assignment (person_id, role_key, cell_id, valid_from) values
  (t.pid(10), 'cell_lead', t.cell(3), '2026-01-01');

-- Распределить по ячейкам: галочка distribute_cards (Team Lead, PM, Founder), только в вебе.
select t.web(3);
select is(t.try(format($$select public.card_set_cell(%L, %L)$$, t.k(7), t.cell(1))), 'ok',
  'Team Lead распределяет карточку в ячейку');
select t.web(4);
select is(t.try(format($$select public.card_set_cell(%L, %L)$$, t.k(3), t.cell(2))), 'action_denied',
  'Cell Lead не переносит карточку своей ячейки в другую');
select t.web(6);
select is(t.try(format($$select public.card_set_cell(%L, %L)$$, t.k(2), t.cell(2))), 'action_denied',
  'художник не распределяет карточки');
select t.bot(2);
select is(t.try(format($$select public.card_set_cell(%L, %L)$$, t.k(5), t.cell(1))), 'web_only',
  'PM через бота не распределяет карточки');
select t.web(2);
select is(t.try(format($$select public.card_set_cell(%L, %L)$$, t.k(5), t.cell(1))), 'ok', 'PM распределяет карточки');
reset role;
select is((select array[cell_id::text, coalesce(assignee_id::text, 'нет')] from public.card where id = t.k(5)),
  array[t.cell(1)::text, 'нет'], 'ответственный, которого нет в новой ячейке, снят');
select is(private.card_reviewer_id(t.k(7)), t.pid(4), 'проверяющий карточки — лид её ячейки, хотя он нигде не записан');
select is((select reviewer_id from public.card where id = t.k(7)), null::uuid, '… поле замены пусто');

-- Ответственный: Cell Lead ячейки карточки (в том числе себя) или галочка assign_cards (PM, Founder).
select t.web(4);
select is(t.try(format($$select public.card_set_assignee(%L, %L)$$, t.k(3), t.pid(6))), 'ok',
  'Cell Lead назначает ответственного в своей ячейке');
select is(t.try(format($$select public.card_set_assignee(%L, %L)$$, t.k(7), t.pid(4))), 'ok',
  'Cell Lead назначает ответственным себя');
select is(t.try(format($$select public.card_set_assignee(%L, %L)$$, t.k(3), t.pid(8))), 'assignee_not_in_cell',
  'ответственный — только из ячейки карточки');
select is(t.try(format($$select public.card_set_assignee(%L, %L)$$, t.k(3), t.pid(9))), 'assignee_not_in_cell',
  'человек без роли ответственным не становится');
select t.web(5);
select is(t.try(format($$select public.card_set_assignee(%L, %L)$$, t.k(3), t.pid(7))), 'card_not_found',
  'лид соседней ячейки карточку первой ячейки не видит');
select is(t.try(format($$select public.card_set_assignee(%L, %L)$$, t.k(1), t.pid(7))), 'action_denied',
  'лид соседней ячейки не назначает ответственного на объект, который видит над своей стадией');
select t.web(2);
select is(t.try(format($$select public.card_set_assignee(%L, %L)$$, t.k(3), t.pid(7))), 'ok',
  'PM назначает ответственного (галочка assign_cards)');
select t.web(1);
select is(t.try(format($$select public.card_set_assignee(%L, %L)$$, t.k(2), t.pid(7))), 'ok',
  'Founder назначает ответственного (галочка assign_cards)');
select t.web(3);
select is(t.try(format($$select public.card_set_assignee(%L, %L)$$, t.k(2), t.pid(6))), 'action_denied',
  'Team Lead ответственного не назначает (галочка выключена)');
select t.web(7);
select is(t.try(format($$select public.card_set_assignee(%L, %L)$$, t.k(1), t.pid(7))), 'action_denied',
  'художник ответственного не назначает (на объект над своей стадией)');
select t.bot(4);
select is(t.try(format($$select public.card_set_assignee(%L, %L)$$, t.k(2), t.pid(6))), 'web_only',
  'Cell Lead через бота ответственного не назначает');
select t.bot(2);
select is(t.try(format($$select public.card_set_assignee(%L, %L)$$, t.k(2), t.pid(6))), 'web_only',
  'PM через бота ответственного не назначает');
reset role;
select is((select assignee_id from public.card where id = t.k(2)), t.pid(7), 'отказы ничего не поменяли');
update public.role_permission set enabled = false where role_key = 'pm' and permission_key = 'assign_cards';
select t.web(2);
select is(t.try(format($$select public.card_set_assignee(%L, %L)$$, t.k(2), t.pid(6))), 'action_denied',
  'без галочки PM ответственного не назначает');
reset role;
update public.role_permission set enabled = true where role_key = 'team_lead' and permission_key = 'assign_cards';
select t.web(3);
select is(t.try(format($$select public.card_set_assignee(%L, %L)$$, t.k(2), t.pid(6))), 'ok',
  'с галочкой Team Lead назначает ответственного');
reset role;

-- Замена проверяющего.
select t.web(4);
select is(t.try(format($$select public.card_set_reviewer(%L, %L)$$, t.k(3), t.pid(6))), 'reviewer_not_cell_lead',
  'проверяющим может быть только Cell Lead');
select is(t.try(format($$select public.card_set_reviewer(%L, %L)$$, t.k(3), t.pid(5))), 'ok',
  'Cell Lead назначает проверяющим лида другой ячейки');
reset role;
select is(private.card_reviewer_id(t.k(3)), t.pid(5), 'проверяющий карточки — замена');
select t.web(5);
select is(t.cards(), 'k01,k03,k04,k06', 'проверяющий из другой ячейки видит эту карточку, но не соседние');
select is(t.try(format($$select public.card_hold(%L, 'хочу')$$, t.k(3))), 'action_denied',
  'проверяющий из другой ячейки не ставит «On hold»');
select is(t.try(format($$select public.card_set_status(%L, %L)$$, t.k(3), t.status_id('New'))), 'action_denied',
  'проверяющий из другой ячейки не меняет статус');
select is(t.try(format($$select public.card_archive(%L)$$, t.k(3))), 'action_denied',
  'проверяющий из другой ячейки не убирает в архив');
select is(t.try(format($$select public.card_set_reviewer(%L, %L)$$, t.k(3), t.pid(5))), 'action_denied',
  'проверяющий из другой ячейки не назначает проверяющих');
select t.web(4);
select is(t.try(format($$select public.card_set_reviewer(%L, %L)$$, t.k(2), t.pid(4))), 'ok',
  'назначить проверяющим лида самой ячейки можно');
reset role;
select is((select reviewer_id from public.card where id = t.k(2)), null::uuid,
  '… тогда замена не хранится: это проверяющий по умолчанию');

-- Перенос в другую ячейку снимает замену проверяющего.
select t.web(2);
select public.card_set_cell(t.k(3), t.cell(3));
reset role;
select is((select reviewer_id from public.card where id = t.k(3)), null::uuid, 'перенос в другую ячейку снял замену');
select is(private.card_reviewer_id(t.k(3)), t.pid(10), '… проверяющим стал лид новой ячейки');

-- Смена лида ячейки: старый теряет карточки, новый получает их; замена проверяющего остаётся.
insert into public.card (id, project_id, lane_id, card_type_id, name, cell_id, reviewer_id, status_id)
values (t.k(8), t.proj(), t.lane(1), t.type_id('MP asset'), 'k08', t.cell(1), t.pid(5), t.status_id('New'));
update public.role_assignment set valid_to = t.today() - 1 where person_id = t.pid(4) and role_key = 'cell_lead';
insert into public.role_assignment (person_id, role_key, cell_id, valid_from) values
  (t.pid(11), 'cell_lead', t.cell(1), t.today());
select is(private.card_reviewer_id(t.k(1)), t.pid(11), 'проверяющий по умолчанию — новый лид ячейки');
select is(private.card_reviewer_id(t.k(8)), t.pid(5), 'замена проверяющего пережила смену лида');
select t.web(4);
select is(t.cards(), '', 'старый лид ячейки больше не видит её карточек');
select t.web(11);
select ok(t.sees(1) and t.sees(2) and t.sees(8), 'новый лид видит карточки своей ячейки');
select t.web(5);
select ok(t.sees(8), 'проверяющий-замена по-прежнему видит карточку');
reset role;
-- Замена, у которой закончилась роль Cell Lead, карточку больше не видит.
update public.role_assignment set valid_to = t.today() - 1 where person_id = t.pid(5) and role_key = 'cell_lead';
select t.web(5);
select is(t.cards(), '', 'проверяющий без действующей роли Cell Lead карточку не видит');
reset role;

select * from finish();
rollback;
