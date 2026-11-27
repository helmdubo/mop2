-- Запись времени, часть C: табель за неделю и подсказки для записи.
--   * time_week — неделя человека с понедельника по воскресенье по ЕГО часовому поясу: записи,
--     суммы по дням и по карточкам, отменённые в списке, но не в суммах;
--   * смотрят: сам человек; PM — любого (и через бота, по Discord); Cell Lead — людей своей ячейки;
--     Team Lead и Founder — в вебе. Неизвестный Discord и человек, которого смотреть нельзя, дают
--     один и тот же ответ; Discord и почты в ответе нет;
--   * time_cards — карточки, на которые я могу записать время (мои и постоянные), с поиском, не
--     больше 25, сначала с самой свежей активностью; time_cards_for_thread — то же по треду;
--   * time_days — сегодня и прошлые дни по поясу человека; time_entries_recent — мои записи.
-- Тест строит свои выдуманные данные и не зависит от файла сидов (его постоянные карточки
-- отсекаются по проекту).
begin;

create extension if not exists pgtap with schema extensions;

select plan(49);

-- ---------------------------------------------------------------------------------------------
-- Помощники
-- ---------------------------------------------------------------------------------------------

create schema t;
grant usage on schema t to authenticated, anon;

create function t.uid(n int) returns uuid language sql immutable
  as $$ select format('a0840000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.pid(n int) returns uuid language sql immutable
  as $$ select format('b0840000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.cell(n int) returns uuid language sql immutable
  as $$ select format('c0840000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.k(n int) returns uuid language sql immutable
  as $$ select format('f0840000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.e(n int) returns uuid language sql immutable
  as $$ select format('d0840000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.dc(n int) returns text language sql immutable
  as $$ select '8400000000000000' || lpad(n::text, 2, '0') $$;
create function t.proj() returns uuid language sql immutable
  as $$ select 'e0840000-0000-4000-8000-000000000001'::uuid $$;
create function t.lane() returns uuid language sql immutable
  as $$ select 'e0840000-0000-4000-8000-000000000011'::uuid $$;
create function t.type_id(p_name text) returns uuid language sql stable
  as $$ select id from public.card_type where name = p_name $$;
create function t.status_id(p_name text) returns uuid language sql stable
  as $$ select id from public.status where name = p_name $$;
create function t.today(n int) returns date language sql stable security definer
  as $$ select private.person_today(t.pid(n)) $$;
-- Понедельник недели, в которой сегодня человека n.
create function t.ws(n int) returns date language sql stable
  as $$ select date_trunc('week', t.today(n)::timestamp)::date $$;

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

-- Карточки проекта этого файла, которые предлагает time_cards: названия по алфавиту.
create function t.cards(p_search text default null)
returns text language sql
  as $$ select coalesce(string_agg(card_name, ',' order by card_name), '')
        from public.time_cards(p_search, 25) where project_id = t.proj() $$;

grant execute on all functions in schema t to authenticated, anon;

-- ---------------------------------------------------------------------------------------------
-- Выдуманные данные
-- ---------------------------------------------------------------------------------------------
-- Люди: 1 Founder, 2 PM, 3 Team Lead, 4 лид ячейки 1, 5 лид ячейки 2, 6 художник ячейки 1,
-- 7 художник ячейки 2, 8 художник ячейки 1 с поясом Pacific/Kiritimati, 9 художник ячейки 1 без Discord.

insert into auth.users (id, email)
select t.uid(n), format('p%s@time4.example', n) from unnest(array[1, 2, 3, 4, 5, 6, 7, 8, 9, 99]) n;

insert into public.cell (id, name) values (t.cell(1), 'Время4 Альфа'), (t.cell(2), 'Время4 Бета');

insert into public.person (id, display_name, country_code, timezone)
select t.pid(n), 'Время4 человек ' || n,
  case n when 8 then 'KI' else 'RU' end,
  case n when 8 then 'Pacific/Kiritimati' else 'Europe/Moscow' end
from generate_series(1, 9) n;

insert into public.person_contact (person_id, email, discord_user_id, user_id)
select t.pid(n), format('p%s@time4.example', n), case when n = 9 then null else t.dc(n) end, t.uid(n)
from generate_series(1, 9) n;

insert into public.bot_account (user_id, name) values (t.uid(99), 'Время4 бот');

insert into public.role_assignment (person_id, role_key, cell_id, valid_from) values
  (t.pid(1), 'founder', null, '2020-01-01'),
  (t.pid(2), 'pm', null, '2020-01-01'),
  (t.pid(3), 'team_lead', null, '2020-01-01'),
  (t.pid(4), 'cell_lead', t.cell(1), '2020-01-01'),
  (t.pid(5), 'cell_lead', t.cell(2), '2020-01-01'),
  (t.pid(6), 'artist', t.cell(1), '2020-01-01'),
  (t.pid(7), 'artist', t.cell(2), '2020-01-01'),
  (t.pid(8), 'artist', t.cell(1), '2020-01-01'),
  (t.pid(9), 'artist', t.cell(1), '2020-01-01');

insert into public.project (id, name, kind) values (t.proj(), 'Время4 Проект', 'client');
insert into public.lane (id, project_id, name) values (t.lane(), t.proj(), 'Время4 Тема');

-- k01 объект ячейки 1 с тредом, ответственный 6; его стадии k02 и k03 (ответственный 6) и k04 (9);
-- k05 постоянная «Дейли»; k06 задача 6 в архиве; k07 задача 6 «Фасад склада».
insert into public.card (id, project_id, lane_id, card_type_id, name, cell_id, assignee_id, status_id,
  is_standing, is_archived, discord_guild_id, discord_thread_id)
values
  (t.k(1), t.proj(), t.lane(), t.type_id('MP asset'), 'k01', t.cell(1), t.pid(6), t.status_id('New'),
    false, false, '840000000000000001', '840000000000000101'),
  (t.k(5), t.proj(), t.lane(), t.type_id('Дейли'), 'k05', null, null, t.status_id('New'), true, false, null, null),
  (t.k(6), t.proj(), t.lane(), t.type_id('Task'), 'k06', t.cell(1), t.pid(6), t.status_id('New'), false, true, null, null),
  (t.k(7), t.proj(), t.lane(), t.type_id('Task'), 'k07 Фасад склада', t.cell(1), t.pid(6), t.status_id('New'),
    false, false, null, null);
insert into public.card (id, project_id, lane_id, parent_id, card_type_id, name, cell_id, assignee_id, status_id)
values
  (t.k(2), t.proj(), t.lane(), t.k(1), t.type_id('lod00'), 'k02', t.cell(1), t.pid(6), t.status_id('New')),
  (t.k(3), t.proj(), t.lane(), t.k(1), t.type_id('ref/blockout'), 'k03', t.cell(1), t.pid(6), t.status_id('New')),
  (t.k(4), t.proj(), t.lane(), t.k(1), t.type_id('misc'), 'k04', t.cell(1), t.pid(9), t.status_id('New'));

-- Записи художника 6 вокруг этой недели (понедельник — t.ws(6)).
insert into public.time_entry (id, person_id, card_id, work_date, minutes, comment, entered_at) values
  (t.e(1), t.pid(6), t.k(2), t.ws(6),     60,  'e1 mon', now()),
  (t.e(2), t.pid(6), t.k(2), t.ws(6) + 1, 30,  'e2 tue', now()),
  (t.e(3), t.pid(6), t.k(5), t.ws(6),     45,  'e3 mon daily', now()),
  (t.e(4), t.pid(6), t.k(2), t.ws(6),     120, 'e4 voided', now()),
  (t.e(5), t.pid(6), t.k(2), t.ws(6) - 1, 15,  'e5 last sunday', now()),
  (t.e(6), t.pid(6), t.k(7), t.ws(6) + 6, 10,  'e6 sunday', now()),
  (t.e(7), t.pid(6), t.k(3), t.ws(6) - 10, 5,  'e7 newest', now() + interval '1 hour');
update public.time_entry set is_voided = true where id = t.e(4);

-- ---------------------------------------------------------------------------------------------
-- Табель за неделю
-- ---------------------------------------------------------------------------------------------

select t.bot(6);
reset role;
create temp table w6 as select public.time_week() as w;
select is((select (w ->> 'week_start')::date from w6), t.ws(6), 'неделя начинается с понедельника');
select is((select extract(isodow from (w ->> 'week_start')::date)::int from w6), 1, 'и это правда понедельник');
select is((select (w ->> 'week_end')::date from w6), t.ws(6) + 6, 'и кончается воскресеньем');
select is((select (w ->> 'total_minutes')::int from w6), 145, 'сумма недели без отменённой записи и без прошлой недели');
select is((select array_agg((d ->> 'minutes')::int order by d ->> 'work_day') from w6, jsonb_array_elements(w -> 'days') d),
  array[105, 30, 0, 0, 0, 0, 10], 'суммы по семи дням');
select is((select jsonb_array_length(w -> 'entries') from w6), 5, 'в списке пять записей недели, отменённая тоже');
select is((select count(*)::int from w6, jsonb_array_elements(w -> 'entries') x where (x ->> 'is_voided')::boolean), 1,
  'отменённая помечена');
select is(
  (select string_agg(format('%s=%s:%s', c ->> 'card_name', c ->> 'minutes', c -> 'days'), ' ' order by c ->> 'card_name')
   from w6, jsonb_array_elements(w -> 'cards') c),
  'k02=90:[60, 30, 0, 0, 0, 0, 0] k05=45:[45, 0, 0, 0, 0, 0, 0] k07 Фасад склада=10:[0, 0, 0, 0, 0, 0, 10]',
  'матрица «карточка × день»');
select is((select (w -> 'person' ->> 'id')::uuid from w6), t.pid(6), 'чей табель');
select ok((select w::text not like '%' || t.dc(6) || '%' and w::text not like '%@%' from w6),
  'в ответе нет ни Discord, ни почты');
select is((select count(*)::int from w6, jsonb_array_elements(w -> 'entries') x where (x ->> 'can_edit')::boolean), 4,
  'свои записи через бота можно исправлять (кроме отменённой)');

select t.bot(6);
select is((public.time_week(null, null, t.ws(6) - 1) ->> 'total_minutes')::int, 15, 'день прошлой недели — прошлая неделя');

-- Кто кого смотрит.
select t.bot(2);
select is((public.time_week(null, t.dc(6)) ->> 'total_minutes')::int, 145, 'PM через бота смотрит табель художника по Discord');
select ok(public.time_week(null, t.dc(6))::text not like '%' || t.dc(6) || '%', 'и Discord художника в ответе нет');
select is((select count(*)::int from jsonb_array_elements(public.time_week(null, t.dc(6)) -> 'entries') x
           where (x ->> 'can_edit')::boolean), 0, 'PM не своего проекта видит записи, но исправить их не может');
select t.web(2);
select is((public.time_week(t.pid(6)) ->> 'total_minutes')::int, 145, 'PM в вебе — по человеку MOP');
select is(t.try(format('select public.time_week(null, %L)', t.dc(6))), 'person_not_found',
  'в вебе по Discord не ищут даже у PM: ответ как у неизвестного Discord');
select t.web(3);
select is(t.try(format('select public.time_week(null, %L)', t.dc(6))), 'person_not_found',
  'Team Lead в вебе по Discord чужого человека не узнаёт');
select t.web(1);
select is(t.try(format('select public.time_week(null, %L)', t.dc(6))), 'person_not_found',
  'и Founder в вебе — тоже: человек выбирается по номеру MOP');
select t.bot(4);
select is((public.time_week(null, t.dc(6)) ->> 'total_minutes')::int, 145, 'Cell Lead смотрит человека своей ячейки');
select t.bot(5);
select is(t.try(format('select public.time_week(null, %L)', t.dc(6))), 'person_not_found', 'лид другой ячейки — нет');
select t.bot(7);
select is(t.try(format('select public.time_week(null, %L)', t.dc(6))), 'person_not_found', 'художник чужой табель — нет');
select is(t.try(format('select public.time_week(%L)', t.pid(6))), 'person_not_found', 'и по человеку MOP — нет');
select is(t.try($$select public.time_week(null, '840000000000000077')$$), 'person_not_found',
  'неизвестный Discord — тот же ответ');
select is(t.try($$select public.time_week(null, 'not-a-discord-id')$$), 'person_not_found', 'мусор вместо Discord — тот же ответ');
select is(t.try(format('select public.time_week(%L, %L)', t.pid(6), t.dc(6))), 'time_target_invalid',
  'человек MOP и Discord вместе — нельзя');
select is((public.time_week() -> 'person' ->> 'id')::uuid, t.pid(7), 'свой табель художник видит');
select t.bot(3);
select is(t.try('select public.time_week()'), 'person_not_found', 'Team Lead через бота — нет');
select t.web(3);
select is((public.time_week(t.pid(6)) ->> 'total_minutes')::int, 145, 'Team Lead в вебе смотрит любого');
select t.web(1);
select is((public.time_week(t.pid(6)) ->> 'total_minutes')::int, 145, 'Founder в вебе — тоже');
select t.web(2);
select is((public.time_week(t.pid(8)) ->> 'week_start')::date, t.ws(8),
  'неделя считается по поясу того, чей табель (UTC+14), а не того, кто смотрит');

-- ---------------------------------------------------------------------------------------------
-- Подсказки карточек
-- ---------------------------------------------------------------------------------------------

select t.bot(6);
select is(t.cards(), 'k01,k02,k03,k05,k07 Фасад склада',
  'мои карточки и постоянные; объект со стадиями тоже; карточки в архиве и чужие стадии — нет');
select is((select has_stages from public.time_cards('k01', 25) where card_id = t.k(1)), true, 'у объекта отмечено, что есть стадии');
select is(t.cards('Фасад'), 'k07 Фасад склада', 'поиск по слову');
select is((select count(*)::int from public.time_cards('K07 склад', 25)), 1, 'все слова поиска должны найтись, регистр не важен');
select is(t.cards('Время4 Проект'), 'k01,k02,k03,k05,k07 Фасад склада', 'поиск и по названию проекта');
select is((select card_id from public.time_cards(null, 25) where project_id = t.proj() limit 1), t.k(3),
  'первой идёт карточка с самой свежей активностью');
select is((select count(*)::int from public.time_cards(null, 2)), 2, 'предел числа подсказок соблюдается');
select ok((select count(*) from public.time_cards(null, 1000)) <= 25, 'и не больше 25, даже если просят больше');
select is((select count(*)::int from public.time_cards(repeat('k07 ', 100000), 25)), 1,
  'очень длинная строка поиска усекается и не мешает ответу');
select t.bot(7);
select is(t.cards(), 'k05', 'художнику другой ячейки — только постоянная карточка');
select t.bot(4);
select is(t.cards(), 'k01,k02,k03,k04,k05,k07 Фасад склада', 'лиду ячейки — все карточки ячейки');
select t.bot(2);
select is(t.cards(), 'k05', 'PM — только постоянные карточки');
select t.bot(3);
select is((select count(*)::int from public.time_cards()), 0, 'Team Lead через бота — ничего');

select t.bot(6);
select is((select string_agg(card_name, ',' order by ord) from (
    select card_name, row_number() over () as ord from public.time_cards_for_thread('840000000000000101')) q),
  'k01,k02,k03', 'по треду — объект и мои стадии, сначала объект');
select is((select count(*)::int from public.time_cards_for_thread('840000000000000999')), 0, 'чужой или неизвестный тред — пусто');
select t.bot(7);
select is((select count(*)::int from public.time_cards_for_thread('840000000000000101')), 0,
  'художник другой ячейки по треду ничего не получает');

-- ---------------------------------------------------------------------------------------------
-- Дни и последние записи
-- ---------------------------------------------------------------------------------------------

select t.bot(8);
select is((select array_agg(work_day order by work_day desc) from public.time_days(3)),
  array[t.today(8), t.today(8) - 1, t.today(8) - 2], 'подсказки дня — от сегодняшнего дня человека (UTC+14)');
select t.bot(6);
select is((select array_agg(e.entry_id order by e.ord) from (
    select entry_id, row_number() over () as ord from public.time_entries_recent(3)) e),
  array[t.e(7), t.e(1), t.e(2)], 'последние записи — сначала внесённые позже, отменённых нет');

select * from finish();
rollback;
