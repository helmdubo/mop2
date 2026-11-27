-- Запись времени, часть C: кто записывает своё время, на какую карточку и через что.
--   * каждый записывает только своё: у функции нет параметра «за кого»;
--   * через бота — художник, лид ячейки, PM; Founder и Team Lead через бота получают отказ;
--   * в вебе — только с галочкой log_time_web (стартово Founder, Team Lead, PM);
--   * на карточку — ответственный и лид её ячейки по роли В ДЕНЬ РАБОТЫ, исполнитель, а на
--     постоянную карточку — любой сотрудник; наблюдатель, проверяющий-замена, PM — нет;
--   * объект со стадиями, карточка в архиве и с «On hold» время принимают;
--   * день по часовому поясу автора: будущий день — нет.
-- Тест строит свои выдуманные данные и не зависит от файла сидов.
begin;

create extension if not exists pgtap with schema extensions;

select plan(60);

-- ---------------------------------------------------------------------------------------------
-- Помощники
-- ---------------------------------------------------------------------------------------------

create schema t;
grant usage on schema t to authenticated, anon;

create function t.uid(n int) returns uuid language sql immutable
  as $$ select format('a0810000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.pid(n int) returns uuid language sql immutable
  as $$ select format('b0810000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.cell(n int) returns uuid language sql immutable
  as $$ select format('c0810000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.k(n int) returns uuid language sql immutable
  as $$ select format('f0810000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.dc(n int) returns text language sql immutable
  as $$ select '8100000000000000' || lpad(n::text, 2, '0') $$;
create function t.proj() returns uuid language sql immutable
  as $$ select 'e0810000-0000-4000-8000-000000000001'::uuid $$;
create function t.lane() returns uuid language sql immutable
  as $$ select 'e0810000-0000-4000-8000-000000000011'::uuid $$;
create function t.type_id(p_name text) returns uuid language sql stable
  as $$ select id from public.card_type where name = p_name $$;
create function t.status_id(p_name text) returns uuid language sql stable
  as $$ select id from public.status where name = p_name $$;
-- Сегодня человека n по его поясу.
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

-- Записать время на карточку n: комментарий — метка записи, по ней тест находит её потом.
create function t.log(p_card int, p_time text, p_mark text, p_day text default null)
returns text language sql
  as $$ select t.try(format('select public.time_log(%L, %L, %L, %L)', t.k(p_card), p_time, p_mark, p_day)) $$;

grant execute on all functions in schema t to authenticated, anon;

-- ---------------------------------------------------------------------------------------------
-- Выдуманные данные
-- ---------------------------------------------------------------------------------------------
-- Люди: 1 Founder, 2 PM, 3 Team Lead, 4 лид ячейки 1, 5 лид ячейки 2, 6 и 7 художники ячейки 1,
-- 8 художник ячейки 2, 9 бывший сотрудник, 10 художник с поясом Pacific/Kiritimati (UTC+14),
-- 11 художник с поясом Pacific/Pago_Pago (UTC−11), 12 перешёл из ячейки 1 в ячейку 2 позавчера,
-- 13 был лидом ячейки 3 до пяти дней назад, теперь художник ячейки 2; 14 — художник ячейки 1 до
-- десяти дней назад и художник ячейки 2 с пяти дней назад (между ролями разрыв).

insert into auth.users (id, email)
select t.uid(n), format('p%s@time1.example', n) from unnest(array[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 99]) n;

insert into public.cell (id, name) values
  (t.cell(1), 'Время1 Альфа'), (t.cell(2), 'Время1 Бета'), (t.cell(3), 'Время1 Гамма');

insert into public.person (id, display_name, country_code, timezone, status)
select t.pid(n), 'Время1 человек ' || n,
  case n when 10 then 'KI' when 11 then 'AS' else 'RU' end,
  case n when 10 then 'Pacific/Kiritimati' when 11 then 'Pacific/Pago_Pago' else 'Europe/Moscow' end,
  case n when 9 then 'former' else 'employee' end
from generate_series(1, 14) n;

insert into public.person_contact (person_id, email, discord_user_id, user_id)
select t.pid(n), format('p%s@time1.example', n), t.dc(n), t.uid(n) from generate_series(1, 14) n;

insert into public.bot_account (user_id, name) values (t.uid(99), 'Время1 бот');

insert into public.role_assignment (person_id, role_key, cell_id, valid_from, valid_to) values
  (t.pid(1), 'founder', null, '2020-01-01', null),
  (t.pid(2), 'pm', null, '2020-01-01', null),
  (t.pid(3), 'team_lead', null, '2020-01-01', null),
  (t.pid(4), 'artist', t.cell(1), '2019-01-01', '2019-12-31'),
  (t.pid(4), 'cell_lead', t.cell(1), '2020-01-01', null),
  (t.pid(5), 'cell_lead', t.cell(2), '2020-01-01', null),
  (t.pid(6), 'artist', t.cell(1), '2020-01-01', null),
  (t.pid(7), 'artist', t.cell(1), '2020-01-01', null),
  (t.pid(8), 'artist', t.cell(2), '2020-01-01', null),
  (t.pid(9), 'artist', t.cell(1), '2020-01-01', null),
  (t.pid(10), 'artist', t.cell(3), '2020-01-01', null),
  (t.pid(11), 'artist', t.cell(3), '2020-01-01', null),
  (t.pid(12), 'artist', t.cell(1), '2020-01-01', t.today(12) - 3),
  (t.pid(12), 'artist', t.cell(2), t.today(12) - 2, null),
  (t.pid(13), 'cell_lead', t.cell(3), '2020-01-01', t.today(13) - 5),
  (t.pid(13), 'artist', t.cell(2), t.today(13) - 4, null),
  (t.pid(14), 'artist', t.cell(1), '2020-01-01', t.today(14) - 10),
  (t.pid(14), 'artist', t.cell(2), t.today(14) - 5, null);

insert into public.project (id, name, kind) values (t.proj(), 'Время1 Проект', 'client');
insert into public.lane (id, project_id, name) values (t.lane(), t.proj(), 'Время1 Тема');

-- Карточки (под postgres, мимо функций):
--   k01 объект ячейки 1, ответственный 6, со стадиями k02 (lod00, ответственный 6) и k03 (ref/blockout, 7);
--   k04 стадия без объекта в ячейке 2, ответственный 8, проверяющий заменён на лида ячейки 1 (4);
--       на ней 7 — исполнитель, 6 — наблюдатель;
--   k05 задача ячейки 1 в архиве, ответственный 6;  k06 задача ячейки 1 с «On hold», ответственный 6;
--   k07 задача ячейки 1, ответственный 12 (он ушёл из ячейки 1 позавчера);
--   k08 постоянная карточка «Дейли» без ячейки.
insert into public.card (id, project_id, lane_id, card_type_id, name, cell_id, assignee_id, reviewer_id, status_id,
  is_archived, is_on_hold, is_standing)
values
  (t.k(1), t.proj(), t.lane(), t.type_id('MP asset'), 'k01', t.cell(1), t.pid(6), null, t.status_id('New'), false, false, false),
  (t.k(4), t.proj(), t.lane(), t.type_id('lods/cls'), 'k04', t.cell(2), t.pid(8), t.pid(4), t.status_id('New'), false, false, false),
  (t.k(5), t.proj(), t.lane(), t.type_id('Task'), 'k05', t.cell(1), t.pid(6), null, t.status_id('New'), true, false, false),
  (t.k(6), t.proj(), t.lane(), t.type_id('Task'), 'k06', t.cell(1), t.pid(6), null, t.status_id('New'), false, true, false),
  (t.k(7), t.proj(), t.lane(), t.type_id('Task'), 'k07', t.cell(1), t.pid(12), null, t.status_id('New'), false, false, false),
  (t.k(8), t.proj(), t.lane(), t.type_id('Дейли'), 'k08', null, null, null, t.status_id('New'), false, false, true),
  (t.k(9), t.proj(), t.lane(), t.type_id('Task'), 'k09', t.cell(1), t.pid(7), null, t.status_id('New'), false, false, false),
  (t.k(10), t.proj(), t.lane(), t.type_id('Task'), 'k10', t.cell(3), t.pid(10), null, t.status_id('New'), false, false, false);
insert into public.card (id, project_id, lane_id, parent_id, card_type_id, name, cell_id, assignee_id, status_id)
values
  (t.k(2), t.proj(), t.lane(), t.k(1), t.type_id('lod00'), 'k02', t.cell(1), t.pid(6), t.status_id('New')),
  (t.k(3), t.proj(), t.lane(), t.k(1), t.type_id('ref/blockout'), 'k03', t.cell(1), t.pid(7), t.status_id('New'));
insert into public.card_member (card_id, person_id, kind) values
  (t.k(4), t.pid(7), 'executor'),
  (t.k(4), t.pid(6), 'watcher');

-- ---------------------------------------------------------------------------------------------
-- Каждый записывает только своё
-- ---------------------------------------------------------------------------------------------

select is(pg_get_function_identity_arguments('public.time_log(uuid, text, text, text)'::regprocedure),
  'p_card_id uuid, p_time text, p_comment text, p_work_day text',
  'у записи времени нет параметра «за кого»: автор — тот, от чьего имени запрос');

-- ---------------------------------------------------------------------------------------------
-- Канал и роль
-- ---------------------------------------------------------------------------------------------

select t.bot(6);
select is(t.log(2, '1h 40m', 'a6-bot-k02'), 'ok', 'художник через бота записывает время на свою стадию');
select t.web(6);
select is(t.log(2, '1h', 'a6-web-k02'), 'action_denied', 'художник в вебе без галочки log_time_web — нет');
select t.bot(4);
select is(t.log(2, '1h', 'l4-bot-k02'), 'ok', 'лид ячейки через бота записывает на карточку своей ячейки');
select t.bot(2);
select is(t.log(8, '30m', 'pm2-bot-k08'), 'ok', 'PM через бота записывает своё время на постоянную карточку');
select t.web(2);
select is(t.log(8, '30m', 'pm2-web-k08'), 'ok', 'PM в вебе (галочка log_time_web) — тоже');
select t.web(3);
select is(t.log(8, '45m', 'tl3-web-k08'), 'ok', 'Team Lead в вебе записывает своё время');
select t.bot(3);
select is(t.log(8, '45m', 'tl3-bot-k08'), 'action_denied', 'Team Lead через бота — нет');
select t.web(1);
select is(t.log(8, '1h', 'f1-web-k08'), 'ok', 'Founder в вебе записывает своё время');
select t.bot(1);
select is(t.log(8, '1h', 'f1-bot-k08'), 'action_denied', 'Founder через бота — нет');
select t.bot(9);
select is(t.log(8, '1h', 'x9-bot-k08'), 'action_denied', 'бывший сотрудник — нет');
select t.login(t.uid(99), '8100000000000000077');
select is(t.log(8, '1h', 'unknown-bot-k08'), 'action_denied', 'неизвестный Discord — нет');
select t.login(t.uid(99));
select is(t.log(8, '1h', 'botself-k08'), 'action_denied', 'сам бот без человека время не записывает');

-- Галочку снимают — веб закрывается; включают художнику — открывается.
reset role;
update public.role_permission set enabled = false where role_key = 'team_lead' and permission_key = 'log_time_web';
update public.role_permission set enabled = true where role_key = 'artist' and permission_key = 'log_time_web';
select t.web(3);
select is(t.log(8, '45m', 'tl3-web-off'), 'action_denied', 'Team Lead без галочки log_time_web — нет');
select t.web(6);
select is(t.log(2, '1h', 'a6-web-on'), 'ok', 'художник с включённой галочкой записывает в вебе');
reset role;
update public.role_permission set enabled = true where role_key = 'team_lead' and permission_key = 'log_time_web';
update public.role_permission set enabled = false where role_key = 'artist' and permission_key = 'log_time_web';

-- ---------------------------------------------------------------------------------------------
-- На какую карточку
-- ---------------------------------------------------------------------------------------------

select t.bot(6);
select is(t.log(1, '1h', 'a6-k01-shell'), 'ok', 'на объект со стадиями время записывается (оболочка показывает свои часы)');
select is(t.log(3, '1h', 'a6-k03'), 'card_not_found', 'на чужую стадию соседа — нет (её не видно)');
select is(t.log(4, '1h', 'a6-k04-watcher'), 'time_card_not_allowed', 'наблюдатель карточку видит, но время на неё не пишет');
select is(t.log(5, '1h', 'a6-k05-archived'), 'ok', 'карточка в архиве время принимает');
select is(t.log(6, '1h', 'a6-k06-hold'), 'ok', 'карточка с «On hold» время принимает');
select is(t.log(8, '15m', 'a6-k08'), 'ok', 'на постоянную карточку пишет любой сотрудник');
select is(t.try(format('select public.time_log(%L, %L, %L)', 'f0810000-0000-4000-8000-000000000999', '1h', 'none')),
  'card_not_found', 'несуществующая карточка — не найдена');
select t.bot(7);
select is(t.log(4, '1h', 'a7-k04-executor'), 'ok', 'исполнитель из другой ячейки пишет на карточку, где он исполнитель');
select t.bot(8);
select is(t.log(4, '1h', 'a8-k04'), 'ok', 'ответственный пишет на свою карточку');
select is(t.log(8, '1h', 'a8-k08'), 'ok', 'художник другой ячейки пишет на ту же постоянную карточку');
select t.bot(4);
select is(t.log(4, '1h', 'l4-k04-substitute'), 'time_card_not_allowed',
  'проверяющий-замена из другой ячейки карточку видит, но время на неё не пишет');
select is(t.log(2, '1h', 'l4-k02-before-role', '2019-12-31'), 'time_card_not_allowed',
  'лид пишет на карточку своей ячейки только за дни, когда он был её лидом');
select t.bot(5);
select is(t.log(2, '1h', 'l5-k02'), 'card_not_found', 'лид другой ячейки — нет');
select t.bot(2);
select is(t.log(2, '1h', 'pm2-k02'), 'time_card_not_allowed', 'PM видит все карточки, но на чужую стадию время не пишет');
select t.web(3);
select is(t.log(2, '1h', 'tl3-k02'), 'time_card_not_allowed', 'Team Lead — тоже');
select t.web(1);
select is(t.log(2, '1h', 'f1-k02'), 'time_card_not_allowed', 'Founder — тоже');

-- Переход в другую ячейку: право на карточку — по роли в день работы.
select t.bot(12);
select is(t.log(7, '2h', 'm12-k07-before-move', (t.today(12) - 4)::text), 'ok',
  'перешёл в другую ячейку — день до перехода на карточку старой ячейки записывается');
select is(t.log(7, '2h', 'm12-k07-after-move', (t.today(12) - 1)::text), 'card_not_found',
  'день после перехода на карточку старой ячейки — нет');
select is(t.log(7, '2h', 'm12-k07-move-day', (t.today(12) - 2)::text), 'card_not_found',
  'день перехода — уже новая ячейка: нет');

-- В день работы у автора должна была действовать хоть одна роль: опечатка в годе и дни до прихода
-- в студию не проходят ни на постоянную карточку, ни исполнителю.
select t.bot(6);
select is(t.log(8, '1h', 'a6-year-one', '0001-01-01'), 'work_day_no_role', 'опечатка в годе — нет');
select is(t.log(8, '1h', 'a6-before-start', '2019-12-31'), 'work_day_no_role', 'день до первой роли — нет');
select t.bot(7);
select is(t.log(4, '1h', 'a7-executor-before-start', '2019-06-01'), 'work_day_no_role',
  'исполнителю — тоже нет');

-- Разрыв между ролями: последний день первой и первый день второй записываются, день между — нет.
select t.bot(14);
select is(t.log(8, '1h', 'g14-gap', (t.today(14) - 8)::text), 'work_day_no_role', 'день между двумя ролями — нет');
select is(t.log(8, '1h', 'g14-last-day', (t.today(14) - 10)::text), 'ok', 'последний день первой роли — да');
select is(t.log(8, '1h', 'g14-first-day', (t.today(14) - 5)::text), 'ok', 'первый день второй роли — да');

-- Давности нет (решение Founder 2026-11-27): давний день записывается и помечается «внесено позже».
select t.bot(6);
select is(t.log(8, '3h', 'a6-48-days', (t.today(6) - 48)::text), 'ok', 'день 48 дней назад записывается');
reset role;
select is((select entered_on - work_date from public.time_entry where comment = 'a6-48-days'), 48,
  'и помечен «внесено через 48 дней»');

-- Известные границы (поведение закреплено, не меняется). Карточку передали другому: прежний
-- ответственный прошлый день на неё не пишет, пока его не добавили исполнителем.
select t.bot(6);
select is(t.log(9, '1h', 'a6-k09-handed-over', (t.today(6) - 1)::text), 'card_not_found',
  'карточку передали другому — прежний ответственный вчерашний день на неё не пишет');
reset role;
insert into public.card_member (card_id, person_id, kind) values (t.k(9), t.pid(6), 'executor');
select t.bot(6);
select is(t.log(9, '1h', 'a6-k09-executor', (t.today(6) - 1)::text), 'ok', 'добавили исполнителем — пишет');
-- Бывший лид ячейки пишет день своего срока на карточку этой ячейки, хотя карточку уже не видит.
select t.bot(13);
select is(t.log(10, '1h', 'l13-k10-in-term', (t.today(13) - 7)::text), 'ok',
  'бывший лид ячейки записывает день своего срока на её карточку');
select is(t.log(10, '1h', 'l13-k10-after-term', (t.today(13) - 2)::text), 'card_not_found',
  'день после срока — нет');

-- ---------------------------------------------------------------------------------------------
-- Комментарий и время
-- ---------------------------------------------------------------------------------------------

select t.bot(6);
select is(t.log(8, '1h', ''), 'time_comment_required', 'без комментария запись не сохраняется');
select is(t.log(8, '1h', '   '), 'time_comment_required', 'комментарий из пробелов — тоже нет');
select is(t.log(8, '1h', repeat('x', 1001)), 'time_comment_too_long', 'комментарий длиннее 1000 знаков — нет');
select is(t.log(8, '1.5', 'a6-bad-time'), 'time_format_invalid', 'время не в формате — нет');
select is(t.log(8, '1h', 'a6-tomorrow', (t.today(6) + 1)::text), 'work_day_future', 'на завтрашний день — нет');

-- ---------------------------------------------------------------------------------------------
-- Часовые пояса: «сегодня» у каждого своё
-- ---------------------------------------------------------------------------------------------

select t.bot(10);
select is(t.log(8, '1h', 'k10-default'), 'ok', 'человек с поясом UTC+14 записывает без дня');
select t.bot(11);
select is(t.log(8, '1h', 'p11-kiritimati-today', t.today(10)::text), 'work_day_future',
  'сегодня Киритимати для человека из Паго-Паго ещё не наступило');
select is(t.log(8, '1h', 'p11-default'), 'ok', 'без дня — его собственное сегодня');
reset role;
select is((select work_date from public.time_entry where comment = 'k10-default'), t.today(10),
  'без дня запись ложится на сегодня по поясу автора (UTC+14)');
select is((select work_date from public.time_entry where comment = 'p11-default'), t.today(11),
  'и для UTC−11 — на его сегодня, а это другой день');
select ok(t.today(10) > t.today(11), 'проверка на месте: у двоих сейчас разные даты');

-- ---------------------------------------------------------------------------------------------
-- Что записано
-- ---------------------------------------------------------------------------------------------

select is(
  (select format('%s|%s|%s|%s|%s', person_id = t.pid(6), card_id = t.k(2), minutes, entered_via, work_date = t.today(6))
   from public.time_entry where comment = 'a6-bot-k02'),
  't|t|100|bot|t',
  'запись: автор, карточка, минуты, канал и сегодняшний день');
select is((select entered_via from public.time_entry where comment = 'pm2-web-k08'), 'web', 'канал веба записан');
select is((select entered_on - work_date from public.time_entry where comment = 'm12-k07-before-move'), 4,
  'день внесения хранится отдельно: внесено через 4 дня');

select * from finish();
rollback;
