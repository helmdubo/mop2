-- Запись времени, часть C: исправление, отмена и потолок 24 часа за день.
--   * автор исправляет и отменяет свою запись (через бота; в вебе — с галочкой log_time_web);
--   * PM проекта — чужие записи в своём проекте, кроме записей Founder, в вебе и через бота
--     (галочка edit_project_time), с причиной;
--   * Founder — любую запись, только в вебе, с причиной;
--   * лид, Team Lead, PM чужого проекта чужие записи не исправляют;
--   * отменённая запись не считается и не меняется; отмена окончательна;
--   * за день у человека не больше 24 часов — при записи, правке, переносе дня; отменённые не в счёт;
--   * будущий день проверяется по поясу автора, а не того, кто исправляет.
-- Тест строит свои выдуманные данные и не зависит от файла сидов.
begin;

create extension if not exists pgtap with schema extensions;

select plan(47);

-- ---------------------------------------------------------------------------------------------
-- Помощники
-- ---------------------------------------------------------------------------------------------

create schema t;
grant usage on schema t to authenticated, anon;

create function t.uid(n int) returns uuid language sql immutable
  as $$ select format('a0820000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.pid(n int) returns uuid language sql immutable
  as $$ select format('b0820000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.cell(n int) returns uuid language sql immutable
  as $$ select format('c0820000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.k(n int) returns uuid language sql immutable
  as $$ select format('f0820000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.dc(n int) returns text language sql immutable
  as $$ select '8200000000000000' || lpad(n::text, 2, '0') $$;
create function t.proj(n int) returns uuid language sql immutable
  as $$ select format('e0820000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.lane(n int) returns uuid language sql immutable
  as $$ select format('e0820000-0000-4000-8000-%s', lpad((10 + n)::text, 12, '0'))::uuid $$;
create function t.type_id(p_name text) returns uuid language sql stable
  as $$ select id from public.card_type where name = p_name $$;
create function t.status_id(p_name text) returns uuid language sql stable
  as $$ select id from public.status where name = p_name $$;
create function t.today(n int) returns date language sql stable security definer
  as $$ select private.person_today(t.pid(n)) $$;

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

-- Номера записей по метке, которую дал тест (комментарий может меняться правками).
create table t.ids (mark text primary key, id uuid not null);
grant select, insert on t.ids to authenticated;

create function t.log(p_card int, p_time text, p_mark text, p_day text default null)
returns text
language plpgsql
as $$
declare
  v_id uuid;
begin
  execute format('select public.time_log(%L, %L, %L, %L)', t.k(p_card), p_time, p_mark, p_day) into v_id;
  insert into t.ids (mark, id) values (p_mark, v_id);
  return 'ok';
exception when others then
  return case when sqlerrm ~ '^[a-z][a-z0-9_]*$' then sqlerrm else sqlstate end;
end
$$;

create function t.eid(p_mark text) returns uuid language sql stable
  as $$ select id from t.ids where mark = p_mark $$;

create function t.edit(p_mark text, p_time text, p_day text default null, p_comment text default null, p_reason text default null)
returns text language sql
  as $$ select t.try(format('select public.time_edit(%L, %L, %L, %L, %L)', t.eid(p_mark), p_time, p_day, p_comment, p_reason)) $$;

create function t.void(p_mark text, p_reason text default null)
returns text language sql
  as $$ select t.try(format('select public.time_void(%L, %L)', t.eid(p_mark), p_reason)) $$;

-- Запись как она лежит в базе (под postgres).
create function t.row(p_mark text) returns public.time_entry language sql stable security definer
  as $$ select * from public.time_entry where id = t.eid(p_mark) $$;
create function t.revisions(p_mark text) returns text language sql stable security definer
  as $$ select coalesce(string_agg(kind, ',' order by id), '') from public.time_entry_revision where entry_id = t.eid(p_mark) $$;

grant execute on all functions in schema t to authenticated, anon;

-- ---------------------------------------------------------------------------------------------
-- Выдуманные данные
-- ---------------------------------------------------------------------------------------------
-- Люди: 1 Founder, 2 PM проекта 1, 3 PM проекта 2, 4 лид ячейки 1, 6 и 7 художники ячейки 1
-- (у 7 роль с 10 дней назад, до неё — художник ячейки 2 с 30 по 11 дней назад), 8 Team Lead,
-- 10 художник ячейки 1 с поясом Pacific/Kiritimati.

insert into auth.users (id, email)
select t.uid(n), format('p%s@time2.example', n) from unnest(array[1, 2, 3, 4, 6, 7, 8, 10, 99]) n;

insert into public.cell (id, name) values (t.cell(1), 'Время2 Альфа'), (t.cell(2), 'Время2 Бета');

insert into public.person (id, display_name, country_code, timezone)
select t.pid(n), 'Время2 человек ' || n,
  case n when 10 then 'KI' else 'RU' end,
  case n when 10 then 'Pacific/Kiritimati' else 'Europe/Moscow' end
from unnest(array[1, 2, 3, 4, 6, 7, 8, 10]) n;

insert into public.person_contact (person_id, email, discord_user_id, user_id)
select t.pid(n), format('p%s@time2.example', n), t.dc(n), t.uid(n) from unnest(array[1, 2, 3, 4, 6, 7, 8, 10]) n;

insert into public.bot_account (user_id, name) values (t.uid(99), 'Время2 бот');

insert into public.role_assignment (person_id, role_key, cell_id, valid_from) values
  (t.pid(1), 'founder', null, '2020-01-01'),
  (t.pid(2), 'pm', null, '2020-01-01'),
  (t.pid(3), 'pm', null, '2020-01-01'),
  (t.pid(4), 'cell_lead', t.cell(1), '2020-01-01'),
  (t.pid(6), 'artist', t.cell(1), '2020-01-01'),
  (t.pid(7), 'artist', t.cell(1), t.today(7) - 10),
  (t.pid(8), 'team_lead', null, '2020-01-01'),
  (t.pid(10), 'artist', t.cell(1), '2020-01-01');

insert into public.role_assignment (person_id, role_key, cell_id, valid_from, valid_to) values
  (t.pid(7), 'artist', t.cell(2), t.today(7) - 30, t.today(7) - 11);

insert into public.project (id, name, kind, pm_person_id) values
  (t.proj(1), 'Время2 Проект 1', 'client', t.pid(2)),
  (t.proj(2), 'Время2 Проект 2', 'client', t.pid(3));
insert into public.lane (id, project_id, name) values
  (t.lane(1), t.proj(1), 'Время2 Тема 1'), (t.lane(2), t.proj(2), 'Время2 Тема 2');

-- k01 задача ячейки 1 проекта 1, ответственный 7; k08 постоянная «Дейли» проекта 1; k09 — проекта 2.
insert into public.card (id, project_id, lane_id, card_type_id, name, cell_id, assignee_id, status_id, is_standing)
values
  (t.k(1), t.proj(1), t.lane(1), t.type_id('Task'), 'k01', t.cell(1), t.pid(7), t.status_id('New'), false),
  (t.k(8), t.proj(1), t.lane(1), t.type_id('Дейли'), 'k08', null, null, t.status_id('New'), true),
  (t.k(9), t.proj(2), t.lane(2), t.type_id('Дейли'), 'k09', null, null, t.status_id('New'), true);

-- Записи, на которых пробуют правки.
select t.bot(6);
select t.log(8, '20h', 'cap-20h', (t.today(6) - 1)::text) is not null;
select t.log(8, '4h', 'cap-4h', (t.today(6) - 1)::text) is not null;
select t.log(8, '3h', 'other-day-3h', (t.today(6) - 2)::text) is not null;
select t.log(8, '2h', 'own', (t.today(6) - 3)::text) is not null;
select t.log(8, '1h', 'own-void', (t.today(6) - 3)::text) is not null;
select t.log(8, '1h', 'pm-target', (t.today(6) - 4)::text) is not null;
select t.log(9, '1h', 'other-project', (t.today(6) - 4)::text) is not null;
select t.log(8, '1h', 'founder-target-by-founder', (t.today(6) - 4)::text) is not null;
select t.bot(7);
select t.log(1, '1h', 'a7-k01', (t.today(7) - 2)::text) is not null;
select t.web(1);
select t.log(8, '1h', 'founder-own', (t.today(1) - 1)::text) is not null;
select t.bot(10);
select t.log(8, '1h', 'kiritimati', (t.today(10) - 1)::text) is not null;
reset role;

select is((select count(*)::int from t.ids), 11, 'все пробные записи внесены');

-- ---------------------------------------------------------------------------------------------
-- Потолок 24 часа за день
-- ---------------------------------------------------------------------------------------------

select t.bot(6);
select is(t.log(8, '1m', 'cap-over', (t.today(6) - 1)::text), 'time_day_cap', 'при 24 часах за день ещё минута — нет');
select is(t.edit('cap-20h', '20h 1m'), 'time_day_cap', 'правка, которая поднимает день выше 24 часов, — нет');
select is(t.edit('other-day-3h', null, (t.today(6) - 1)::text), 'time_day_cap', 'перенос записи на полный день — нет');
select is(t.void('cap-4h'), 'ok', 'отмена записи');
select is(t.log(8, '4h', 'cap-again', (t.today(6) - 1)::text), 'ok', 'отменённая запись не считается: день снова вмещает 4 часа');
select is(t.log(8, '24h', 'full-day', (t.today(6) - 5)::text), 'ok', 'одна запись ровно на 24 часа — можно');
select is(t.log(8, '1m', 'full-day-over', (t.today(6) - 5)::text), 'time_day_cap', 'к ней ничего не добавить');

-- ---------------------------------------------------------------------------------------------
-- Автор
-- ---------------------------------------------------------------------------------------------

select is(t.edit('own', '2h 30m', null, 'own: fixed'), 'ok', 'автор через бота исправляет время и комментарий');
select is((select format('%s|%s', minutes, comment) from t.row('own')), '150|own: fixed', 'правка сохранена');
select is(t.edit('own', '2h 30m', null, 'own: fixed'), 'ok', 'правка без изменений проходит');
select is(t.revisions('own'), 'create,edit', 'и не добавляет строку истории');
select is(t.edit('own', null, null, ''), 'time_comment_required', 'комментарий правкой не стереть');
select is(t.edit('own', null, (t.today(6) + 1)::text), 'work_day_future', 'на будущий день не перенести');
select is(t.edit('own', '1h 90m'), 'time_minutes_over_59', 'время правки разбирается так же');
select is(t.edit('a7-k01', '2h'), 'time_entry_not_found', 'чужую запись художник не видит и не исправляет');
select t.web(6);
select is(t.edit('own', '3h'), 'action_denied', 'в вебе без галочки log_time_web автор не исправляет');
select t.bot(7);
select is(t.edit('a7-k01', null, (t.today(7) - 20)::text), 'time_card_not_allowed',
  'перенос на день, когда у автора не было права на карточку, — нет');
select is(t.edit('a7-k01', null, (t.today(7) - 40)::text), 'work_day_no_role',
  'перенос на день, когда у автора не было никакой роли в MOP, — нет');
select t.bot(6);
select is(t.void('own-void'), 'ok', 'автор отменяет свою запись без причины');
select is(t.void('own-void'), 'time_entry_voided', 'отменённую второй раз не отменить');
select is(t.edit('own-void', '2h'), 'time_entry_voided', 'отменённую не исправить');

-- ---------------------------------------------------------------------------------------------
-- Чужие записи
-- ---------------------------------------------------------------------------------------------

select t.bot(4);
select is(t.edit('pm-target', '2h', null, null, 'lead'), 'action_denied', 'лид ячейки чужую запись видит, но не исправляет');
select t.web(8);
select is(t.edit('pm-target', '2h', null, null, 'tl'), 'action_denied', 'Team Lead — тоже нет');
select t.web(3);
select is(t.edit('pm-target', '2h', null, null, 'pm3'), 'action_denied', 'PM чужого проекта — нет');
select t.web(2);
select is(t.edit('pm-target', '2h'), 'time_reason_required', 'PM проекта исправляет только с причиной');
select is(t.edit('pm-target', '2h', null, null, 'client call was shorter'), 'ok', 'PM проекта в вебе исправляет с причиной');
select is(t.edit('other-project', '2h', null, null, 'pm2'), 'action_denied', 'запись в чужом проекте PM не исправляет');
select is(t.edit('founder-own', '2h', null, null, 'pm2'), 'action_denied', 'запись Founder PM не исправляет');
select t.bot(2);
select is(t.edit('pm-target', '1h 30m', null, null, 'from Discord'), 'ok', 'PM проекта исправляет и через бота');
select is(t.edit('kiritimati', null, t.today(10)::text, null, 'tz'), 'ok',
  'день записи сверяется с поясом автора (UTC+14), а не PM');
select is(t.edit('kiritimati', null, (t.today(10) + 1)::text, null, 'tz'), 'work_day_future',
  'завтрашний день автора — нет');
reset role;
update public.role_permission set enabled = false where role_key = 'pm' and permission_key = 'edit_project_time';
select t.bot(2);
select is(t.edit('pm-target', '1h', null, null, 'off'), 'action_denied', 'без галочки edit_project_time через бота — нет');
select t.web(2);
select is(t.edit('pm-target', '1h', null, null, 'off'), 'action_denied', 'и в вебе — нет');
reset role;
update public.role_permission set enabled = true where role_key = 'pm' and permission_key = 'edit_project_time';
select t.bot(2);
select is(t.void('pm-target', 'duplicate'), 'ok', 'PM проекта отменяет запись через бота с причиной');

select t.web(1);
select is(t.edit('founder-target-by-founder', '2h'), 'time_reason_required', 'Founder исправляет чужое только с причиной');
select is(t.edit('founder-target-by-founder', '2h', null, null, 'founder fix'), 'ok', 'Founder в вебе исправляет любую запись');
select is(t.edit('other-project', '2h', null, null, 'founder fix'), 'ok', 'в любом проекте');
select is(t.edit('founder-own', '1h 30m'), 'ok', 'свою — без причины');
select is(t.edit('other-project', null, '2019-06-01', null, 'founder move'), 'work_day_no_role',
  'Founder не переносит чужую запись на день, когда у автора не было роли');
select t.web(2);
select is(t.edit('founder-target-by-founder', null, '2019-06-01', null, 'pm move'), 'work_day_no_role',
  'PM проекта — тоже');
select t.bot(1);
select is(t.edit('other-project', '3h', null, null, 'bot'), 'time_entry_not_found', 'Founder через бота не действует');
reset role;

-- ---------------------------------------------------------------------------------------------
-- Что осталось в истории
-- ---------------------------------------------------------------------------------------------

select is(t.revisions('pm-target'), 'create,edit,edit,void', 'правки PM и отмена — в истории записи');
select is(
  (select format('%s|%s|%s|%s|%s', actor_person_id = t.pid(2), via, old_minutes, new_minutes, reason)
   from public.time_entry_revision where entry_id = t.eid('pm-target') and kind = 'edit' order by id limit 1),
  't|web|60|120|client call was shorter',
  'история: кто, через что, было, стало и причина');
select is(
  (select format('%s|%s', via, reason) from public.time_entry_revision
   where entry_id = t.eid('pm-target') and kind = 'void'),
  'bot|duplicate', 'отмена через бота с причиной');
select is((select is_voided from t.row('pm-target')), true, 'запись отменена, но на месте');
select is(
  (select coalesce(sum(minutes), 0)::int from public.time_entry
   where person_id = t.pid(6) and work_date = t.today(6) - 1 and not is_voided),
  1440, 'за полный день ровно 24 часа: отменённая запись не в сумме');

select * from finish();
rollback;
