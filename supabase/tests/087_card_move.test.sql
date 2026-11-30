-- Перетаскивание на доске (card_move) и «начать за ответственного» (card_take), миграция
-- 20261128120000_card_move.sql. Решение Founder 2026-11-27 (бриф редакции 175): «Взять в работу»
-- делает ответственный; за него карточку могут начать PM проекта и лид её ячейки. Пример Founder:
-- ответственная за lod00 — художница Вера, PM тянет карточку из New в In Progress — «Карточка
-- переезжает», в истории записан PM.
-- Тест строит свои выдуманные данные и не зависит от файла сидов (в CI он тоже загружен).
begin;

create extension if not exists pgtap with schema extensions;

select plan(121);

-- ---------------------------------------------------------------------------------------------
-- Помощники
-- ---------------------------------------------------------------------------------------------

create schema t;
grant usage on schema t to authenticated, anon;

-- Выдуманные идентификаторы этого файла: человек n, его учётная запись входа и Discord, ячейка n,
-- карточка n. Учётная запись бота — t.uid(99).
create function t.uid(n int) returns uuid language sql immutable
  as $$ select format('a7870000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.pid(n int) returns uuid language sql immutable
  as $$ select format('b7870000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.cell(n int) returns uuid language sql immutable
  as $$ select format('c7870000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.k(n int) returns uuid language sql immutable
  as $$ select format('f7870000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.dc(n int) returns text language sql immutable
  as $$ select '8700000000000000' || lpad(n::text, 2, '0') $$;
create function t.proj(n int) returns uuid language sql immutable
  as $$ select format('e7870000-0000-4000-8000-%s', lpad(n::text, 12, '0'))::uuid $$;
create function t.lane(n int) returns uuid language sql immutable
  as $$ select format('e7870000-0000-4000-8000-%s', lpad((10 + n)::text, 12, '0'))::uuid $$;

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
-- Человек n в вебе; человек n через бота.
create function t.web(n int) returns void language sql as $$ select t.login(t.uid(n)) $$;
create function t.bot(n int) returns void language sql as $$ select t.login(t.uid(99), t.dc(n)) $$;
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

-- Действия, которые пробует тест.
create function t.take(n int) returns text language sql
  as $$ select t.try(format($q$select public.card_take(%L)$q$, t.k(n))) $$;
create function t.move(n int, p_status text) returns text language sql
  as $$ select t.try(format($q$select public.card_move(%L, (select id from public.status where name = %L))$q$, t.k(n), p_status)) $$;

grant execute on all functions in schema t to authenticated, anon;

-- Под postgres: статус карточки n по названию и поставить его мимо функций (триггер истории
-- пишет такую смену как системную).
create function t.st(n int) returns text language sql stable
  as $$ select s.name from public.card c join public.status s on s.id = c.status_id where c.id = t.k(n) $$;
create function t.put(n int, p_status text) returns void language sql
  as $$ update public.card set status_id = t.status_id(p_status) where id = t.k(n) $$;
create function t.hist(n int) returns int language sql stable
  as $$ select count(*)::int from public.status_change where card_id = t.k(n) $$;

-- ---------------------------------------------------------------------------------------------
-- Выдуманные данные
-- ---------------------------------------------------------------------------------------------
-- Люди: 1 Founder, 2 PM проекта 1, 3 Team Lead, 4 лид ячейки 1, 5 лид ячейки 2, 6 художница
-- ячейки 1 (ответственная, «Вера»), 7 другой художник ячейки 1, 8 художник ячейки 2, 9 PM
-- проекта 2, 10 художник ячейки 1 с ролью с завтрашнего дня, 11 бывший художник ячейки 1,
-- 12 исполнитель (художник ячейки 2), 13 наблюдатель (художник ячейки 3), 14 без ролей,
-- 15 художник ячейки 1, чья роль кончилась вчера, 16 бывший PM (роль PM кончилась вчера), теперь художник
-- ячейки 3 и наблюдатель k04.

insert into auth.users (id, email)
select t.uid(n), format('p%s@move.example', n) from unnest(array[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 99]) n;

insert into public.cell (id, name) values
  (t.cell(1), 'Мув Альфа'), (t.cell(2), 'Мув Бета'), (t.cell(3), 'Мув Гамма');

insert into public.person (id, display_name, country_code, timezone)
select t.pid(n), 'Мув человек ' || n, 'RU', 'Europe/Moscow' from generate_series(1, 16) n;
update public.person set status = 'former' where id = t.pid(11);

insert into public.person_contact (person_id, email, discord_user_id, user_id)
select t.pid(n), format('p%s@move.example', n), t.dc(n), t.uid(n) from generate_series(1, 16) n;

insert into public.bot_account (user_id, name) values (t.uid(99), 'Мув бот');

insert into public.role_assignment (person_id, role_key, cell_id, valid_from, valid_to) values
  (t.pid(1), 'founder', null, '2026-01-01', null),
  (t.pid(2), 'pm', null, '2026-01-01', null),
  (t.pid(3), 'team_lead', null, '2026-01-01', null),
  (t.pid(4), 'cell_lead', t.cell(1), '2026-01-01', null),
  (t.pid(5), 'cell_lead', t.cell(2), '2026-01-01', null),
  (t.pid(6), 'artist', t.cell(1), '2026-01-01', null),
  (t.pid(7), 'artist', t.cell(1), '2026-01-01', null),
  (t.pid(8), 'artist', t.cell(2), '2026-01-01', null),
  (t.pid(9), 'pm', null, '2026-01-01', null),
  (t.pid(10), 'artist', t.cell(1), t.today() + 1, null),
  (t.pid(11), 'artist', t.cell(1), '2026-01-01', null),
  (t.pid(12), 'artist', t.cell(2), '2026-01-01', null),
  (t.pid(13), 'artist', t.cell(3), '2026-01-01', null),
  (t.pid(15), 'artist', t.cell(1), '2026-01-01', t.today() - 1),
  (t.pid(16), 'pm', null, '2026-01-01', t.today() - 1),
  (t.pid(16), 'artist', t.cell(3), '2026-01-01', null);

insert into public.project (id, name, kind, pm_person_id) values
  (t.proj(1), 'Мув Проект', 'client', t.pid(2)),
  (t.proj(2), 'Мув Другой проект', 'client', t.pid(9));
insert into public.lane (id, project_id, name) values
  (t.lane(1), t.proj(1), 'Мув Промзона'), (t.lane(2), t.proj(2), 'Мув Порт');

insert into public.status (name, category, position, is_archived) values
  ('Мув Ждёт', 'queue', 15, false),
  ('Мув Полировка', 'work', 25, false),
  ('Мув Старый', 'work', 26, true),
  ('Мув У клиента', 'review', 35, false);

-- Карточки проекта 1 (под postgres, мимо функций; триггеры дерева, истории и журнала работают):
--   k01 объект ячейки 1 по пайплайну, без ответственного; k02 его стадия lod00 (ответственная 6),
--       k03 стадия ref/blockout (ответственный 7);
--   k04 главная карточка: ячейка 1, ответственная 6, исполнитель 12, наблюдатели 13 и 16;
--   k05 ячейка 1 без ответственного;          k06 без ячейки и без ответственного;
--   k07 ячейка 1, ответственный 15 (роль кончилась вчера);
--   k08 ячейка 1, ответственная 6, «On hold»;  k09 ячейка 1, ответственная 6, в архиве;
--   k10 объект в архиве, k11 его стадия (ячейка 1, ответственная 6);
--   k12 ячейка 1, ответственная 6, проверяющий заменён на лида ячейки 2.
insert into public.card (id, project_id, lane_id, card_type_id, pipeline_id, name, cell_id, assignee_id, reviewer_id, status_id, is_on_hold, is_archived)
values
  (t.k(1), t.proj(1), t.lane(1), t.type_id('MP asset'), t.pipeline_id('Midpoly asset'), 'k01', t.cell(1), null, null, t.status_id('New'), false, false),
  (t.k(4), t.proj(1), t.lane(1), t.type_id('MP asset'), null, 'k04', t.cell(1), t.pid(6), null, t.status_id('New'), false, false),
  (t.k(5), t.proj(1), t.lane(1), t.type_id('MP asset'), null, 'k05', t.cell(1), null, null, t.status_id('New'), false, false),
  (t.k(6), t.proj(1), t.lane(1), t.type_id('MP asset'), null, 'k06', null, null, null, t.status_id('New'), false, false),
  (t.k(7), t.proj(1), t.lane(1), t.type_id('MP asset'), null, 'k07', t.cell(1), t.pid(15), null, t.status_id('New'), false, false),
  (t.k(8), t.proj(1), t.lane(1), t.type_id('MP asset'), null, 'k08', t.cell(1), t.pid(6), null, t.status_id('New'), true, false),
  (t.k(9), t.proj(1), t.lane(1), t.type_id('MP asset'), null, 'k09', t.cell(1), t.pid(6), null, t.status_id('New'), false, true),
  (t.k(10), t.proj(1), t.lane(1), t.type_id('MP asset'), null, 'k10', t.cell(1), null, null, t.status_id('New'), false, true),
  (t.k(12), t.proj(1), t.lane(1), t.type_id('MP asset'), null, 'k12', t.cell(1), t.pid(6), t.pid(5), t.status_id('New'), false, false);
insert into public.card (id, project_id, lane_id, parent_id, card_type_id, name, cell_id, assignee_id, status_id)
values
  (t.k(2), t.proj(1), t.lane(1), t.k(1), t.type_id('lod00'), 'k02', t.cell(1), t.pid(6), t.status_id('New')),
  (t.k(3), t.proj(1), t.lane(1), t.k(1), t.type_id('ref/blockout'), 'k03', t.cell(1), t.pid(7), t.status_id('New')),
  (t.k(11), t.proj(1), t.lane(1), t.k(10), t.type_id('lod00'), 'k11', t.cell(1), t.pid(6), t.status_id('New'));
insert into public.card_member (card_id, person_id, kind) values
  (t.k(4), t.pid(12), 'executor'),
  (t.k(4), t.pid(13), 'watcher'),
  (t.k(4), t.pid(16), 'watcher');

-- ---------------------------------------------------------------------------------------------
-- 1. Из очереди в работу в вебе, по ролям
-- ---------------------------------------------------------------------------------------------

select t.web(6);
select is(t.take(4), 'ok', 'ответственная начинает свою карточку');
reset role;
select is(t.st(4), 'In Progress', 'карточка ответственной — в первом статусе работы');
select t.put(4, 'New');

-- Пример Founder: PM проекта тянет карточку ответственной из New в In Progress.
select t.web(2);
select is(t.move(4, 'In Progress'), 'ok', 'PM проекта перетаскивает карточку за ответственную в работу');
reset role;
select is(t.st(4), 'In Progress', 'карточка переехала в In Progress');
select is(
  (select array[f.name, s.name, sc.via, sc.actor_person_id::text]
   from public.status_change sc join public.status f on f.id = sc.from_status_id join public.status s on s.id = sc.to_status_id
   where sc.card_id = t.k(4) order by sc.id desc limit 1),
  array['New', 'In Progress', 'web', t.pid(2)::text],
  'в истории записан PM, который передвинул, а не ответственная; канал — веб');
select t.put(4, 'New');

select t.web(2);
select is(t.take(4), 'ok', 'PM проекта берёт карточку в работу кнопкой (card_take)');
reset role;
select t.put(4, 'New');

select t.web(4);
select is(t.move(4, 'Мув Полировка'), 'ok', 'лид ячейки перетаскивает карточку за ответственную во второй столбец работы');
reset role;
select is(t.st(4), 'Мув Полировка', 'карточка встала в статус столбца, куда её бросили');
select is((select actor_person_id from public.status_change where card_id = t.k(4) order by id desc limit 1), t.pid(4),
  'в истории записан лид');
select t.put(4, 'New');

select t.web(4);
select is(t.take(4), 'ok', 'лид ячейки берёт карточку в работу кнопкой');
reset role;
select t.put(4, 'New');

select t.web(7);
select is(t.take(4), 'card_not_found', 'другой художник ячейки чужую карточку не видит и не начинает');
select t.web(12);
select is(t.take(4), 'action_denied', 'исполнитель за ответственную не начинает');
select t.web(13);
select is(t.move(4, 'In Progress'), 'action_denied', 'наблюдатель за ответственную не начинает');
select t.web(5);
select is(t.take(4), 'card_not_found', 'лид другой ячейки карточку не видит и не начинает');
select is(t.take(12), 'action_denied', 'лид другой ячейки — замена проверяющего — видит карточку, но не начинает');
select t.web(9);
select is(t.take(4), 'action_denied', 'PM другого проекта не начинает');
select is(t.move(4, 'In Progress'), 'action_denied', 'PM другого проекта не перетаскивает');
-- Team Lead и Founder — любую карточку, только в вебе (ответ Founder 2026-11-28: «Да, тоже могут»).
select t.web(3);
select is(t.take(4), 'ok', 'Team Lead начинает карточку за ответственную');
reset role;
select is((select actor_person_id from public.status_change where card_id = t.k(4) order by id desc limit 1), t.pid(3),
  'в истории записан Team Lead');
select t.put(4, 'New');
select t.web(3);
select is(t.move(4, 'In Progress'), 'ok', 'Team Lead перетаскивает карточку в работу');
reset role;
select t.put(4, 'New');
select t.web(1);
select is(t.take(4), 'ok', 'Founder начинает карточку за ответственную');
reset role;
select t.put(4, 'New');
select t.web(1);
select is(t.move(4, 'In Progress'), 'ok', 'Founder перетаскивает карточку в работу');
reset role;
select is((select actor_person_id from public.status_change where card_id = t.k(4) order by id desc limit 1), t.pid(1),
  'в истории записан Founder');
select t.put(4, 'New');
select t.web(10);
select is(t.take(4), 'card_not_found', 'человек с ролью, которая ещё не началась, карточки не видит');
select t.web(11);
select is(t.take(4), 'card_not_found', 'бывший сотрудник карточки не видит');
select t.web(14);
select is(t.move(4, 'In Progress'), 'card_not_found', 'человек без ролей карточки не видит');
select t.web(16);
select is(t.take(4), 'action_denied', 'бывший PM (роль PM кончилась, остался наблюдателем) карточку не начинает');
reset role;
update public.project set pm_person_id = t.pid(16) where id = t.proj(1);
select t.web(16);
select is(t.take(4), 'action_denied', '… даже если он всё ещё записан PM проекта: нужна действующая роль PM');
reset role;
update public.project set pm_person_id = t.pid(9) where id = t.proj(1);
select t.web(2);
select is(t.take(4), 'action_denied', 'Founder поставил проекту другого PM — прежний больше не начинает');
select t.web(9);
select is(t.take(4), 'ok', '… а новый PM проекта начинает');
reset role;
update public.project set pm_person_id = t.pid(2) where id = t.proj(1);
select is(t.st(4), 'In Progress', 'после отказов карточку двигал только новый PM');
select t.put(4, 'New');

select t.logout();
set local role anon;
select is(array[t.take(4), t.move(4, 'In Progress')], array['42501', '42501'], 'без входа ни взять, ни перетащить');
reset role;
select is(t.st(4), 'New', 'отказы карточку не сдвинули');

-- ---------------------------------------------------------------------------------------------
-- 2. Через бота: за ответственного не начать, перетаскивания нет
-- ---------------------------------------------------------------------------------------------

select t.bot(6);
select is(t.take(4), 'ok', 'ответственная через бота берёт свою карточку');
reset role;
select is((select via from public.status_change where card_id = t.k(4) order by id desc limit 1), 'bot',
  'смена через бота записана как через бота');
select t.put(4, 'New');

select t.bot(4);
select is(t.take(4), 'web_only', 'лид ячейки через бота за ответственную не начинает: только в вебе');
select t.bot(2);
select is(t.take(4), 'web_only', 'PM проекта через бота за ответственную не начинает: только в вебе');
select t.bot(9);
select is(t.take(4), 'action_denied', 'PM другого проекта через бота — нет права');
select t.bot(12);
select is(t.take(4), 'action_denied', 'исполнитель через бота не начинает');
select t.bot(7);
select is(t.take(4), 'card_not_found', 'другой художник через бота карточки не видит');
select t.bot(3);
select is(t.take(4), 'card_not_found', 'Team Lead через бота ролей не имеет и карточки не видит');
select t.bot(1);
select is(t.take(4), 'card_not_found', 'Founder через бота ролей не имеет и карточки не видит');
select t.bot(6);
select is(t.move(4, 'In Progress'), 'web_only', 'перетаскивания через бота нет даже у ответственной');
select t.bot(4);
select is(t.move(4, 'Мув Ждёт'), 'web_only', '… и у лида ячейки');
reset role;
select is(t.st(4), 'New', 'через бота за ответственную карточка не сдвинулась');

-- ---------------------------------------------------------------------------------------------
-- 3. Внутри категории — правила card_set_status
-- ---------------------------------------------------------------------------------------------

select t.web(6);
select is(t.move(4, 'Мув Ждёт'), 'ok', 'ответственная двигает карточку внутри очереди');
reset role;
select t.put(4, 'In Progress');
select t.web(6);
select is(t.move(4, 'Мув Полировка'), 'ok', 'ответственная двигает карточку внутри работы');
select t.web(4);
select is(t.move(4, 'In Progress'), 'ok', 'лид ячейки двигает карточку внутри работы');
select t.web(2);
select is(t.move(4, 'Мув Полировка'), 'action_denied',
  'PM проекта внутри категории статус не меняет (как card_set_status; вопрос к Founder открыт)');
select t.web(3);
select is(t.move(4, 'Мув Полировка'), 'action_denied', 'Team Lead внутри категории статус не меняет');
select t.web(1);
select is(t.move(4, 'Мув Полировка'), 'action_denied', 'Founder внутри категории статус не меняет');
reset role;
select t.put(4, 'In Review');
select t.web(4);
select is(t.move(4, 'Мув У клиента'), 'ok', 'лид ячейки двигает карточку внутри ревью');
select t.web(6);
select is(t.move(4, 'In Review'), 'action_denied', 'после отправки на ревью ответственная статус не меняет');
select t.web(2);
select is(t.move(4, 'In Review'), 'action_denied', 'PM проекта внутри ревью статус не меняет');
reset role;

-- ---------------------------------------------------------------------------------------------
-- 4. В ревью, в «Готово» и из них — только действиями ревью и приёмки (часть D)
-- ---------------------------------------------------------------------------------------------

select t.put(4, 'In Progress');
select t.web(6);
select is(t.move(4, 'In Review'), 'card_move_review_only', 'ответственная не перетаскивает в ревью');
select t.web(4);
select is(t.move(4, 'In Review'), 'card_move_review_only', 'лид ячейки не перетаскивает в ревью');
select is(t.move(4, 'Done'), 'card_move_review_only', 'лид ячейки не перетаскивает в «Готово»');
select t.web(2);
select is(t.move(4, 'Done'), 'card_move_review_only', 'PM проекта не перетаскивает в «Готово»');
select t.web(1);
select is(t.move(4, 'Done'), 'card_move_review_only', 'Founder получает тот же ответ: переход делает действие');
select t.web(12);
select is(t.move(4, 'In Review'), 'card_move_review_only', 'исполнитель получает тот же ответ');
reset role;
select t.put(4, 'New');
select t.web(2);
select is(t.move(4, 'Done'), 'card_move_review_only', 'из очереди сразу в «Готово» — тоже нет');
reset role;
select t.put(4, 'In Review');
select t.web(4);
select is(t.move(4, 'In Progress'), 'card_move_review_only', 'из ревью обратно в работу — только действием');
select is(t.move(4, 'New'), 'card_move_review_only', 'из ревью в очередь — только действием');
reset role;
select t.put(4, 'Done');
select t.web(4);
select is(t.move(4, 'In Progress'), 'card_move_review_only', 'из «Готово» в работу — только действием');
reset role;
select is(t.st(4), 'Done', 'ни один отказ карточку не сдвинул');

-- ---------------------------------------------------------------------------------------------
-- 4а. Вернуть в очередь (решение Founder 2026-11-28: «PM по ошибке перетащил карточку Веры в
-- In Progress и тянет обратно в New» — «Да, может»): те же люди, что начинают карточку
-- ---------------------------------------------------------------------------------------------

select t.put(4, 'In Progress');
select t.web(6);
select is(t.try(format($$select public.card_requeue(%L)$$, t.k(4))), 'ok', 'ответственная возвращает свою карточку в очередь');
reset role;
select is(t.st(4), 'New', 'карточка в первом статусе очереди');
select t.put(4, 'In Progress');
select t.web(2);
select is(t.move(4, 'Мув Ждёт'), 'ok', 'PM проекта перетаскивает карточку из работы в очередь');
reset role;
select is(
  array[t.st(4), (select actor_person_id::text from public.status_change where card_id = t.k(4) order by id desc limit 1)],
  array['Мув Ждёт', t.pid(2)::text], 'карточка встала в статус столбца, в истории записан PM');
select t.put(4, 'In Progress');
select t.web(4);
select is(t.try(format($$select public.card_requeue(%L)$$, t.k(4))), 'ok', 'лид ячейки возвращает карточку в очередь');
reset role;
select t.put(4, 'In Progress');
select t.web(3);
select is(t.try(format($$select public.card_requeue(%L)$$, t.k(4))), 'ok', 'Team Lead возвращает карточку в очередь');
reset role;
select t.put(4, 'In Progress');
select t.web(1);
select is(t.move(4, 'New'), 'ok', 'Founder перетаскивает карточку обратно в очередь');
reset role;
select t.put(4, 'In Progress');
select t.web(9);
select is(t.try(format($$select public.card_requeue(%L)$$, t.k(4))), 'action_denied', 'PM другого проекта не возвращает');
select is(t.move(4, 'New'), 'action_denied', '… и не перетаскивает в очередь');
select t.web(12);
select is(t.try(format($$select public.card_requeue(%L)$$, t.k(4))), 'action_denied', 'исполнитель не возвращает');
select t.web(13);
select is(t.move(4, 'New'), 'action_denied', 'наблюдатель не перетаскивает в очередь');
select t.web(5);
select is(t.try(format($$select public.card_requeue(%L)$$, t.k(4))), 'card_not_found', 'лид другой ячейки карточки не видит');
select is(t.try(format($$select public.card_requeue(%L)$$, t.k(12))), 'action_denied',
  'лид другой ячейки — замена проверяющего — видит карточку, но не возвращает');
reset role;
select is(t.st(4), 'In Progress', 'без права карточку не вернуть');
select t.bot(6);
select is(t.try(format($$select public.card_requeue(%L)$$, t.k(4))), 'ok', 'ответственная через бота возвращает свою карточку');
reset role;
select t.put(4, 'In Progress');
select t.bot(4);
select is(t.try(format($$select public.card_requeue(%L)$$, t.k(4))), 'web_only', 'лид через бота за ответственную не возвращает');
select t.bot(2);
select is(t.try(format($$select public.card_requeue(%L)$$, t.k(4))), 'web_only', 'PM проекта через бота не возвращает');
select t.bot(1);
select is(t.try(format($$select public.card_requeue(%L)$$, t.k(4))), 'card_not_found', 'Founder через бота карточки не видит');
reset role;
select t.put(4, 'New');
select t.web(4);
select is(t.try(format($$select public.card_requeue(%L)$$, t.k(4))), 'card_not_in_work', 'карточку в очереди в очередь не вернуть');
reset role;
select t.put(4, 'In Review');
select t.web(4);
select is(t.try(format($$select public.card_requeue(%L)$$, t.k(4))), 'card_not_in_work', 'карточку на ревью кнопкой не вернуть');
reset role;
-- «On hold» и отсутствие ответственного возврату не мешают.
select t.put(8, 'In Progress');
select t.put(5, 'In Progress');
select t.web(4);
select is(t.try(format($$select public.card_requeue(%L)$$, t.k(8))), 'ok', 'карточку с «On hold» вернуть в очередь можно');
select t.web(2);
select is(t.move(5, 'New'), 'ok', 'карточку без ответственного вернуть в очередь можно');
select is(t.try(format($$select public.card_requeue(%L)$$, t.k(1))), 'card_is_shell', 'объект со стадиями не вернуть');
select is(t.try(format($$select public.card_requeue(%L)$$, t.k(9))), 'card_archived', 'карточку в архиве не вернуть');
select is(t.try(format($$select public.card_requeue(%L)$$, t.k(11))), 'card_archived', 'стадию объекта в архиве не вернуть');
reset role;
select is(array[t.st(8), t.st(5)], array['New', 'New'], 'обе карточки вернулись в очередь');
select t.logout();
set local role anon;
select is(t.try(format($$select public.card_requeue(%L)$$, t.k(4))), '42501', 'без входа карточку не вернуть');
reset role;

-- ---------------------------------------------------------------------------------------------
-- 5. Статус назначения
-- ---------------------------------------------------------------------------------------------

select t.put(4, 'New');
create table t.snap as select t.hist(4) as n;
select t.web(6);
select is(t.move(4, 'New'), 'ok', 'бросили в тот же столбец — ничего не происходит');
reset role;
select is(t.hist(4), (select n from t.snap), 'и в истории не появилось строки');
select t.web(6);
select is(t.move(4, 'Мув Старый'), 'status_archived', 'в статус из архива не перетащить');
select is(t.try(format($$select public.card_move(%L, %L)$$, t.k(4), gen_random_uuid())), 'card_wrong_category',
  'в несуществующий статус не перетащить');
reset role;

-- ---------------------------------------------------------------------------------------------
-- 6. Особые карточки
-- ---------------------------------------------------------------------------------------------

select t.web(2);
select is(t.take(1), 'card_is_shell', 'объект со стадиями в работу не взять');
select is(t.move(1, 'In Progress'), 'card_is_shell', 'объект со стадиями не перетащить: он идёт за стадиями');
select is(t.move(1, 'Done'), 'card_is_shell', '… ни в какой столбец');
select is(t.take(11), 'card_archived', 'стадию объекта в архиве не начать');
select is(t.move(11, 'In Progress'), 'card_archived', 'стадию объекта в архиве не перетащить');
select is(t.take(9), 'card_archived', 'карточку в архиве не начать');
select is(t.move(9, 'In Progress'), 'card_archived', 'карточку в архиве не перетащить');
select is(t.take(8), 'card_on_hold', 'карточку с «On hold» PM в работу не берёт');
select t.web(4);
select is(t.move(8, 'In Progress'), 'card_on_hold', 'карточку с «On hold» лид в работу не перетаскивает');
select is(t.move(8, 'Мув Ждёт'), 'ok', '… а внутри очереди двигает (как card_set_status)');
select t.web(2);
select is(t.take(5), 'card_no_assignee', 'без ответственного PM карточку не начинает: сначала назначить');
select t.web(4);
select is(t.move(5, 'In Progress'), 'card_no_assignee', 'без ответственного лид карточку не перетаскивает в работу');
select t.web(2);
select is(t.take(6), 'card_no_assignee', 'карточку без ячейки (и без ответственного) PM не начинает');
select t.web(4);
select is(t.take(6), 'card_not_found', 'карточку без ячейки лид не видит');
select is(t.take(7), 'assignee_not_in_cell', 'ответственный ушёл из ячейки — лид за него не начинает');
select t.web(2);
select is(t.move(7, 'In Progress'), 'assignee_not_in_cell', '… и PM тоже');
reset role;
select is(array[t.st(1), t.st(5), t.st(6), t.st(7), t.st(8), t.st(9), t.st(11)],
  array['New', 'New', 'New', 'New', 'Мув Ждёт', 'New', 'New'], 'особые карточки в работу не ушли');

-- Постоянная карточка (часть C, card.is_standing): у неё никогда нет ответственного, поэтому за
-- ответственного её не начать — тот же понятный отказ card_no_assignee. Вернуть в очередь можно:
-- ответственный для возврата не нужен.
insert into public.card (id, project_id, lane_id, card_type_id, name, status_id, is_standing)
values (t.k(13), t.proj(1), t.lane(1), t.type_id('Ретро'), 'k13', t.status_id('New'), true);
select t.web(2);
select is(t.take(13), 'card_no_assignee', 'постоянную карточку PM проекта в работу не берёт: у неё нет ответственного');
select t.web(1);
select is(t.move(13, 'In Progress'), 'card_no_assignee', 'постоянную карточку Founder в работу не перетаскивает');
reset role;
select t.put(13, 'In Progress');
select t.web(3);
select is(t.try(format($$select public.card_requeue(%L)$$, t.k(13))), 'ok', 'постоянную карточку из работы вернуть в очередь можно');
reset role;
select is(t.st(13), 'New', 'постоянная карточка снова в очереди');

-- Записанные часы при возврате в очередь остаются на карточке (решение Founder 2026-11-28):
-- ответственная пишет время через бота, лид возвращает карточку в очередь.
select t.put(4, 'In Progress');
select t.bot(6);
select is(t.try(format($$select public.time_log(%L, '1h 30m', 'Мув моделинг')$$, t.k(4))), 'ok',
  'ответственная записала время на свою карточку');
select t.web(4);
select is(t.try(format($$select public.card_requeue(%L)$$, t.k(4))), 'ok', 'лид вернул карточку с записанным временем в очередь');
reset role;
select is(
  (select array_agg(array[e.minutes::text, e.is_voided::text]) from public.time_entry e where e.card_id = t.k(4)),
  array[array['90', 'false']],
  'запись времени на месте: та же карточка, те же 90 минут, не отменена');

-- Помощники «начать» и «вернуть» вызываются только из функций карточек: через API их не вызвать.
select ok(
  not has_function_privilege('authenticated', 'private.start_card(public.card, uuid)', 'execute')
  and not has_function_privilege('anon', 'private.start_card(public.card, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'private.requeue_card(public.card, uuid)', 'execute')
  and not has_function_privilege('anon', 'private.requeue_card(public.card, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'private.start_right(public.card)', 'execute')
  and not has_function_privilege('anon', 'private.start_right(public.card)', 'execute')
  and not has_function_privilege('authenticated', 'private.require_start_right(public.card)', 'execute')
  and not has_function_privilege('anon', 'private.require_start_right(public.card)', 'execute')
  and not has_function_privilege('authenticated', 'private.is_project_pm(uuid)', 'execute')
  and not has_function_privilege('anon', 'private.is_project_pm(uuid)', 'execute'),
  'помощники start_card, requeue_card, start_right, require_start_right, is_project_pm недоступны пользователям API');

select * from finish();
rollback;
