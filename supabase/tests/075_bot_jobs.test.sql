-- Очередь заданий бота: бот сам (не от имени человека) берёт задание на время с ключом, сообщает
-- результат или неудачу этим ключом. Эти функции вызывает только сама учётная запись бота, без
-- человека за запросом; писать в очередь напрямую не может никто; проваленное возвращает Founder.
-- Тест строит свои выдуманные данные и не зависит от файла сидов (в CI он тоже загружен).
begin;

create extension if not exists pgtap with schema extensions;

select plan(43);

-- ---------------------------------------------------------------------------------------------
-- Помощники
-- ---------------------------------------------------------------------------------------------

create schema t;
grant usage on schema t to authenticated, anon;

-- Выдуманные идентификаторы этого файла: человек n, его учётная запись входа и Discord, ячейка n,
-- карточка n. Учётная запись бота — t.uid(99).
create function t.uid(n int) returns uuid language sql immutable
  as $$ select format('a7050000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.pid(n int) returns uuid language sql immutable
  as $$ select format('b7050000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.cell(n int) returns uuid language sql immutable
  as $$ select format('c7050000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.k(n int) returns uuid language sql immutable
  as $$ select format('f7050000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.dc(n int) returns text language sql immutable
  as $$ select '7500000000000000' || lpad(n::text, 2, '0') $$;
create function t.proj() returns uuid language sql immutable
  as $$ select 'e7050000-0000-4000-8000-000000000001'::uuid $$;
create function t.lane(n int) returns uuid language sql immutable
  as $$ select format('e7050000-0000-4000-8000-%s', lpad((10 + n)::text, 12, '0'))::uuid $$;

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
select t.uid(n), format('p%s@cards5.example', n) from unnest(array[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 99]) n;

insert into public.cell (id, name) values
  (t.cell(1), 'Карт5 Альфа'), (t.cell(2), 'Карт5 Бета'), (t.cell(3), 'Карт5 Гамма');

insert into public.person (id, display_name, country_code, timezone)
select t.pid(n), 'Карт5 человек ' || n, 'RU', 'Europe/Moscow' from generate_series(1, 12) n;

insert into public.person_contact (person_id, email, discord_user_id, user_id)
select t.pid(n), format('p%s@cards5.example', n), t.dc(n), t.uid(n) from generate_series(1, 12) n;

insert into public.bot_account (user_id, name) values (t.uid(99), 'Карт5 бот');

insert into public.role_assignment (person_id, role_key, cell_id, valid_from) values
  (t.pid(1), 'founder', null, '2026-01-01'),
  (t.pid(2), 'pm', null, '2026-01-01'),
  (t.pid(3), 'team_lead', null, '2026-01-01'),
  (t.pid(4), 'cell_lead', t.cell(1), '2026-01-01'),
  (t.pid(5), 'cell_lead', t.cell(2), '2026-01-01'),
  (t.pid(6), 'artist', t.cell(1), '2026-01-01'),
  (t.pid(7), 'artist', t.cell(1), '2026-01-01'),
  (t.pid(8), 'artist', t.cell(2), '2026-01-01');

insert into public.project (id, name, kind) values (t.proj(), 'Карт5 Проект', 'client');
insert into public.lane (id, project_id, name) values
  (t.lane(1), t.proj(), 'Карт5 Промзона'), (t.lane(2), t.proj(), 'Карт5 Порт');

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

-- Номер задания «создать тред» карточки n (мимо RLS: бот сам очередь не читает).
create function t.job(n int) returns bigint language sql security definer
  as $$ select id from public.bot_job where card_id = t.k(n) and kind = 'create_thread' $$;
-- Ключ последней выдачи задания карточки n.
create function t.token(n int) returns uuid language sql security definer
  as $$ select lease_token from public.bot_job where card_id = t.k(n) and kind = 'create_thread' $$;
grant execute on function t.job(int), t.token(int) to authenticated;

-- Отчёт бота о задании карточки n с ключом p_token (по умолчанию — действующий).
create function t.done(n int, p_result text, p_token uuid default null) returns text language sql as $$
  select t.try(format($q$select public.bot_job_done(%s, %L, %L)$q$, t.job(n), coalesce(p_token, t.token(n)), p_result))
$$;
create function t.fail(n int, p_error text, p_token uuid default null) returns text language sql as $$
  select t.try(format($q$select public.bot_job_fail(%s, %L, %L)$q$, t.job(n), coalesce(p_token, t.token(n)), p_error))
$$;
grant execute on function t.done(int, text, uuid), t.fail(int, text, uuid) to authenticated;

create function t.thread(n int) returns text language sql immutable as $$
  select format('{"guild_id": "700000000000000001", "thread_id": "7100000000000000%s"}', lpad(n::text, 2, '0'))
$$;

select is((select string_agg(c.name, ',' order by c.name) from public.bot_job j join public.card c on c.id = j.card_id
  where c.project_id = t.proj() and j.state = 'pending'), 'k01,k05,k06,k07',
  'в очереди треды объектов и стадии без оболочки, стадиям объекта тред не заказан');

-- Только сама учётная запись бота.
select t.web(1);
select is(t.try($$select * from public.bot_job_take(10)$$), 'bot_only', 'Founder не берёт задания бота');
select is(t.done(1, t.thread(1), gen_random_uuid()), 'bot_only', 'Founder не отмечает задание выполненным');
select is(t.fail(1, 'x', gen_random_uuid()), 'bot_only', 'Founder не отмечает неудачу');
select is(t.try(format($$update public.bot_job set state = 'done' where id = %s$$, t.job(1))), '42501',
  'очередь не меняется напрямую даже у Founder');
select t.web(2);
select is(t.try($$select * from public.bot_job_take(10)$$), 'bot_only', 'PM не берёт задания бота');
select t.bot(2);
select is(t.try($$select * from public.bot_job_take(10)$$), 'bot_only',
  'запрос бота от имени человека (с заголовком Discord) задания не берёт');
reset role;
select set_config('request.jwt.claims', jsonb_build_object('sub', t.uid(99), 'role', 'authenticated')::text, true);
select set_config('request.headers', jsonb_build_object('x-mop-discord-user-id', '799999999999999999')::text, true);
select is(t.try($$select * from public.bot_job_take(10)$$), 'bot_only',
  '… даже если Discord в заголовке не принадлежит никому в MOP');

-- Бот берёт задания.
select t.botself();
reset role;
create temporary table taken on commit drop as select * from public.bot_job_take(10);
select is((select string_agg(payload ->> 'card_name', ',' order by job_id) from taken where card_id in
  (t.k(1), t.k(5), t.k(6), t.k(7))), 'k01,k05,k06,k07', 'бот получил задания с названием карточки');
select is((select array[payload ->> 'project_name', payload ->> 'lane_name', payload ->> 'card_type'] from taken where card_id = t.k(1)),
  array['Карт5 Проект', 'Карт5 Промзона', 'MP asset'], 'в задании всё, что нужно для треда: проект, тема, тип');
select is((select array[state, attempts::text, (lease_token = (select lease_token from taken where card_id = t.k(1)))::text]
  from public.bot_job where id = t.job(1)), array['taken', '1', 'true'],
  'взятое задание помечено, попытка засчитана при выдаче, ключ выдан боту');
select t.botself();
select is(t.n(format($$select * from public.bot_job_take(10) where card_id in (%L, %L, %L, %L)$$,
  t.k(1), t.k(5), t.k(6), t.k(7))), 0, 'взятые задания второй раз не выдаются, пока не истёк срок');
select is(t.cards(), '', 'бот сам по себе карточек не видит: ему хватает задания');

-- Готово: тред записан в карточку — только с номерами треда и действующим ключом.
select is(t.done(1, '{}'), 'bot_job_result_invalid', 'задание «создать тред» без треда не закрыть');
select is(t.done(1, '{"guild_id": "1", "thread_id": "x"}'), 'bot_job_result_invalid', '… и с кривыми номерами тоже');
select is(t.done(1, t.thread(1), gen_random_uuid()), 'bot_job_lease_invalid', 'чужим ключом задание не закрыть');
select is(t.done(1, t.thread(1)), 'ok', 'бот сообщает, что тред создан');
select is(t.done(1, t.thread(2)), 'bot_job_not_found', 'выполненное задание не перезаписать');
select is(t.try(format($$select public.bot_job_done(-1, %L, '{}')$$, gen_random_uuid())), 'bot_job_not_found',
  'несуществующее задание не закрыть');
reset role;
select is((select array[discord_guild_id, discord_thread_id] from public.card where id = t.k(1)),
  array['700000000000000001', '710000000000000001'], 'в карточке ссылка на тред');
select is(
  (select array[l.via, coalesce(l.actor_person_id::text, 'нет'), l.new_data ->> 'discord_thread_id']
   from public.change_log l where l.table_name = 'card' and l.row_key ->> 'id' = t.k(1)::text and l.action = 'update'),
  array['bot', 'нет', '710000000000000001'], 'запись треда в журнале: через бота, не от имени человека');
select is((select array[state, coalesce(lease_token::text, 'нет')] from public.bot_job where id = t.job(1)),
  array['done', 'нет'], 'задание выполнено, ключ погашен');

-- Тред у карточки бывает один.
update public.card set discord_guild_id = '700000000000000001', discord_thread_id = '710000000000000055' where id = t.k(5);
select t.botself();
select is(t.done(5, t.thread(5)), 'thread_already_set', 'второй тред карточке не записать');

-- Неудача: задание возвращается в очередь.
select is(t.fail(6, 'Discord недоступен', gen_random_uuid()), 'bot_job_lease_invalid', 'чужим ключом о неудаче не сообщить');
select is(t.fail(6, 'Discord недоступен'), 'ok', 'бот сообщает о неудаче');
reset role;
select is((select array[state, error, coalesce(lease_token::text, 'нет')] from public.bot_job where id = t.job(6)),
  array['pending', 'Discord недоступен', 'нет'], 'задание вернулось в очередь с текстом ошибки');

-- Бот упал, не ответив: срок истёк — задание выдаётся снова с новым ключом, старый ключ не годится.
create temporary table old_token on commit drop as select t.token(7) as token;
update public.bot_job set taken_until = now() - interval '1 minute' where id = t.job(7);
select t.botself();
select is(t.done(7, t.thread(7)), 'bot_job_lease_invalid', 'после истечения срока отчёт не принимается');
select is(t.n(format($$select * from public.bot_job_take(10) where job_id in (%s, %s)$$, t.job(6), t.job(7))), 2,
  'возвращённое и просроченное задания выдаются снова');
select is(t.done(7, t.thread(7), (select token from old_token)), 'bot_job_lease_invalid',
  'отчёт со старым ключом после повторной выдачи не проходит');
reset role;
select is((select attempts from public.bot_job where id = t.job(7)), 2, 'каждая выдача — попытка');

-- Попытки кончились: просроченное задание больше не выдаётся, а уходит в failed.
update public.bot_job set attempts = 5, taken_until = now() - interval '1 minute' where id = t.job(7);
select t.botself();
select is(t.n(format($$select * from public.bot_job_take(10) where job_id = %s$$, t.job(7))), 0,
  'задание, исчерпавшее попытки, не выдаётся снова');
reset role;
select is((select state from public.bot_job where id = t.job(7)), 'failed', '… а становится failed');
update public.bot_job set attempts = 5 where id = t.job(6);
select t.botself();
select is(t.fail(6, 'снова'), 'ok', 'бот сообщает о пятой неудаче');
reset role;
select is((select state from public.bot_job where id = t.job(6)), 'failed', 'после пятой попытки задание failed');

-- Вернуть проваленное: только Founder, только веб.
select t.web(2);
select is(t.try(format($$select public.bot_job_retry(%s)$$, t.job(6))), 'action_denied', 'PM проваленное задание не возвращает');
select t.bot(4);
select is(t.try(format($$select public.bot_job_retry(%s)$$, t.job(6))), 'web_only', 'через бота задание не вернуть');
select t.web(1);
select is(t.try(format($$select public.bot_job_retry(%s)$$, t.job(1))), 'bot_job_not_failed', 'выполненное задание не возвращается');
select is(t.try($$select public.bot_job_retry(-1)$$), 'bot_job_not_found', 'несуществующее задание не вернуть');
select is(t.try(format($$select public.bot_job_retry(%s)$$, t.job(6))), 'ok', 'Founder возвращает проваленное задание в очередь');
reset role;
select is((select array[state, attempts::text] from public.bot_job where id = t.job(6)), array['pending', '0'],
  'задание снова в очереди, попытки с нуля');

-- Без входа и без роли.
select t.web(9);
select is(t.try($$select * from public.bot_job_take(1)$$), 'bot_only', 'вошедший без роли не берёт задания');
reset role;
select t.logout();
set local role anon;
select is(t.try($$select * from public.bot_job_take(1)$$), '42501', 'без входа функции очереди не вызвать');
select is(t.try(format($$select public.bot_job_retry(%s)$$, 1)), '42501', '… и возврат задания тоже');
reset role;

select * from finish();
rollback;
