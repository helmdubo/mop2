-- Справочники: стартовое наполнение, кто меняет (галочки прав), правила статусов и пайплайнов.
begin;

create extension if not exists pgtap with schema extensions;

select plan(37);

create schema t;
grant usage on schema t to authenticated;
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
grant execute on function t.login(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Стартовое наполнение
-- ---------------------------------------------------------------------------------------------

select is(
  (select array_agg(name || ':' || category order by position) from public.status),
  array['New:queue', 'In Progress:work', 'In Review:review', 'Done:done'],
  'стартовые статусы — по одному в каждой категории');
select is(
  (select array_agg(ct.name order by ps.position)
   from public.pipeline_stage ps
   join public.pipeline p on p.id = ps.pipeline_id
   join public.card_type ct on ct.id = ps.card_type_id
   where p.name = 'Midpoly asset'),
  array['ref/blockout', 'lod00', 'set dressing', 'lods/cls', 'Destr', 'misc', 'Dmg', 'Atlas'],
  'стадии пайплайна Midpoly asset — как в брифе');
select is(
  (select array_agg(ct.name order by ps.position)
   from public.pipeline_stage ps
   join public.pipeline p on p.id = ps.pipeline_id
   join public.card_type ct on ct.id = ps.card_type_id
   where p.name = 'Midpoly asset' and not ps.is_default),
  array['Dmg', 'Atlas'], 'в Midpoly asset стадии «по необходимости» — Dmg и Atlas');
select is(
  (select array_agg(ct.name order by ct.name)
   from public.pipeline_stage ps
   join public.pipeline p on p.id = ps.pipeline_id
   join public.card_type ct on ct.id = ps.card_type_id
   where p.name = 'Unique asset' and not ps.is_default),
  array['Bake', 'HP', 'LP', 'ref/blockout'], 'в Unique asset стадии «по необходимости» — ref/blockout, HP, LP, Bake');
select is(
  (select count(*)::int from public.pipeline_stage ps join public.pipeline p on p.id = ps.pipeline_id
   where p.name = 'Unique asset'),
  10, 'в Unique asset десять стадий');
select is(
  (select array_agg(distinct work_class order by work_class) from public.card_type where is_billable),
  array['delivery'], 'оплачиваемые клиентом — только типы вида Delivery');
select is(
  (select array_agg(name order by name) from public.card_type where work_class = 'project_overhead'),
  array['CDK/Editor', 'Адаптация', 'Внутренний фидбэк', 'Дейли', 'Ревью', 'Ретро'],
  'накладные проекта по схеме Founder');
select is(
  (select array_agg(name order by name) from public.card_type where work_class = 'internal'),
  array['1x1', 'Idle', 'Настройка среды', 'Обучение', 'Студийный митинг', 'Тимбилдинг'],
  'внутренняя работа студии по схеме Founder (с шага 2, часть C, — и простой Idle)');
select is(
  (select array_agg(role_key order by role_key) from public.role_permission
   where permission_key = 'edit_dictionaries' and enabled),
  array['founder', 'pm', 'team_lead'], 'справочники стартово меняют Founder, PM и Team Lead');
select is(
  (select array_agg(role_key order by role_key) from public.role_permission
   where permission_key = 'manage_projects' and enabled),
  array['founder', 'pm', 'team_lead'], 'проекты стартово заводят Founder, PM и Team Lead');

-- ---------------------------------------------------------------------------------------------
-- Выдуманные люди
-- ---------------------------------------------------------------------------------------------

insert into auth.users (id, email) values
  ('a3000000-0000-4000-8000-000000000001', 'founder@t.example'),
  ('a3000000-0000-4000-8000-000000000002', 'pm@t.example'),
  ('a3000000-0000-4000-8000-000000000003', 'tl@t.example'),
  ('a3000000-0000-4000-8000-000000000004', 'lead@t.example'),
  ('a3000000-0000-4000-8000-000000000005', 'artist@t.example'),
  ('a3000000-0000-4000-8000-000000000009', 'bot@t.example');

insert into public.cell (id, name) values ('c3000000-0000-4000-8000-000000000001', 'Справочники Альфа');

insert into public.person (id, display_name, country_code, timezone) values
  ('b3000000-0000-4000-8000-000000000001', 'Спр Основатель', 'RU', 'Europe/Moscow'),
  ('b3000000-0000-4000-8000-000000000002', 'Спр Менеджер', 'RU', 'Europe/Moscow'),
  ('b3000000-0000-4000-8000-000000000003', 'Спр Тимлид', 'RU', 'Europe/Moscow'),
  ('b3000000-0000-4000-8000-000000000004', 'Спр Лид', 'RU', 'Europe/Moscow'),
  ('b3000000-0000-4000-8000-000000000005', 'Спр Художник', 'RU', 'Europe/Moscow');

insert into public.person_contact (person_id, email, discord_user_id, user_id) values
  ('b3000000-0000-4000-8000-000000000001', 'founder@t.example', null, 'a3000000-0000-4000-8000-000000000001'),
  ('b3000000-0000-4000-8000-000000000002', 'pm@t.example', null, 'a3000000-0000-4000-8000-000000000002'),
  ('b3000000-0000-4000-8000-000000000003', 'tl@t.example', null, 'a3000000-0000-4000-8000-000000000003'),
  ('b3000000-0000-4000-8000-000000000004', 'lead@t.example', '300000000000000004', 'a3000000-0000-4000-8000-000000000004'),
  ('b3000000-0000-4000-8000-000000000005', 'artist@t.example', '300000000000000005', 'a3000000-0000-4000-8000-000000000005');

insert into public.bot_account (user_id, name) values ('a3000000-0000-4000-8000-000000000009', 'Справочники бот');

insert into public.role_assignment (person_id, role_key, cell_id, valid_from) values
  ('b3000000-0000-4000-8000-000000000001', 'founder', null, '2026-01-01'),
  ('b3000000-0000-4000-8000-000000000002', 'pm', null, '2026-01-01'),
  ('b3000000-0000-4000-8000-000000000003', 'team_lead', null, '2026-01-01'),
  ('b3000000-0000-4000-8000-000000000004', 'cell_lead', 'c3000000-0000-4000-8000-000000000001', '2026-01-01'),
  ('b3000000-0000-4000-8000-000000000005', 'artist', 'c3000000-0000-4000-8000-000000000001', '2026-01-01');

-- ---------------------------------------------------------------------------------------------
-- Кто меняет справочники
-- ---------------------------------------------------------------------------------------------

select t.login('a3000000-0000-4000-8000-000000000002');
select lives_ok($$insert into public.status (name, category, position) values ('Ждёт клиента', 'review', 35)$$,
  'PM добавляет статус');
select lives_ok($$insert into public.project (id, name, kind)
  values ('e3000000-0000-4000-8000-000000000001', 'Спр Проект', 'client')$$, 'PM заводит проект');
reset role;

select t.login('a3000000-0000-4000-8000-000000000003');
select lives_ok($$insert into public.card_type (id, name, kind, work_class)
  values ('f3000000-0000-4000-8000-000000000001', 'Спр Стадия', 'stage', 'delivery')$$,
  'Team Lead добавляет тип карточки');
select lives_ok($$insert into public.lane (project_id, name) values ('e3000000-0000-4000-8000-000000000001', 'Небоскрёбы')$$,
  'Team Lead заводит тему проекта');
select lives_ok($$insert into public.pipeline_stage (pipeline_id, card_type_id, position)
  select id, 'f3000000-0000-4000-8000-000000000001', 90 from public.pipeline where name = 'Midpoly asset'$$,
  'Team Lead добавляет стадию в пайплайн');
reset role;

select t.login('a3000000-0000-4000-8000-000000000001');
select lives_ok($$update public.status set name = 'Новые' where name = 'New'$$, 'Founder переименовывает статус');
reset role;

select t.login('a3000000-0000-4000-8000-000000000004');
select throws_ok($$insert into public.status (name, category) values ('Лид статус', 'work')$$,
  '42501', null, 'Cell Lead не меняет справочники');
select throws_ok($$insert into public.project (name, kind) values ('Лид проект', 'internal')$$,
  '42501', null, 'Cell Lead не заводит проекты');
delete from public.pipeline_stage where card_type_id = 'f3000000-0000-4000-8000-000000000001';
reset role;
select ok(exists (select 1 from public.pipeline_stage where card_type_id = 'f3000000-0000-4000-8000-000000000001'),
  'Cell Lead не убирает стадию из пайплайна');

select t.login('a3000000-0000-4000-8000-000000000005');
select throws_ok($$insert into public.card_type (name, kind, work_class) values ('Арт тип', 'task', 'internal')$$,
  '42501', null, 'художник не меняет справочники');
reset role;

-- Founder переключает галочки: у PM выключает справочники, Cell Lead разрешает проекты.
select t.login('a3000000-0000-4000-8000-000000000001');
update public.role_permission set enabled = false where role_key = 'pm' and permission_key = 'edit_dictionaries';
update public.role_permission set enabled = true where role_key = 'cell_lead' and permission_key = 'manage_projects';
reset role;

select t.login('a3000000-0000-4000-8000-000000000002');
select throws_ok($$insert into public.status (name, category) values ('Ещё статус', 'work')$$,
  '42501', null, 'после снятия галочки PM больше не меняет справочники');
select lives_ok($$insert into public.lane (project_id, name) values ('e3000000-0000-4000-8000-000000000001', 'Техника')$$,
  '… а проекты по-прежнему заводит');
reset role;

select t.login('a3000000-0000-4000-8000-000000000004');
select lives_ok($$insert into public.project (name, kind) values ('Лид проект', 'internal')$$,
  'после включения галочки Cell Lead заводит проекты');
reset role;

-- С шага 2 через бота работают только действия с permission.via_bot; проекты — только веб.
select t.login('a3000000-0000-4000-8000-000000000009', '300000000000000004');
select throws_ok($$insert into public.project (name, kind) values ('Лид проект из Discord', 'internal')$$,
  '42501', null, 'включённое право лида ячейки на проекты через бота не действует: это действие только для веба');
reset role;

-- ---------------------------------------------------------------------------------------------
-- Правила справочников
-- ---------------------------------------------------------------------------------------------

select t.login('a3000000-0000-4000-8000-000000000003');
select throws_ok($$delete from public.status where name = 'Done'$$, '42501', null,
  'статус не удаляется, только убирается в архив');
select throws_ok($$update public.status set category = 'done' where name = 'In Progress'$$, '42501', null,
  'категорию статуса через API изменить нельзя');
reset role;
select throws_ok($$update public.status set category = 'done' where name = 'In Progress'$$, '23514',
  'status_category_fixed', 'категорию статуса нельзя изменить даже прямым запросом');
select t.login('a3000000-0000-4000-8000-000000000003');
set constraints all immediate;
select throws_ok($$update public.status set is_archived = true where name = 'Done'$$, '23514',
  'last_status_in_category', 'нельзя убрать в архив последний статус категории');
select lives_ok($$update public.status set is_archived = true where name = 'Ждёт клиента'$$,
  'статус убирается в архив, если в категории остаётся другой');
set constraints all deferred;
select throws_ok($$insert into public.pipeline (name, object_card_type_id)
  select 'Кривой пайплайн', id from public.card_type where name = 'lod00'$$, '23503', null,
  'оболочкой пайплайна может быть только тип-объект');
select throws_ok($$insert into public.pipeline_stage (pipeline_id, card_type_id, position)
  select p.id, ct.id, 99 from public.pipeline p, public.card_type ct
  where p.name = 'Unique asset' and ct.name = 'Ретро'$$, '23503', null,
  'стадией пайплайна может быть только тип-стадия');
select throws_ok($$insert into public.card_type (name, kind, work_class) values ('LOD00', 'stage', 'delivery')$$,
  '23505', null, 'два типа с одинаковым названием (без учёта регистра) не заводятся');
select throws_ok($$insert into public.lane (project_id, name) values ('e3000000-0000-4000-8000-000000000001', 'небоскрёбы')$$,
  '23505', null, 'в проекте не бывает двух одинаковых тем');
select throws_ok($$update public.card_type set is_billable = false where name = 'lod00'$$, null, null,
  'оплачиваемость задаётся видом работы, отдельно её не поставить');
select lives_ok($$update public.card_type set work_class = 'internal' where id = 'f3000000-0000-4000-8000-000000000001'$$,
  'вид работы типа меняется');
reset role;
select is((select is_billable from public.card_type where id = 'f3000000-0000-4000-8000-000000000001'), false,
  '… и вместе с ним меняется оплачиваемость');

select t.login('a3000000-0000-4000-8000-000000000003');
select lives_ok($$delete from public.pipeline_stage where card_type_id = 'f3000000-0000-4000-8000-000000000001'$$,
  'Team Lead убирает стадию из шаблона пайплайна');
reset role;

select * from finish();
rollback;
