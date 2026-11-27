-- Участники карточки (решение Founder 2026-11-27): исполнители и наблюдатели кроме одного
-- ответственного. Участник видит карточку (и объект над ней), пока строка есть и у него есть
-- действующая роль; в части B он ничего не меняет. Назначают — лид ячейки карточки и галочка
-- assign_cards (PM и Founder), только в вебе.
-- Тест строит свои выдуманные данные и не зависит от файла сидов (в CI он тоже загружен).
begin;

create extension if not exists pgtap with schema extensions;

select plan(46);

-- ---------------------------------------------------------------------------------------------
-- Помощники
-- ---------------------------------------------------------------------------------------------

create schema t;
grant usage on schema t to authenticated, anon;

-- Выдуманные идентификаторы этого файла: человек n, его учётная запись входа и Discord, ячейка n,
-- карточка n. Учётная запись бота — t.uid(99).
create function t.uid(n int) returns uuid language sql immutable
  as $$ select format('a7080000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.pid(n int) returns uuid language sql immutable
  as $$ select format('b7080000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.cell(n int) returns uuid language sql immutable
  as $$ select format('c7080000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.k(n int) returns uuid language sql immutable
  as $$ select format('f7080000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.dc(n int) returns text language sql immutable
  as $$ select '7800000000000000' || lpad(n::text, 2, '0') $$;
create function t.proj() returns uuid language sql immutable
  as $$ select 'e7080000-0000-4000-8000-000000000001'::uuid $$;
create function t.lane(n int) returns uuid language sql immutable
  as $$ select format('e7080000-0000-4000-8000-%s', lpad((10 + n)::text, 12, '0'))::uuid $$;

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
select t.uid(n), format('p%s@cards8.example', n) from unnest(array[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 99]) n;

insert into public.cell (id, name) values
  (t.cell(1), 'Карт8 Альфа'), (t.cell(2), 'Карт8 Бета'), (t.cell(3), 'Карт8 Гамма');

insert into public.person (id, display_name, country_code, timezone)
select t.pid(n), 'Карт8 человек ' || n, 'RU', 'Europe/Moscow' from generate_series(1, 12) n;

insert into public.person_contact (person_id, email, discord_user_id, user_id)
select t.pid(n), format('p%s@cards8.example', n), t.dc(n), t.uid(n) from generate_series(1, 12) n;

insert into public.bot_account (user_id, name) values (t.uid(99), 'Карт8 бот');

insert into public.role_assignment (person_id, role_key, cell_id, valid_from) values
  (t.pid(1), 'founder', null, '2026-01-01'),
  (t.pid(2), 'pm', null, '2026-01-01'),
  (t.pid(3), 'team_lead', null, '2026-01-01'),
  (t.pid(4), 'cell_lead', t.cell(1), '2026-01-01'),
  (t.pid(5), 'cell_lead', t.cell(2), '2026-01-01'),
  (t.pid(6), 'artist', t.cell(1), '2026-01-01'),
  (t.pid(7), 'artist', t.cell(1), '2026-01-01'),
  (t.pid(8), 'artist', t.cell(2), '2026-01-01');

insert into public.project (id, name, kind) values (t.proj(), 'Карт8 Проект', 'client');
insert into public.lane (id, project_id, name) values
  (t.lane(1), t.proj(), 'Карт8 Промзона'), (t.lane(2), t.proj(), 'Карт8 Порт');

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

-- Человек 12 — художник ячейки 2 (ещё один «чужой» для ячейки 1).
insert into public.role_assignment (person_id, role_key, cell_id, valid_from) values
  (t.pid(12), 'artist', t.cell(2), '2026-01-01');

-- Исполнитель из другой ячейки.
select t.web(4);
select is(t.try(format($$select public.card_add_member(%L, %L, 'executor')$$, t.k(2), t.pid(8))), 'ok',
  'лид ячейки добавляет исполнителя из другой ячейки');
select t.web(8);
select ok(t.sees(2) and not t.sees(3), 'исполнитель из другой ячейки видит эту карточку и не видит соседние стадии её ячейки');
select is(t.try(format($$select public.card_take(%L)$$, t.k(2))), 'action_denied',
  'исполнитель в части B в работу не берёт: это ответственный');
select t.bot(8);
select ok(t.sees(2), 'исполнитель видит карточку и через бота');
reset role;

-- Наблюдатель.
select t.web(4);
select is(t.try(format($$select public.card_add_member(%L, %L, 'watcher')$$, t.k(3), t.pid(12))), 'ok',
  'лид ячейки добавляет наблюдателя');
select t.web(12);
select is(t.cards(), 'k01,k03', 'наблюдатель видит карточку и объект над ней, больше ничего');
select is(t.try(format($$select public.card_take(%L)$$, t.k(3))), 'action_denied', 'наблюдатель в работу не берёт');
select is(t.try(format($$select public.card_set_status(%L, %L)$$, t.k(3), t.status_id('New'))), 'action_denied',
  'наблюдатель статус не меняет');
select is(t.try(format($$select public.card_hold(%L, 'хочу')$$, t.k(3))), 'action_denied', 'наблюдатель «On hold» не ставит');
select is(t.try(format($$select public.card_add_member(%L, %L, 'watcher')$$, t.k(3), t.pid(8))), 'action_denied',
  'наблюдатель участников не добавляет');
reset role;

-- Кто назначает.
select t.web(5);
select is(t.try(format($$select public.card_add_member(%L, %L, 'watcher')$$, t.k(2), t.pid(5))), 'card_not_found',
  'лид соседней ячейки карточку первой ячейки не видит');
select is(t.try(format($$select public.card_add_member(%L, %L, 'watcher')$$, t.k(1), t.pid(5))), 'action_denied',
  'лид соседней ячейки не добавляет участников на объект, который видит над своей стадией');
select t.web(2);
select is(t.try(format($$select public.card_add_member(%L, %L, 'watcher')$$, t.k(5), t.pid(3))), 'ok',
  'PM добавляет участника (галочка assign_cards)');
select t.web(1);
select is(t.try(format($$select public.card_add_member(%L, %L, 'executor')$$, t.k(5), t.pid(7))), 'ok',
  'Founder добавляет участника (галочка assign_cards)');
select t.web(3);
select is(t.try(format($$select public.card_add_member(%L, %L, 'watcher')$$, t.k(5), t.pid(1))), 'action_denied',
  'Team Lead участников не добавляет');
select t.web(6);
select is(t.try(format($$select public.card_add_member(%L, %L, 'watcher')$$, t.k(2), t.pid(7))), 'action_denied',
  'художник участников не добавляет');
select t.bot(4);
select is(t.try(format($$select public.card_add_member(%L, %L, 'watcher')$$, t.k(2), t.pid(7))), 'web_only',
  'Cell Lead через бота участников не добавляет');
select is(t.try(format($$select public.card_remove_member(%L, %L)$$, t.k(2), t.pid(8))), 'web_only',
  'Cell Lead через бота участников не убирает');
select t.bot(2);
select is(t.try(format($$select public.card_add_member(%L, %L, 'watcher')$$, t.k(2), t.pid(7))), 'web_only',
  'PM через бота участников не добавляет');
reset role;
update public.role_permission set enabled = false where role_key = 'pm' and permission_key = 'assign_cards';
select t.web(2);
select is(t.try(format($$select public.card_add_member(%L, %L, 'watcher')$$, t.k(6), t.pid(3))), 'action_denied',
  'без галочки PM участников не добавляет');
select is(t.try(format($$select public.card_remove_member(%L, %L)$$, t.k(5), t.pid(3))), 'action_denied',
  '… и не убирает');
reset role;

-- Кто может быть участником.
select t.web(4);
select is(t.try(format($$select public.card_add_member(%L, %L, 'executor')$$, t.k(3), t.pid(3))), 'member_role_invalid',
  'исполнитель — только художник или лид');
select is(t.try(format($$select public.card_add_member(%L, %L, 'executor')$$, t.k(3), t.pid(9))), 'member_role_invalid',
  'человек без роли исполнителем не становится');
select is(t.try(format($$select public.card_add_member(%L, %L, 'watcher')$$, t.k(3), t.pid(9))), 'member_role_invalid',
  '… и наблюдателем тоже');
select is(t.try(format($$select public.card_add_member(%L, %L, 'watcher')$$, t.k(3), t.pid(3))), 'ok',
  'наблюдатель — любой с действующей ролью');
select is(t.try(format($$select public.card_add_member(%L, %L, 'helper')$$, t.k(3), t.pid(6))), 'member_role_invalid',
  'других видов участия нет');
select is(t.try(format($$select public.card_add_member(%L, %L, 'watcher')$$, t.k(2), t.pid(6))), 'member_is_assignee',
  'ответственный участником своей карточки не добавляется');
-- Наблюдатель становится ответственным: его строка участника снимается тем же действием.
select is(t.try(format($$select public.card_add_member(%L, %L, 'watcher')$$, t.k(3), t.pid(6))), 'ok',
  'художник ячейки — наблюдатель чужой стадии');
select is(t.try(format($$select public.card_set_assignee(%L, %L)$$, t.k(3), t.pid(6))), 'ok',
  'наблюдатель становится ответственным');
reset role;
select is((select count(*)::int from public.card_member where card_id = t.k(3) and person_id = t.pid(6)), 0,
  'у нового ответственного строки участника на этой карточке больше нет');
select is(
  (select string_agg(l.action || ':' || l.via || ':' || l.actor_person_id, ',' order by l.id) from public.change_log l
   where l.table_name = 'card_member' and l.row_key ->> 'card_id' = t.k(3)::text and l.row_key ->> 'person_id' = t.pid(6)::text),
  format('insert:web:%s,delete:web:%s', t.pid(4), t.pid(4)), 'добавление и снятие участника — в журнале изменений');

-- Строка убрана — доступа нет.
select t.web(4);
select is(t.try(format($$select public.card_remove_member(%L, %L)$$, t.k(3), t.pid(12))), 'ok', 'лид ячейки убирает наблюдателя');
select t.web(12);
select is(t.cards(), '', 'убранный наблюдатель карточку больше не видит');
reset role;

-- Роль кончилась или человек ушёл — доступа нет, даже если строка осталась.
select t.web(4);
select public.card_add_member(t.k(3), t.pid(12), 'watcher');
reset role;
update public.role_assignment set valid_to = t.today() - 1 where person_id = t.pid(12);
select t.web(12);
select is(t.cards(), '', 'участник, у которого закончилась роль, карточку не видит');
reset role;
-- Ответственный видит и ведёт карточку, только пока он в её ячейке.
update public.role_assignment set valid_to = t.today() - 1 where person_id = t.pid(6);
insert into public.role_assignment (person_id, role_key, cell_id, valid_from) values
  (t.pid(6), 'artist', t.cell(2), t.today());
select t.web(6);
select ok(not t.sees(2), 'художник, перешедший в другую ячейку, свою прежнюю карточку не видит');
select is(t.try(format($$select public.card_take(%L)$$, t.k(2))), 'card_not_found', '… и в работу её не берёт');
select t.bot(6);
select ok(not t.sees(2), '… ни через бота');
select is(t.try(format($$select public.card_set_status(%L, %L)$$, t.k(2), t.status_id('New'))), 'card_not_found',
  '… и статус через бота не меняет');
reset role;
select is((select assignee_id from public.card where id = t.k(2)), t.pid(6), 'в карточке ответственный остался (история)');
select t.web(8);
select ok(t.sees(2), 'исполнитель из другой ячейки карточку по-прежнему видит');
select t.web(4);
select ok(t.sees(2), 'лид ячейки карточки её видит');
select is(t.try(format($$select public.card_set_assignee(%L, %L)$$, t.k(2), t.pid(7))), 'ok', '… и назначает другого ответственного');
select is(t.try(format($$select public.card_set_assignee(%L, %L)$$, t.k(2), t.pid(4))), 'ok', 'лид назначает ответственным себя');
reset role;
-- Лид уходит с роли лида и становится художником другой ячейки.
update public.role_assignment set valid_to = t.today() - 1 where person_id = t.pid(4);
insert into public.role_assignment (person_id, role_key, cell_id, valid_from) values
  (t.pid(4), 'artist', t.cell(3), t.today());
select t.web(4);
select ok(not t.sees(2), 'бывший лид, назначивший себя, карточку прежней ячейки не видит');
select is(t.try(format($$select public.card_take(%L)$$, t.k(2))), 'card_not_found', '… и в работу её не берёт');
reset role;

update public.person set status = 'former' where id = t.pid(8);
select t.web(8);
select is(t.cards(), '', 'бывший сотрудник не видит карточку, где он исполнитель');
reset role;

select * from finish();
rollback;
