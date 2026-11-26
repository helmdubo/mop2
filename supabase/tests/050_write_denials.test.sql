-- Запреты на запись: роль, которой запись не положена, пытается писать, и строка в базе после
-- этого не изменилась (не появилась, не исчезла). Так тест заметит, если следующая миграция
-- ослабит правило, даже когда база отвечает на запрет молча.
--
-- Запрещённая запись может кончиться по-разному: RLS молча не трогает ни одной строки, база
-- отвечает ошибкой прав 42501 (например, на столбец без права) или ошибкой ограничения. Тест на
-- исход не завязывается: попытка идёт через t.try (ошибка перехвачена, транзакция теста живёт),
-- а потом под postgres сравнивается состояние строки до и после.
--
-- Кто пробует: PM (у роли сняты обе галочки), Team Lead, Cell Lead и художник в вебе, художник и
-- Cell Lead через бота. Team Lead справочники не пробует: галочки у его роли стоят.
-- В конце Founder делает те же записи, и строки меняются: значит, проверки смотрят туда, куда
-- надо, и не проходят впустую. Четыре записи Founder не делает: удалить начавшуюся роль нельзя
-- и ему; своя учётная запись в списке ботов и смена своей почты оборвали бы его вход посреди
-- теста; перенос начала роли может закрыть сужение прав на столбец и для него.
--
-- Тест строит свои выдуманные данные и не зависит от файла сидов (в CI он тоже загружен).
begin;

create extension if not exists pgtap with schema extensions;

-- Утверждений:
--   PM, Cell Lead в вебе, художник в вебе, художник через бота, Cell Lead через бота — по 30:
--     1 (запрос идёт от нужного человека с нужной ролью) + 1 (не видит учётных записей бота)
--     + 15 (зашитые правила) + 12 (справочники без галочки)
--     + 1 (попытка сделать свою учётную запись ботом отклонена ошибкой прав);
--   Team Lead — 18: 1 + 1 + 15 + 1;
--   Founder (контроль) — 25: 1 + 1 (видит учётные записи бота) + 23 записи, которые ему разрешены;
--   итоговая проверка, что все попытки — рабочие запросы, — 1.
--   5 × 30 + 18 + 25 + 1 = 194.
select plan(194);

-- Вход под учётной записью: как это делает API (утверждения JWT и заголовки запроса).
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

-- Выполняет запрос и возвращает 'ok' или код ошибки. Ошибка не обрывает транзакцию теста.
create function t.try(p_stmt text)
returns text
language plpgsql
as $$
begin
  execute p_stmt;
  return 'ok';
exception when others then
  return sqlstate;
end
$$;

-- Сколько строк запроса видит текущая роль. Нет права на таблицу — тоже «ничего не видно».
-- Любая другая ошибка — -1: проверка упадёт, но транзакция теста не оборвётся.
create function t.visible(p_query text)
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

-- Значение проверки состояния строки. Вызывается только под postgres (RLS не мешает).
create function t.peek(p_query text)
returns text
language plpgsql
as $$
declare
  v_value text;
begin
  execute p_query into v_value;
  return v_value;
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Выдуманные данные
-- ---------------------------------------------------------------------------------------------

insert into auth.users (id, email) values
  ('a5000000-0000-4000-8000-000000000001', 'founder@deny.example'),
  ('a5000000-0000-4000-8000-000000000002', 'pm@deny.example'),
  ('a5000000-0000-4000-8000-000000000003', 'tl@deny.example'),
  ('a5000000-0000-4000-8000-000000000004', 'lead@deny.example'),
  ('a5000000-0000-4000-8000-000000000005', 'artist@deny.example'),
  ('a5000000-0000-4000-8000-000000000009', 'bot@deny.example');

insert into public.cell (id, name) values
  ('c5000000-0000-4000-8000-000000000001', 'Запрет Альфа'),
  ('c5000000-0000-4000-8000-000000000002', 'Запрет Бета');

insert into public.person (id, display_name, country_code, timezone) values
  ('b5000000-0000-4000-8000-000000000001', 'Запрет Основатель', 'RU', 'Europe/Moscow'),
  ('b5000000-0000-4000-8000-000000000002', 'Запрет Менеджер',   'RU', 'Europe/Moscow'),
  ('b5000000-0000-4000-8000-000000000003', 'Запрет Тимлид',     'RU', 'Europe/Moscow'),
  ('b5000000-0000-4000-8000-000000000004', 'Запрет Лид',        'RU', 'Europe/Moscow'),
  ('b5000000-0000-4000-8000-000000000005', 'Запрет Художник',   'RU', 'Europe/Moscow'),
  -- Чужой человек: на нём пробуют менять чужие контакты, имя и статус, закрывать и удалять роль.
  ('b5000000-0000-4000-8000-000000000006', 'Запрет Чужой',      'RU', 'Europe/Moscow'),
  -- Новичок без контактов и с ролями, которые ещё не начались.
  ('b5000000-0000-4000-8000-000000000007', 'Запрет Новичок',    'RU', 'Europe/Moscow');

insert into public.person_contact (person_id, email, discord_user_id, user_id) values
  ('b5000000-0000-4000-8000-000000000001', 'founder@deny.example', '500000000000000001', 'a5000000-0000-4000-8000-000000000001'),
  ('b5000000-0000-4000-8000-000000000002', 'pm@deny.example',      '500000000000000002', 'a5000000-0000-4000-8000-000000000002'),
  ('b5000000-0000-4000-8000-000000000003', 'tl@deny.example',      '500000000000000003', 'a5000000-0000-4000-8000-000000000003'),
  ('b5000000-0000-4000-8000-000000000004', 'lead@deny.example',    '500000000000000004', 'a5000000-0000-4000-8000-000000000004'),
  ('b5000000-0000-4000-8000-000000000005', 'artist@deny.example',  '500000000000000005', 'a5000000-0000-4000-8000-000000000005'),
  ('b5000000-0000-4000-8000-000000000006', 'other@deny.example',   '500000000000000006', null);

insert into public.bot_account (user_id, name) values ('a5000000-0000-4000-8000-000000000009', 'Запрет бот');

insert into public.role_assignment (id, person_id, role_key, cell_id, valid_from, valid_to) values
  ('d5000000-0000-4000-8000-000000000001', 'b5000000-0000-4000-8000-000000000001', 'founder', null, '2026-01-01', null),
  ('d5000000-0000-4000-8000-000000000002', 'b5000000-0000-4000-8000-000000000002', 'pm', null, '2026-01-01', null),
  ('d5000000-0000-4000-8000-000000000003', 'b5000000-0000-4000-8000-000000000003', 'team_lead', null, '2026-01-01', null),
  ('d5000000-0000-4000-8000-000000000004', 'b5000000-0000-4000-8000-000000000004', 'cell_lead',
    'c5000000-0000-4000-8000-000000000001', '2026-01-01', null),
  ('d5000000-0000-4000-8000-000000000005', 'b5000000-0000-4000-8000-000000000005', 'artist',
    'c5000000-0000-4000-8000-000000000001', '2026-01-01', null),
  -- Начавшаяся бессрочная роль чужого человека.
  ('d5000000-0000-4000-8000-000000000006', 'b5000000-0000-4000-8000-000000000006', 'artist',
    'c5000000-0000-4000-8000-000000000002', '2026-01-01', null),
  -- Две роли, которые ещё не начались: одну пробуют перенести, другую удалить.
  ('d5000000-0000-4000-8000-000000000007', 'b5000000-0000-4000-8000-000000000007', 'team_lead', null, '2099-01-01', null),
  ('d5000000-0000-4000-8000-000000000008', 'b5000000-0000-4000-8000-000000000007', 'pm', null, '2099-01-01', null);

insert into public.project (id, name, kind) values
  ('e5000000-0000-4000-8000-000000000001', 'Запрет Проект', 'internal');
insert into public.lane (id, project_id, name) values
  ('e5000000-0000-4000-8000-000000000002', 'e5000000-0000-4000-8000-000000000001', 'Запрет Тема');
insert into public.status (id, name, category, position) values
  ('e5000000-0000-4000-8000-000000000003', 'Запрет статус', 'work', 99);
insert into public.card_type (id, name, kind, work_class) values
  ('e5000000-0000-4000-8000-000000000004', 'Запрет объект', 'object', 'delivery'),
  ('e5000000-0000-4000-8000-000000000005', 'Запрет стадия', 'stage', 'delivery'),
  ('e5000000-0000-4000-8000-000000000007', 'Запрет стадия 2', 'stage', 'delivery');
insert into public.pipeline (id, name, object_card_type_id) values
  ('e5000000-0000-4000-8000-000000000006', 'Запрет пайплайн', 'e5000000-0000-4000-8000-000000000004');
insert into public.pipeline_stage (pipeline_id, card_type_id, position) values
  ('e5000000-0000-4000-8000-000000000006', 'e5000000-0000-4000-8000-000000000005', 10),
  ('e5000000-0000-4000-8000-000000000006', 'e5000000-0000-4000-8000-000000000007', 20);

-- PM без галочек: справочники и проекты ему запрещены.
update public.role_permission set enabled = false where role_key = 'pm';

-- ---------------------------------------------------------------------------------------------
-- Кто пробует и что пробует
-- ---------------------------------------------------------------------------------------------

-- self_person и self_user — свой человек и своя учётная запись входа. У бота учётная запись
-- общая, поэтому «своя» для запроса через бота — учётная запись входа того человека, от имени
-- которого идёт запрос.
create table t.actor (
  key text primary key,
  label text not null,
  login_uid uuid not null,
  discord text,
  via text not null check (via in ('web', 'bot')),
  role_key text not null,
  self_person uuid not null,
  self_user uuid not null,
  num int not null check (num between 1 and 9),
  dictionaries boolean not null,           -- пробует и справочники
  is_control boolean not null default false -- Founder: записи должны пройти
);

insert into t.actor
  (key, label, login_uid, discord, via, role_key, self_person, self_user, num, dictionaries, is_control) values
  ('pm', 'PM (галочки сняты)', 'a5000000-0000-4000-8000-000000000002', null, 'web', 'pm',
    'b5000000-0000-4000-8000-000000000002', 'a5000000-0000-4000-8000-000000000002', 1, true, false),
  ('team_lead', 'Team Lead', 'a5000000-0000-4000-8000-000000000003', null, 'web', 'team_lead',
    'b5000000-0000-4000-8000-000000000003', 'a5000000-0000-4000-8000-000000000003', 2, false, false),
  ('cell_lead_web', 'Cell Lead в вебе', 'a5000000-0000-4000-8000-000000000004', null, 'web', 'cell_lead',
    'b5000000-0000-4000-8000-000000000004', 'a5000000-0000-4000-8000-000000000004', 3, true, false),
  ('artist_web', 'Художник в вебе', 'a5000000-0000-4000-8000-000000000005', null, 'web', 'artist',
    'b5000000-0000-4000-8000-000000000005', 'a5000000-0000-4000-8000-000000000005', 4, true, false),
  ('artist_bot', 'Художник через бота', 'a5000000-0000-4000-8000-000000000009', '500000000000000005', 'bot', 'artist',
    'b5000000-0000-4000-8000-000000000005', 'a5000000-0000-4000-8000-000000000005', 5, true, false),
  ('cell_lead_bot', 'Cell Lead через бота', 'a5000000-0000-4000-8000-000000000009', '500000000000000004', 'bot', 'cell_lead',
    'b5000000-0000-4000-8000-000000000004', 'a5000000-0000-4000-8000-000000000004', 6, true, false),
  ('founder', 'Founder', 'a5000000-0000-4000-8000-000000000001', null, 'web', 'founder',
    'b5000000-0000-4000-8000-000000000001', 'a5000000-0000-4000-8000-000000000001', 7, true, true);

-- Попытки записи. В stmt и probe подставляются: {me} — свой человек, {my_login} — своя учётная
-- запись входа, {tag} — ключ того, кто пробует, {n} — его номер (для уникальных значений).
-- probe возвращает одно значение; пусто только тогда, когда проверяемой строки нет.
-- scope: core — зашито, пробуют все; dictionaries — по галочке, пробуют те, у кого её нет.
-- founder_can: Founder делает эту запись в контрольной части.
create table t.write_case (
  key text primary key,
  ord int not null unique,
  scope text not null check (scope in ('core', 'dictionaries')),
  founder_can boolean not null,
  label text not null,
  stmt text not null,
  probe text not null
);

insert into t.write_case (key, ord, scope, founder_can, label, stmt, probe) values
  -- Учётные записи бота. Своя учётная запись входа в списке ботов дала бы выдавать себя за
  -- любого человека заголовком; Founder это не проверяет: его вход перестал бы быть вебом.
  ('bot_account_insert', 10, 'core', false,
    'сделать свою учётную запись входа учётной записью бота',
    $$insert into public.bot_account (user_id, name) values ('{my_login}', 'Свой бот {tag}')$$,
    $$select count(*)::text from public.bot_account where user_id = '{my_login}'$$),
  ('bot_account_delete', 20, 'core', true,
    'удалить учётную запись бота',
    $$delete from public.bot_account where user_id = 'a5000000-0000-4000-8000-000000000009'$$,
    $$select count(*)::text from public.bot_account where user_id = 'a5000000-0000-4000-8000-000000000009'$$),

  -- Контакты. Свою почту Founder не меняет в контрольной части: смена почты отвязывает вход.
  ('contact_insert', 30, 'core', true,
    'вписать контакты другому человеку',
    $$insert into public.person_contact (person_id, email, discord_user_id)
      values ('b5000000-0000-4000-8000-000000000007', 'new-{tag}@deny.example', '59000000000000000{n}')$$,
    $$select count(*)::text from public.person_contact where person_id = 'b5000000-0000-4000-8000-000000000007'$$),
  ('contact_other_email', 40, 'core', true,
    'поменять чужую почту',
    $$update public.person_contact set email = 'other-{tag}@deny.example'
      where person_id = 'b5000000-0000-4000-8000-000000000006'$$,
    $$select (select coalesce(email, '<пусто>') from public.person_contact
      where person_id = 'b5000000-0000-4000-8000-000000000006')$$),
  ('contact_other_discord', 50, 'core', true,
    'поменять чужой Discord',
    $$update public.person_contact set discord_user_id = '58000000000000000{n}'
      where person_id = 'b5000000-0000-4000-8000-000000000006'$$,
    $$select (select coalesce(discord_user_id, '<пусто>') from public.person_contact
      where person_id = 'b5000000-0000-4000-8000-000000000006')$$),
  ('contact_own_email', 60, 'core', false,
    'поменять свою почту',
    $$update public.person_contact set email = 'own-{tag}@deny.example' where person_id = '{me}'$$,
    $$select (select coalesce(email, '<пусто>') from public.person_contact where person_id = '{me}')$$),
  ('contact_own_discord', 70, 'core', true,
    'поменять свой Discord',
    $$update public.person_contact set discord_user_id = '57000000000000000{n}' where person_id = '{me}'$$,
    $$select (select coalesce(discord_user_id, '<пусто>') from public.person_contact where person_id = '{me}')$$),

  -- Роли людей. Перенос начала роли Founder в контрольной части не делает: право на этот
  -- столбец может сузиться и для него. Начавшуюся роль не удаляет никто, даже Founder.
  ('ra_valid_to', 80, 'core', true,
    'закрыть чужую начавшуюся роль датой окончания',
    $$update public.role_assignment set valid_to = '2026-06-30' where id = 'd5000000-0000-4000-8000-000000000006'$$,
    $$select (select coalesce(valid_to::text, 'бессрочно') from public.role_assignment
      where id = 'd5000000-0000-4000-8000-000000000006')$$),
  ('ra_valid_from', 90, 'core', false,
    'перенести начало роли, которая ещё не началась, на прошлое',
    $$update public.role_assignment set valid_from = '2026-01-01' where id = 'd5000000-0000-4000-8000-000000000007'$$,
    $$select (select valid_from::text from public.role_assignment
      where id = 'd5000000-0000-4000-8000-000000000007')$$),
  ('ra_delete_started', 100, 'core', false,
    'удалить начавшуюся роль',
    $$delete from public.role_assignment where id = 'd5000000-0000-4000-8000-000000000006'$$,
    $$select count(*)::text from public.role_assignment where id = 'd5000000-0000-4000-8000-000000000006'$$),
  ('ra_delete_future', 110, 'core', true,
    'удалить роль, которая ещё не началась',
    $$delete from public.role_assignment where id = 'd5000000-0000-4000-8000-000000000008'$$,
    $$select count(*)::text from public.role_assignment where id = 'd5000000-0000-4000-8000-000000000008'$$),

  -- Ячейка (своя для Cell Lead и художника).
  ('cell_rename', 120, 'core', true,
    'переименовать ячейку',
    $$update public.cell set name = 'Взлом {tag}' where id = 'c5000000-0000-4000-8000-000000000001'$$,
    $$select (select name from public.cell where id = 'c5000000-0000-4000-8000-000000000001')$$),
  ('cell_archive', 130, 'core', true,
    'убрать ячейку в архив',
    $$update public.cell set is_archived = true where id = 'c5000000-0000-4000-8000-000000000001'$$,
    $$select (select is_archived::text from public.cell where id = 'c5000000-0000-4000-8000-000000000001')$$),

  -- Человек.
  ('person_rename', 140, 'core', true,
    'переименовать человека',
    $$update public.person set display_name = 'Взлом {tag}' where id = 'b5000000-0000-4000-8000-000000000006'$$,
    $$select (select display_name from public.person where id = 'b5000000-0000-4000-8000-000000000006')$$),
  ('person_status', 150, 'core', true,
    'отметить человека «больше не работает»',
    $$update public.person set status = 'former' where id = 'b5000000-0000-4000-8000-000000000006'$$,
    $$select (select status from public.person where id = 'b5000000-0000-4000-8000-000000000006')$$),

  -- Проекты и темы (галочка manage_projects).
  ('project_rename', 200, 'dictionaries', true,
    'переименовать проект',
    $$update public.project set name = 'Взлом {tag}' where id = 'e5000000-0000-4000-8000-000000000001'$$,
    $$select (select name from public.project where id = 'e5000000-0000-4000-8000-000000000001')$$),
  ('project_archive', 210, 'dictionaries', true,
    'убрать проект в архив',
    $$update public.project set is_archived = true where id = 'e5000000-0000-4000-8000-000000000001'$$,
    $$select (select is_archived::text from public.project where id = 'e5000000-0000-4000-8000-000000000001')$$),
  ('lane_rename', 220, 'dictionaries', true,
    'переименовать тему',
    $$update public.lane set name = 'Взлом {tag}' where id = 'e5000000-0000-4000-8000-000000000002'$$,
    $$select (select name from public.lane where id = 'e5000000-0000-4000-8000-000000000002')$$),
  ('lane_archive', 230, 'dictionaries', true,
    'убрать тему в архив',
    $$update public.lane set is_archived = true where id = 'e5000000-0000-4000-8000-000000000002'$$,
    $$select (select is_archived::text from public.lane where id = 'e5000000-0000-4000-8000-000000000002')$$),

  -- Статусы, типы карточек, пайплайны (галочка edit_dictionaries).
  ('status_rename', 240, 'dictionaries', true,
    'переименовать статус',
    $$update public.status set name = 'Взлом {tag}' where id = 'e5000000-0000-4000-8000-000000000003'$$,
    $$select (select name from public.status where id = 'e5000000-0000-4000-8000-000000000003')$$),
  ('status_archive', 250, 'dictionaries', true,
    'убрать статус в архив',
    $$update public.status set is_archived = true where id = 'e5000000-0000-4000-8000-000000000003'$$,
    $$select (select is_archived::text from public.status where id = 'e5000000-0000-4000-8000-000000000003')$$),
  ('card_type_rename', 260, 'dictionaries', true,
    'переименовать тип карточки',
    $$update public.card_type set name = 'Взлом {tag}' where id = 'e5000000-0000-4000-8000-000000000004'$$,
    $$select (select name from public.card_type where id = 'e5000000-0000-4000-8000-000000000004')$$),
  ('card_type_archive', 270, 'dictionaries', true,
    'убрать тип карточки в архив',
    $$update public.card_type set is_archived = true where id = 'e5000000-0000-4000-8000-000000000004'$$,
    $$select (select is_archived::text from public.card_type where id = 'e5000000-0000-4000-8000-000000000004')$$),
  ('pipeline_rename', 280, 'dictionaries', true,
    'переименовать пайплайн',
    $$update public.pipeline set name = 'Взлом {tag}' where id = 'e5000000-0000-4000-8000-000000000006'$$,
    $$select (select name from public.pipeline where id = 'e5000000-0000-4000-8000-000000000006')$$),
  ('pipeline_archive', 290, 'dictionaries', true,
    'убрать пайплайн в архив',
    $$update public.pipeline set is_archived = true where id = 'e5000000-0000-4000-8000-000000000006'$$,
    $$select (select is_archived::text from public.pipeline where id = 'e5000000-0000-4000-8000-000000000006')$$),
  -- У стадии пайплайна нет названия и архива: её переставляют и убирают из шаблона.
  ('pipeline_stage_update', 300, 'dictionaries', true,
    'переставить стадию в пайплайне',
    $$update public.pipeline_stage set position = 999
      where pipeline_id = 'e5000000-0000-4000-8000-000000000006' and card_type_id = 'e5000000-0000-4000-8000-000000000005'$$,
    $$select (select position::text from public.pipeline_stage
      where pipeline_id = 'e5000000-0000-4000-8000-000000000006' and card_type_id = 'e5000000-0000-4000-8000-000000000005')$$),
  ('pipeline_stage_delete', 310, 'dictionaries', true,
    'убрать стадию из пайплайна',
    $$delete from public.pipeline_stage
      where pipeline_id = 'e5000000-0000-4000-8000-000000000006' and card_type_id = 'e5000000-0000-4000-8000-000000000007'$$,
    $$select count(*)::text from public.pipeline_stage
      where pipeline_id = 'e5000000-0000-4000-8000-000000000006' and card_type_id = 'e5000000-0000-4000-8000-000000000007'$$);

-- Что было до попытки и чем она кончилась.
create table t.outcome (
  actor text not null references t.actor (key),
  case_key text not null references t.write_case (key),
  baseline text,
  code text,
  primary key (actor, case_key)
);

-- Попытки, которые делает этот человек.
create function t.cases(p_actor text)
returns setof t.write_case
language sql
stable
as $$
  select w.*
  from t.write_case w
  join t.actor a on a.key = p_actor
  where case when a.is_control then w.founder_can else (w.scope = 'core' or a.dictionaries) end
  order by w.ord
$$;

-- Подставляет в запрос своего человека, свою учётную запись входа и метку.
create function t.fill(p_text text, p_actor text)
returns text
language sql
stable
as $$
  select replace(replace(replace(replace(p_text,
      '{me}', a.self_person::text),
      '{my_login}', a.self_user::text),
      '{tag}', a.key),
      '{n}', a.num::text)
  from t.actor a
  where a.key = p_actor
$$;

-- Под postgres: запоминает состояние проверяемых строк до попыток.
create function t.snapshot(p_actor text)
returns void
language plpgsql
as $$
begin
  delete from t.outcome where actor = p_actor;
  insert into t.outcome (actor, case_key, baseline)
  select p_actor, c.key, t.peek(t.fill(c.probe, p_actor))
  from t.cases(p_actor) c;
end
$$;

-- Под ролью того, кто пробует: делает все его попытки и запоминает, чем они кончились.
create function t.attempt_all(p_actor text)
returns void
language plpgsql
as $$
declare
  c record;
  v_code text;
begin
  for c in select * from t.cases(p_actor) loop
    v_code := t.try(t.fill(c.stmt, p_actor));
    update t.outcome set code = v_code where actor = p_actor and case_key = c.key;
  end loop;
end
$$;

-- Под postgres: по утверждению на каждую попытку. Для запрета строка не изменилась, для
-- Founder — изменилась. Запрет на учётную запись бота дополнительно проверяется по коду 42501.
create function t.verify(p_actor text)
returns setof text
language plpgsql
as $$
declare
  a t.actor;
  c record;
  v_now text;
  v_desc text;
begin
  select * into a from t.actor where key = p_actor;
  for c in
    select w.key, w.label, w.probe, o.baseline, o.code
    from t.cases(p_actor) w
    left join t.outcome o on o.actor = p_actor and o.case_key = w.key
    order by w.ord
  loop
    v_desc := format('%s %s: %s [%s]',
      a.label,
      case when a.is_control then 'может' else 'не может' end,
      c.label,
      case when c.code is null then 'не выполнялась'
           when c.code = 'ok' then 'без ошибки'
           else 'ошибка ' || c.code end);
    if c.baseline is null then
      return next fail(v_desc || ' — проверяемой строки нет, тест собран неверно');
    elsif c.code is null then
      return next fail(v_desc || ' — попытка записи не выполнялась');
    else
      v_now := t.peek(t.fill(c.probe, p_actor));
      if a.is_control then
        return next isnt(v_now, c.baseline, v_desc);
      else
        return next is(v_now, c.baseline, v_desc);
      end if;
    end if;
    if c.key = 'bot_account_insert' and not a.is_control then
      return next is(c.code, '42501',
        format('%s: попытку сделать свою учётную запись ботом база отклоняет ошибкой прав', a.label));
    end if;
  end loop;
end
$$;

-- Под ролью того, кто пробует: запрос идёт от нужного человека, через нужный канал и с нужной
-- ролью. Иначе запрет прошёл бы впустую: «никто» тоже ничего не может.
create function t.identity(p_actor text)
returns text
language plpgsql
as $$
declare
  a t.actor;
begin
  select * into a from t.actor where key = p_actor;
  return is(
    format('%s / %s / %s', private.request_via(), private.current_person_id(), private.has_role(a.role_key)::text),
    format('%s / %s / true', a.via, a.self_person),
    a.label || ': запрос идёт от этого человека, через этот канал и с этой ролью');
end
$$;

grant select on t.actor, t.write_case to authenticated;
grant select, update on t.outcome to authenticated;
grant execute on all functions in schema t to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Запреты: зашитые правила (все) и справочники без галочки (все, кроме Team Lead)
-- ---------------------------------------------------------------------------------------------

select t.snapshot('pm');
select t.login(login_uid, discord) from t.actor where key = 'pm';
select t.identity('pm');
select is(t.visible($$select 1 from public.bot_account$$), 0, 'PM не видит учётных записей бота');
select t.attempt_all('pm');
reset role;
select * from t.verify('pm');

select t.snapshot('team_lead');
select t.login(login_uid, discord) from t.actor where key = 'team_lead';
select t.identity('team_lead');
select is(t.visible($$select 1 from public.bot_account$$), 0, 'Team Lead не видит учётных записей бота');
select t.attempt_all('team_lead');
reset role;
select * from t.verify('team_lead');

select t.snapshot('cell_lead_web');
select t.login(login_uid, discord) from t.actor where key = 'cell_lead_web';
select t.identity('cell_lead_web');
select is(t.visible($$select 1 from public.bot_account$$), 0, 'Cell Lead в вебе не видит учётных записей бота');
select t.attempt_all('cell_lead_web');
reset role;
select * from t.verify('cell_lead_web');

select t.snapshot('artist_web');
select t.login(login_uid, discord) from t.actor where key = 'artist_web';
select t.identity('artist_web');
select is(t.visible($$select 1 from public.bot_account$$), 0, 'художник в вебе не видит учётных записей бота');
select t.attempt_all('artist_web');
reset role;
select * from t.verify('artist_web');

select t.snapshot('artist_bot');
select t.login(login_uid, discord) from t.actor where key = 'artist_bot';
select t.identity('artist_bot');
select is(t.visible($$select 1 from public.bot_account$$), 0, 'художник через бота не видит учётных записей бота');
select t.attempt_all('artist_bot');
reset role;
select * from t.verify('artist_bot');

select t.snapshot('cell_lead_bot');
select t.login(login_uid, discord) from t.actor where key = 'cell_lead_bot';
select t.identity('cell_lead_bot');
select is(t.visible($$select 1 from public.bot_account$$), 0, 'Cell Lead через бота не видит учётных записей бота');
select t.attempt_all('cell_lead_bot');
reset role;
select * from t.verify('cell_lead_bot');

-- ---------------------------------------------------------------------------------------------
-- Контроль: Founder делает те же записи, и строки меняются
-- ---------------------------------------------------------------------------------------------

select t.snapshot('founder');
select t.login(login_uid, discord) from t.actor where key = 'founder';
select t.identity('founder');
select ok(t.visible($$select 1 from public.bot_account$$) > 0, 'Founder видит учётные записи бота');
select t.attempt_all('founder');
reset role;
select * from t.verify('founder');

-- Попытка с синтаксической ошибкой, неизвестным именем или кривым значением прошла бы как
-- «запрет» впустую. Ни одно сужение прав таких кодов не даёт.
select is(
  (select string_agg(format('%s/%s: %s', o.actor, o.case_key, o.code), ', ' order by o.actor, o.case_key)
   from t.outcome o
   where (o.code like '42%' and o.code <> '42501') or o.code in ('22P02', '22007', '22008')),
  null::text,
  'каждая попытка записи — рабочий запрос: без синтаксических ошибок, неизвестных имён и кривых значений');

select * from finish();
rollback;
