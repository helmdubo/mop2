-- Запись времени, часть C: человек, у которого роль ещё не началась, и человек без роли вовсе.
-- Ни через бота, ни в вебе они не записывают время, не видят записей (даже своих), не правят и не
-- отменяют их, не получают табель, подсказки карточек и дней. Художник с действующей ролью рядом —
-- чтобы запреты не прошли впустую.
-- Тест строит свои выдуманные данные и не зависит от файла сидов.
begin;

create extension if not exists pgtap with schema extensions;

select plan(22);

-- ---------------------------------------------------------------------------------------------
-- Помощники
-- ---------------------------------------------------------------------------------------------

create schema t;
grant usage on schema t to authenticated, anon;

create function t.uid(n int) returns uuid language sql immutable
  as $$ select format('a0860000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.pid(n int) returns uuid language sql immutable
  as $$ select format('b0860000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.cell(n int) returns uuid language sql immutable
  as $$ select format('c0860000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.k(n int) returns uuid language sql immutable
  as $$ select format('f0860000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.e(n int) returns uuid language sql immutable
  as $$ select format('d0860000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.dc(n int) returns text language sql immutable
  as $$ select '8600000000000000' || lpad(n::text, 2, '0') $$;
create function t.proj() returns uuid language sql immutable
  as $$ select 'e0860000-0000-4000-8000-000000000001'::uuid $$;
create function t.lane() returns uuid language sql immutable
  as $$ select 'e0860000-0000-4000-8000-000000000011'::uuid $$;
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

-- Какие записи этого файла видит текущая роль: комментарии через запятую.
create function t.seen()
returns text
language plpgsql
as $$
declare
  v text;
begin
  select coalesce(string_agg(e.comment, ',' order by e.comment), '') into v
  from public.time_entry e where e.card_id::text like 'f0860000-%';
  return v;
exception
  when insufficient_privilege then return '';
  when others then return 'error ' || sqlstate;
end
$$;

create function t.log(p_card int, p_mark text) returns text language sql
  as $$ select t.try(format('select public.time_log(%L, %L, %L)', t.k(p_card), '1h', p_mark)) $$;

grant execute on all functions in schema t to authenticated, anon;

-- ---------------------------------------------------------------------------------------------
-- Выдуманные данные
-- ---------------------------------------------------------------------------------------------
-- Люди: 1 художник ячейки 1; 2 художник ячейки 1, роль начнётся через пять дней; 3 без роли.

insert into auth.users (id, email)
select t.uid(n), format('p%s@time6.example', n) from unnest(array[1, 2, 3, 99]) n;
insert into public.cell (id, name) values (t.cell(1), 'Время6 Альфа');
insert into public.person (id, display_name, country_code, timezone)
select t.pid(n), 'Время6 человек ' || n, 'RU', 'Europe/Moscow' from generate_series(1, 3) n;
insert into public.person_contact (person_id, email, discord_user_id, user_id)
select t.pid(n), format('p%s@time6.example', n), t.dc(n), t.uid(n) from generate_series(1, 3) n;
insert into public.bot_account (user_id, name) values (t.uid(99), 'Время6 бот');
insert into public.role_assignment (person_id, role_key, cell_id, valid_from) values
  (t.pid(1), 'artist', t.cell(1), '2020-01-01'),
  (t.pid(2), 'artist', t.cell(1), t.today(2) + 5);
-- Художнику 2 включили веб-галочку: она без действующей роли ничего не даёт.
update public.role_permission set enabled = true where role_key = 'artist' and permission_key = 'log_time_web';

insert into public.project (id, name, kind) values (t.proj(), 'Время6 Проект', 'client');
insert into public.lane (id, project_id, name) values (t.lane(), t.proj(), 'Время6 Тема');
-- k01 постоянная «Дейли»; k02 задача ячейки 1, ответственный 2.
insert into public.card (id, project_id, lane_id, card_type_id, name, cell_id, assignee_id, status_id, is_standing)
values
  (t.k(1), t.proj(), t.lane(), t.type_id('Дейли'), 'k01', null, null, t.status_id('New'), true),
  (t.k(2), t.proj(), t.lane(), t.type_id('Task'), 'k02', t.cell(1), t.pid(2), t.status_id('New'), false);
-- e1 — запись художника 1; e2 — запись человека 2 (под postgres: так, будто она осталась с прошлого раза).
insert into public.time_entry (id, person_id, card_id, work_date, minutes, comment) values
  (t.e(1), t.pid(1), t.k(1), t.today(1) - 1, 60, 'e1'),
  (t.e(2), t.pid(2), t.k(1), t.today(2) - 1, 60, 'e2');

-- ---------------------------------------------------------------------------------------------
-- Проверки
-- ---------------------------------------------------------------------------------------------

-- Рядом — художник с действующей ролью: у него всё работает.
select t.bot(1);
select is(t.log(1, 'a1-ok'), 'ok', 'художник с действующей ролью записывает');
select is(t.seen(), 'a1-ok,e1', 'и видит свои записи');

select t.bot(2);
select is(t.log(1, 'f2-bot'), 'action_denied', 'роль ещё не началась: через бота не записывает');
select is(t.log(2, 'f2-bot-own-card'), 'action_denied', 'даже на карточку, где он ответственный');
select is(t.seen(), '', 'и не видит записей, даже своей');
select is(t.try(format('select public.time_edit(%L, %L)', t.e(2), '2h')), 'time_entry_not_found', 'свою запись не исправляет');
select is(t.try(format('select public.time_void(%L)', t.e(2))), 'time_entry_not_found', 'и не отменяет');
select is(t.try(format('select public.time_edit(%L, %L)', t.e(1), '2h')), 'time_entry_not_found', 'чужую — тем более');
select is(t.try(format('select public.time_entry_history(%L)', t.e(2))), 'time_entry_not_found', 'историю не получает');
select is(t.try('select public.time_week()'), 'person_not_found', 'табель не получает');
select is((select count(*)::int from public.time_cards()), 0, 'подсказок карточек нет');
select is((select count(*)::int from public.time_days()), 0, 'подсказок дней нет');
select is((select count(*)::int from public.time_entries_recent()), 0, 'последних записей нет');
select t.web(2);
select is(t.log(1, 'f2-web'), 'action_denied', 'в вебе с галочкой — тоже не записывает');
select is(t.seen(), '', 'и не видит');

select t.bot(3);
select is(t.log(1, 'n3-bot'), 'action_denied', 'без роли через бота не записывает');
select is(t.seen(), '', 'и не видит');
select is(t.try(format('select public.time_edit(%L, %L)', t.e(1), '2h')), 'time_entry_not_found', 'и не правит');
select is(t.try('select public.time_week()'), 'person_not_found', 'и табель не получает');
select is((select count(*)::int from public.time_cards()), 0, 'и подсказок карточек нет');
select t.web(3);
select is(t.log(1, 'n3-web'), 'action_denied', 'без роли в вебе не записывает');
select is(t.seen(), '', 'и не видит');
reset role;

select * from finish();
rollback;
