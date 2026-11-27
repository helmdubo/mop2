-- Запись времени, часть C: кто видит записи и их историю, отметки записи и неизменность истории.
--   * художник — свои записи; Cell Lead — записи людей своей ячейки (по дню работы) и записи на
--     карточках своей ячейки; Team Lead, PM, Founder — все; через бота из них — только PM;
--   * история записи видна тому, кто видит запись, и не меняется никем, в том числе владельцем базы;
--   * запись не удаляется; поля «кто, на что, когда внесено» не меняются; отменённая не возвращается;
--   * отметки «внесено позже» и «исправлено» и тип часа видит каждый, кто видит запись.
-- Тест строит свои выдуманные данные и не зависит от файла сидов.
begin;

create extension if not exists pgtap with schema extensions;

select plan(51);

-- ---------------------------------------------------------------------------------------------
-- Помощники
-- ---------------------------------------------------------------------------------------------

create schema t;
grant usage on schema t to authenticated, anon;

create function t.uid(n int) returns uuid language sql immutable
  as $$ select format('a0830000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.pid(n int) returns uuid language sql immutable
  as $$ select format('b0830000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.cell(n int) returns uuid language sql immutable
  as $$ select format('c0830000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.k(n int) returns uuid language sql immutable
  as $$ select format('f0830000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.e(n int) returns uuid language sql immutable
  as $$ select format('d0830000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.dc(n int) returns text language sql immutable
  as $$ select '8300000000000000' || lpad(n::text, 2, '0') $$;
create function t.proj() returns uuid language sql immutable
  as $$ select 'e0830000-0000-4000-8000-000000000001'::uuid $$;
create function t.lane() returns uuid language sql immutable
  as $$ select 'e0830000-0000-4000-8000-000000000011'::uuid $$;
create function t.type_id(p_name text) returns uuid language sql stable
  as $$ select id from public.card_type where name = p_name $$;
create function t.status_id(p_name text) returns uuid language sql stable
  as $$ select id from public.status where name = p_name $$;
create function t.today(n int) returns date language sql stable security definer
  as $$ select private.person_today(t.pid(n)) $$;
-- Строка записи n под postgres: чтобы спросить вычисляемое поле о записи, которую человек не видит.
create function t.erow(n int) returns public.time_entry language sql stable security definer
  as $$ select * from public.time_entry where id = t.e(n) $$;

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
  from public.time_entry e where e.id::text like 'd0830000-%';
  return v;
exception
  when insufficient_privilege then return '';
  when others then return 'error ' || sqlstate;
end
$$;

-- Сколько строк истории записей этого файла видит текущая роль.
create function t.seen_revisions()
returns int
language plpgsql
as $$
declare
  v int;
begin
  select count(*) into v from public.time_entry_revision r where r.entry_id::text like 'd0830000-%';
  return v;
exception
  when insufficient_privilege then return 0;
  when others then return -1;
end
$$;

grant execute on all functions in schema t to authenticated, anon;

-- ---------------------------------------------------------------------------------------------
-- Выдуманные данные
-- ---------------------------------------------------------------------------------------------
-- Люди: 1 Founder, 2 PM, 3 Team Lead, 4 лид ячейки 1, 5 лид ячейки 2, 6 и 7 художники ячейки 1,
-- 8 художник ячейки 2, 9 перешёл из ячейки 1 в ячейку 2 позавчера, 10 бывший сотрудник.

insert into auth.users (id, email)
select t.uid(n), format('p%s@time3.example', n) from unnest(array[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 99]) n;

insert into public.cell (id, name) values (t.cell(1), 'Время3 Альфа'), (t.cell(2), 'Время3 Бета');

insert into public.person (id, display_name, country_code, timezone, status)
select t.pid(n), 'Время3 человек ' || n, 'RU', 'Europe/Moscow', case n when 10 then 'former' else 'employee' end
from generate_series(1, 10) n;

insert into public.person_contact (person_id, email, discord_user_id, user_id)
select t.pid(n), format('p%s@time3.example', n), t.dc(n), t.uid(n) from generate_series(1, 10) n;

insert into public.bot_account (user_id, name) values (t.uid(99), 'Время3 бот');

insert into public.role_assignment (person_id, role_key, cell_id, valid_from, valid_to) values
  (t.pid(1), 'founder', null, '2020-01-01', null),
  (t.pid(2), 'pm', null, '2020-01-01', null),
  (t.pid(3), 'team_lead', null, '2020-01-01', null),
  (t.pid(4), 'cell_lead', t.cell(1), '2020-01-01', null),
  (t.pid(5), 'cell_lead', t.cell(2), '2020-01-01', null),
  (t.pid(6), 'artist', t.cell(1), '2020-01-01', null),
  (t.pid(7), 'artist', t.cell(1), '2020-01-01', null),
  (t.pid(8), 'artist', t.cell(2), '2020-01-01', null),
  (t.pid(9), 'artist', t.cell(1), '2020-01-01', t.today(9) - 3),
  (t.pid(9), 'artist', t.cell(2), t.today(9) - 2, null),
  (t.pid(10), 'artist', t.cell(1), '2020-01-01', null);

insert into public.project (id, name, kind) values (t.proj(), 'Время3 Проект', 'client');
insert into public.lane (id, project_id, name) values (t.lane(), t.proj(), 'Время3 Тема');

-- k01 задача ячейки 1 (ответственный 6, исполнитель 8), k02 задача ячейки 2 (ответственный 8),
-- k03 постоянная «Дейли», k04 постоянная «Обучение» (внутренняя работа).
insert into public.card (id, project_id, lane_id, card_type_id, name, cell_id, assignee_id, status_id, is_standing)
values
  (t.k(1), t.proj(), t.lane(), t.type_id('Task'), 'k01', t.cell(1), t.pid(6), t.status_id('New'), false),
  (t.k(2), t.proj(), t.lane(), t.type_id('Task'), 'k02', t.cell(2), t.pid(8), t.status_id('New'), false),
  (t.k(3), t.proj(), t.lane(), t.type_id('Дейли'), 'k03', null, null, t.status_id('New'), true),
  (t.k(4), t.proj(), t.lane(), t.type_id('Обучение'), 'k04', null, null, t.status_id('New'), true);
insert into public.card_member (card_id, person_id, kind) values (t.k(1), t.pid(8), 'executor');

-- Записи (под postgres, мимо функций: триггеры даты внесения и истории работают).
insert into public.time_entry (id, person_id, card_id, work_date, minutes, comment) values
  (t.e(1), t.pid(6), t.k(1), t.today(6) - 1, 60, 'e1'),
  (t.e(2), t.pid(7), t.k(3), t.today(7) - 1, 60, 'e2'),
  (t.e(3), t.pid(8), t.k(2), t.today(8) - 1, 60, 'e3'),
  (t.e(4), t.pid(8), t.k(1), t.today(8) - 1, 60, 'e4'),
  (t.e(5), t.pid(9), t.k(3), t.today(9) - 4, 60, 'e5'),
  (t.e(6), t.pid(9), t.k(3), t.today(9) - 1, 60, 'e6'),
  (t.e(7), t.pid(2), t.k(3), t.today(2) - 1, 60, 'e7'),
  (t.e(8), t.pid(1), t.k(4), t.today(1) - 1, 60, 'e8'),
  (t.e(9), t.pid(10), t.k(3), t.today(10) - 1, 60, 'e9');
-- Полночь: внесено за секунду до полуночи по Москве и ровно в полночь.
insert into public.time_entry (id, person_id, card_id, work_date, minutes, comment, entered_at) values
  (t.e(10), t.pid(6), t.k(3), '2026-02-28', 30, 'e10', '2026-02-28 20:59:59+00'),
  (t.e(11), t.pid(6), t.k(3), '2026-02-28', 30, 'e11', '2026-02-28 21:00:00+00');

-- Постоянная карточка с ячейкой 2 (k05) и записи на неё художников 6 (ячейка 1) и 8 (ячейка 2).
-- Номера записей другие, чтобы не попасть в t.seen() и в счёт истории выше.
insert into public.card (id, project_id, lane_id, card_type_id, name, cell_id, status_id, is_standing)
values (t.k(5), t.proj(), t.lane(), t.type_id('Ретро'), 'k05', t.cell(2), t.status_id('New'), true);
insert into public.time_entry (id, person_id, card_id, work_date, minutes, comment) values
  ('d0839999-0000-4000-8000-000000000001', t.pid(6), t.k(5), t.today(6) - 1, 15, 's1'),
  ('d0839999-0000-4000-8000-000000000002', t.pid(8), t.k(5), t.today(8) - 1, 15, 's2');

-- ---------------------------------------------------------------------------------------------
-- Кто что видит
-- ---------------------------------------------------------------------------------------------

select t.web(6);
select is(t.seen(), 'e1,e10,e11', 'художник в вебе видит только свои записи');
select t.bot(6);
select is(t.seen(), 'e1,e10,e11', 'и через бота — то же');
select t.bot(8);
select is(t.seen(), 'e3,e4', 'художник другой ячейки — свои, в том числе на чужой карточке, где он исполнитель');
select t.bot(9);
select is(t.seen(), 'e5,e6', 'перешедший видит все свои записи, до и после перехода');
select t.bot(4);
select is(t.seen(), 'e1,e10,e11,e2,e4,e5,e9',
  'Cell Lead: люди его ячейки на день работы и записи на карточках его ячейки (e4 — чужой человек на его карточке)');
select t.web(4);
select is(t.seen(), 'e1,e10,e11,e2,e4,e5,e9', 'в вебе у Cell Lead — то же');
select t.bot(5);
select is(t.seen(), 'e3,e4,e6', 'лид другой ячейки — свою ячейку, а записи перешедшего только с дня перехода');
select t.web(2);
select is(t.seen(), 'e1,e10,e11,e2,e3,e4,e5,e6,e7,e8,e9', 'PM в вебе видит все записи');
select t.bot(2);
select is(t.seen(), 'e1,e10,e11,e2,e3,e4,e5,e6,e7,e8,e9', 'и через бота');
select t.web(3);
select is(t.seen(), 'e1,e10,e11,e2,e3,e4,e5,e6,e7,e8,e9', 'Team Lead в вебе — все');
select t.bot(3);
select is(t.seen(), '', 'Team Lead через бота — ничего');
select t.web(1);
select is(t.seen(), 'e1,e10,e11,e2,e3,e4,e5,e6,e7,e8,e9', 'Founder в вебе — все');
select t.bot(1);
select is(t.seen(), '', 'Founder через бота — ничего');
select t.web(10);
select is(t.seen(), '', 'бывший сотрудник не видит даже свои записи');
select t.login(t.uid(99));
select is(t.seen(), '', 'сам бот без человека записей не видит');

-- Известная граница: лид ячейки постоянной карточки видит записи всех, кто на неё писал.
select t.bot(5);
select is((select string_agg(comment, ',' order by comment) from public.time_entry where id::text like 'd0839999-%'),
  's1,s2', 'лид ячейки постоянной карточки видит записи всех на ней, и человека чужой ячейки');
select t.bot(4);
select is((select count(*)::int from public.time_entry where id = 'd0839999-0000-4000-8000-000000000002'), 0,
  'лид другой ячейки запись чужого человека на этой карточке не видит');
select is((select count(*)::int from public.time_entry where id = 'd0839999-0000-4000-8000-000000000001'), 1,
  'а запись человека своей ячейки — видит, как любую его запись');

-- История видна вместе с записью.
select t.bot(6);
select is(t.seen_revisions(), 3, 'художник видит историю только своих записей');
select is(t.try(format('select public.time_entry_history(%L)', t.e(3))), 'time_entry_not_found',
  'историю чужой записи не получить и функцией');
select t.bot(4);
select is(t.seen_revisions(), 7, 'Cell Lead видит историю тех записей, которые видит');
select is((select count(*)::int from public.time_entry_history(t.e(5))), 1, 'и получает её функцией');
select t.bot(5);
select is(t.try(format('select public.time_entry_history(%L)', t.e(5))), 'time_entry_not_found',
  'лид другой ячейки историю записи до перехода не получает');

-- ---------------------------------------------------------------------------------------------
-- Отметки записи
-- ---------------------------------------------------------------------------------------------

select t.bot(6);
select is((select format('%s|%s|%s|%s', days_late, is_late, is_edited, hour_type)
           from public.time_entry e cross join lateral (select public.days_late(e), public.is_late(e),
             public.is_edited(e), public.hour_type(e)) f (days_late, is_late, is_edited, hour_type)
           where e.id = t.e(1)),
  '1|t|f|new', 'отметки своей записи: внесена через день, не исправлена, новая работа');
select is((select public.days_late(e) from public.time_entry e where e.id = t.e(10)), 0,
  'внесено за секунду до полуночи — тот же день');
select is((select public.days_late(e) from public.time_entry e where e.id = t.e(11)), 1,
  'внесено в полночь — уже на следующий день');
select is((select public.can_edit(e) from public.time_entry e where e.id = t.e(1)), true, 'свою запись можно исправить');
select is(public.hour_type(t.erow(3)), null, 'о чужой записи вычисляемое поле молчит');
select is(public.can_edit(t.erow(3)), null, 'и о праве её исправить — тоже');
select t.web(2);
select is((select public.hour_type(e) from public.time_entry e where e.id = t.e(7)), 'internal',
  'время на постоянной карточке проектных накладных — internal');
select is((select public.hour_type(e) from public.time_entry e where e.id = t.e(8)), 'internal',
  'на внутренней работе студии — тоже internal');
select is((select public.is_late(e) from public.time_entry e where e.id = t.e(3)), true,
  'отметку «внесено позже» видит каждый, кто видит запись');
select is((select public.can_edit(e) from public.time_entry e where e.id = t.e(3)), false,
  'PM, который не PM проекта, чужую запись исправить не может');
reset role;

-- Прямая правка под владельцем базы тоже попадает в историю (через «system»): запрос без входа.
select set_config('request.jwt.claims', '{}', true), set_config('request.headers', '{}', true);
update public.time_entry set minutes = 90 where id = t.e(1);
select is(
  (select format('%s|%s|%s|%s', kind, via, coalesce(actor_person_id::text, '-'), old_minutes || '>' || new_minutes)
   from public.time_entry_revision where entry_id = t.e(1) order by id desc limit 1),
  'edit|system|-|60>90', 'прямая правка записана в истории как системная');
select is((select format('%s|%s', kind, via) from public.time_entry_revision where entry_id = t.e(2)),
  'create|system', 'создание записи — первая строка истории');
select t.bot(6);
select is((select public.is_edited(e) from public.time_entry e where e.id = t.e(1)), true, 'отметка «исправлено» появилась');
reset role;

-- ---------------------------------------------------------------------------------------------
-- Неизменность
-- ---------------------------------------------------------------------------------------------

select throws_ok(format($$update public.time_entry_revision set new_minutes = 1 where entry_id = %L$$, t.e(1)),
  '42501', 'history_append_only', 'историю записи не исправить даже владельцу базы');
select throws_ok(format($$delete from public.time_entry_revision where entry_id = %L$$, t.e(1)),
  '42501', 'history_append_only', 'и не удалить');
select throws_ok($$truncate public.time_entry_revision$$, '42501', 'history_append_only', 'и не очистить');
select throws_ok(format($$delete from public.time_entry where id = %L$$, t.e(2)),
  '42501', 'time_entry_not_deletable', 'запись времени не удаляется, а отменяется');
select throws_ok($$truncate public.time_entry cascade$$, '42501', null, 'и таблицу не очистить');
select throws_ok(format($$update public.time_entry set card_id = %L where id = %L$$, t.k(4), t.e(2)),
  '23514', 'time_entry_field_fixed', 'карточку записи не поменять: отменяют и вносят заново');
select throws_ok(format($$update public.time_entry set person_id = %L where id = %L$$, t.pid(7), t.e(1)),
  '23514', 'time_entry_field_fixed', 'автора записи не поменять');
update public.time_entry set is_voided = true where id = t.e(9);
select throws_ok(format($$update public.time_entry set is_voided = false where id = %L$$, t.e(9)),
  '23514', 'time_entry_voided', 'отмена окончательна: вернуть запись нельзя');

select t.web(1);
select is(t.try(format($$update public.time_entry set minutes = 1 where id = %L$$, t.e(1))), '42501',
  'писать в записи напрямую не может даже Founder');
select is(t.try(format($$insert into public.time_entry (person_id, card_id, work_date, minutes, comment)
  values (%L, %L, current_date, 1, 'x')$$, t.pid(1), t.k(3))), '42501', 'и вставлять мимо функции — тоже');
select is(t.try(format($$insert into public.time_entry_revision (entry_id, kind, via, new_minutes, new_work_date, new_comment)
  values (%L, 'edit', 'web', 1, current_date, 'x')$$, t.e(1))), '42501', 'и дописывать историю руками');
reset role;

select is(
  (select count(*)::int from information_schema.role_table_grants
   where table_schema = 'public' and table_name in ('time_entry', 'time_entry_revision')
     and grantee in ('anon', 'authenticated') and privilege_type <> 'SELECT'),
  0, 'у пользователей API на записи и их историю есть только чтение');
select is(
  (select count(*)::int from information_schema.role_table_grants
   where table_schema = 'public' and table_name in ('time_entry', 'time_entry_revision') and grantee = 'anon'),
  0, 'без входа записей не видно совсем');
select is(
  (select count(*)::int from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('time_log', 'time_edit', 'time_void', 'days_late', 'is_late', 'is_edited', 'hour_type',
                       'can_edit', 'time_cards', 'time_cards_for_thread', 'time_days', 'time_entries_recent',
                       'time_entry_history', 'time_week', 'card_set_standing')),
  15, 'все пятнадцать новых функций API на месте');
select is(
  (select coalesce(string_agg(p.proname, ',' order by p.proname), '') from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('time_log', 'time_edit', 'time_void', 'days_late', 'is_late', 'is_edited', 'hour_type',
                       'can_edit', 'time_cards', 'time_cards_for_thread', 'time_days', 'time_entries_recent',
                       'time_entry_history', 'time_week', 'card_set_standing')
     and has_function_privilege('anon', p.oid, 'EXECUTE')),
  '', 'без входа ни одну из них не вызвать');

select * from finish();
rollback;
