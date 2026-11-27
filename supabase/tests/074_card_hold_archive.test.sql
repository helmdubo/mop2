-- «On hold» и архив: PM на любой карточке (галочки hold_cards и archive_cards), Cell Lead в своей
-- ячейке; из веба и через бота. Художник, Team Lead и Founder — нет (пока Founder не включит галочку).
-- Тест строит свои выдуманные данные и не зависит от файла сидов (в CI он тоже загружен).
begin;

create extension if not exists pgtap with schema extensions;

select plan(37);

-- ---------------------------------------------------------------------------------------------
-- Помощники
-- ---------------------------------------------------------------------------------------------

create schema t;
grant usage on schema t to authenticated, anon;

-- Выдуманные идентификаторы этого файла: человек n, его учётная запись входа и Discord, ячейка n,
-- карточка n. Учётная запись бота — t.uid(99).
create function t.uid(n int) returns uuid language sql immutable
  as $$ select format('a7040000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.pid(n int) returns uuid language sql immutable
  as $$ select format('b7040000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.cell(n int) returns uuid language sql immutable
  as $$ select format('c7040000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.k(n int) returns uuid language sql immutable
  as $$ select format('f7040000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.dc(n int) returns text language sql immutable
  as $$ select '7400000000000000' || lpad(n::text, 2, '0') $$;
create function t.proj() returns uuid language sql immutable
  as $$ select 'e7040000-0000-4000-8000-000000000001'::uuid $$;
create function t.lane(n int) returns uuid language sql immutable
  as $$ select format('e7040000-0000-4000-8000-%s', lpad((10 + n)::text, 12, '0'))::uuid $$;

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
select t.uid(n), format('p%s@cards4.example', n) from unnest(array[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 99]) n;

insert into public.cell (id, name) values
  (t.cell(1), 'Карт4 Альфа'), (t.cell(2), 'Карт4 Бета'), (t.cell(3), 'Карт4 Гамма');

insert into public.person (id, display_name, country_code, timezone)
select t.pid(n), 'Карт4 человек ' || n, 'RU', 'Europe/Moscow' from generate_series(1, 12) n;

insert into public.person_contact (person_id, email, discord_user_id, user_id)
select t.pid(n), format('p%s@cards4.example', n), t.dc(n), t.uid(n) from generate_series(1, 12) n;

insert into public.bot_account (user_id, name) values (t.uid(99), 'Карт4 бот');

insert into public.role_assignment (person_id, role_key, cell_id, valid_from) values
  (t.pid(1), 'founder', null, '2026-01-01'),
  (t.pid(2), 'pm', null, '2026-01-01'),
  (t.pid(3), 'team_lead', null, '2026-01-01'),
  (t.pid(4), 'cell_lead', t.cell(1), '2026-01-01'),
  (t.pid(5), 'cell_lead', t.cell(2), '2026-01-01'),
  (t.pid(6), 'artist', t.cell(1), '2026-01-01'),
  (t.pid(7), 'artist', t.cell(1), '2026-01-01'),
  (t.pid(8), 'artist', t.cell(2), '2026-01-01');

insert into public.project (id, name, kind) values (t.proj(), 'Карт4 Проект', 'client');
insert into public.lane (id, project_id, name) values
  (t.lane(1), t.proj(), 'Карт4 Промзона'), (t.lane(2), t.proj(), 'Карт4 Порт');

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

-- «On hold».
select t.web(2);
select is(t.try(format($$select public.card_hold(%L, 'ждём референс')$$, t.k(2))), 'ok', 'PM ставит «On hold» в вебе');
select t.bot(2);
select is(t.try(format($$select public.card_hold(%L, 'ждём клиента')$$, t.k(5))), 'ok', 'PM ставит «On hold» через бота');
reset role;
select is(
  (select array[h.is_on_hold::text, h.reason, h.via, h.actor_person_id::text, c.is_on_hold::text]
   from public.on_hold_change h join public.card c on c.id = h.card_id where h.card_id = t.k(5)),
  array['true', 'ждём клиента', 'bot', t.pid(2)::text, 'true'], 'постановка записана в историю: причина, канал, кто');
select t.web(4);
select is(t.try(format($$select public.card_hold(%L, 'ещё раз')$$, t.k(2))), 'card_on_hold', 'дважды «On hold» не ставится');
select is(t.try(format($$select public.card_hold(%L, '   ')$$, t.k(3))), 'on_hold_reason_required', 'без причины «On hold» не ставится');
select is(t.try(format($$select public.card_hold(%L, null)$$, t.k(3))), 'on_hold_reason_required', '… и с пустой причиной тоже');
select is(t.try(format($$select public.card_release(%L)$$, t.k(3))), 'card_not_on_hold', 'снять можно только поставленную отметку');
select is(t.try(format($$select public.card_hold(%L, %L)$$, t.k(3), repeat('я', 501))), 'on_hold_reason_too_long',
  'причина длиннее 500 знаков не сохраняется');
select is(t.try(format($$select public.card_release(%L, %L)$$, t.k(2), repeat('я', 501))), 'on_hold_reason_too_long',
  '… и при снятии тоже');
select t.bot(4);
select is(t.try(format($$select public.card_hold(%L, 'жду модель')$$, t.k(3))), 'ok', 'Cell Lead ставит «On hold» в своей ячейке через бота');
select is(t.try(format($$select public.card_release(%L, 'модель пришла')$$, t.k(2))), 'ok', 'Cell Lead снимает «On hold» в своей ячейке');
select t.web(5);
select is(t.try(format($$select public.card_hold(%L, 'чужое')$$, t.k(2))), 'card_not_found', 'лид соседней ячейки чужую карточку не видит');
select is(t.try(format($$select public.card_hold(%L, 'чужое')$$, t.k(1))), 'action_denied',
  'лид соседней ячейки не ставит «On hold» на объект, который видит над своей стадией');
select t.web(6);
select is(t.try(format($$select public.card_hold(%L, 'сам')$$, t.k(2))), 'action_denied', 'художник сам «On hold» не ставит');
select t.bot(6);
select is(t.try(format($$select public.card_hold(%L, 'сам')$$, t.k(2))), 'action_denied', '… и через бота тоже');
select t.web(3);
select is(t.try(format($$select public.card_hold(%L, 'тимлид')$$, t.k(2))), 'action_denied', 'Team Lead «On hold» не ставит');
select t.web(1);
select is(t.try(format($$select public.card_hold(%L, 'основатель')$$, t.k(2))), 'action_denied', 'Founder «On hold» не ставит');
select t.bot(3);
select is(t.try(format($$select public.card_hold(%L, 'тимлид')$$, t.k(2))), 'card_not_found', 'Team Lead через бота не видит карточек');
reset role;
select is((select string_agg(h.via || ':' || h.is_on_hold, ',' order by h.id) from public.on_hold_change h where h.card_id = t.k(2)),
  'web:true,bot:false', 'по карточке в истории только две записи: постановка в вебе и снятие через бота');
-- Founder включает галочку для Team Lead — и Team Lead может.
update public.role_permission set enabled = true where role_key = 'team_lead' and permission_key = 'hold_cards';
select t.web(3);
select is(t.try(format($$select public.card_hold(%L, 'тимлид')$$, t.k(4))), 'ok', 'с галочкой hold_cards Team Lead ставит «On hold»');
reset role;
select throws_ok(format($$update public.on_hold_change set reason = 'иначе' where card_id = %L$$, t.k(2)), '42501',
  'history_append_only', 'историю «On hold» не исправить даже прямым запросом');
select throws_ok(format($$delete from public.on_hold_change where card_id = %L$$, t.k(2)), '42501',
  'history_append_only', 'историю «On hold» не удалить');
select throws_ok($$truncate public.on_hold_change$$, '42501', 'history_append_only', 'историю «On hold» не очистить');

-- Архив.
select t.bot(2);
select is(t.try(format($$select public.card_archive(%L)$$, t.k(1))), 'ok', 'PM через бота убирает объект в архив');
reset role;
select is((select array[c.is_archived::text, public.is_on_board(c)::text] from public.card c where c.id = t.k(1)),
  array['true', 'false'], 'объект в архиве и не на доске');
select is((select array[c.is_archived::text, public.is_on_board(c)::text] from public.card c where c.id = t.k(2)),
  array['false', 'false'], 'его стадия ушла с доски вместе с ним, но сама в архив не попала');
select t.bot(6);
select is(t.try(format($$select public.card_take(%L)$$, t.k(2))), 'card_archived',
  'стадию объекта в архиве в работу не взять');
select t.web(2);
select is(t.try(format($$select public.card_hold(%L, 'архив')$$, t.k(3))), 'card_archived',
  'на стадию объекта в архиве «On hold» не поставить');
reset role;
select t.web(6);
select is(t.cards(), 'k01,k02', 'карточка в архиве не удалена: художник по-прежнему её видит');
select is(t.try(format($$select public.card_archive(%L)$$, t.k(2))), 'action_denied', 'художник не убирает в архив');
select t.web(3);
select is(t.try(format($$select public.card_archive(%L)$$, t.k(2))), 'action_denied', 'Team Lead не убирает в архив');
select t.web(5);
select is(t.try(format($$select public.card_archive(%L)$$, t.k(4))), 'ok', 'Cell Lead убирает в архив карточку своей ячейки');
select is(t.try(format($$select public.card_hold(%L, 'в архиве')$$, t.k(4))), 'card_archived',
  'с карточкой в архиве действия не делаются: сначала вернуть');
select is(t.try(format($$select public.card_unarchive(%L)$$, t.k(4))), 'ok', 'Cell Lead возвращает карточку из архива');
select t.web(4);
select is(t.try(format($$select public.card_unarchive(%L)$$, t.k(1))), 'ok', 'Cell Lead возвращает объект своей ячейки');
reset role;
select is((select public.is_on_board(c) from public.card c where c.id = t.k(2)), true, 'стадия вернулась на доску вместе с объектом');
select is(
  (select string_agg(l.via || ':' || (l.new_data ->> 'is_archived'), ',' order by l.id)
   from public.change_log l where l.table_name = 'card' and l.row_key ->> 'id' = t.k(1)::text and l.action = 'update'),
  'bot:true,web:false', 'архив и возврат записаны в журнал изменений: через что и что стало');

select * from finish();
rollback;
