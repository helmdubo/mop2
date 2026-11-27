-- Интерфейс на английском, сторона базы: база отдаёт коды, а не русские фразы.
-- Ошибки базы: в message — машинный код, в detail — английское пояснение, в hint — JSON с
-- подставляемыми значениями. Названия ролей, прав и стран — без кириллицы.
-- Тест строит свои выдуманные данные и не зависит от файла сидов (в CI он тоже загружен).
begin;

create extension if not exists pgtap with schema extensions;

select plan(34);

create schema t;
grant usage on schema t to authenticated;

create function t.login(p_uid uuid)
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('request.headers', '{}', true);
  perform set_config('role', 'authenticated', true);
end
$$;
grant execute on function t.login(uuid) to authenticated;

-- Выполняет запрос и возвращает, чем он закончился: SQLSTATE, message, detail и hint.
create function t.err(p_sql text)
returns jsonb
language plpgsql
as $$
declare
  v_state text;
  v_message text;
  v_detail text;
  v_hint text;
begin
  execute p_sql;
  return jsonb_build_object('code', 'ok');
exception when others then
  get stacked diagnostics
    v_state = returned_sqlstate,
    v_message = message_text,
    v_detail = pg_exception_detail,
    v_hint = pg_exception_hint;
  return jsonb_build_object('code', v_state, 'message', v_message,
    'detail', nullif(v_detail, ''), 'hint', nullif(v_hint, ''));
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Справочники ролей, прав и стран
-- ---------------------------------------------------------------------------------------------

select is(
  (select array_agg(key || ':' || name order by position) from public.role),
  array['artist:Artist', 'cell_lead:Cell Lead', 'team_lead:Team Lead', 'pm:PM', 'founder:Founder'],
  'названия встроенных ролей — по-английски, ключи прежние');
select is(
  (select array_agg(key order by position) from public.role where bot_allowed),
  array['artist', 'cell_lead', 'pm'],
  'через бота работают художник, лид ячейки и (с шага 2, только действия с via_bot) PM');
select is(
  (select array_agg(key || ':' || name order by position) from public.permission
   where key in ('edit_dictionaries', 'manage_projects')),
  array['edit_dictionaries:Edit dictionaries', 'manage_projects:Manage projects'],
  'названия прав — по-английски, ключи прежние');
select is(
  (select array_agg(key || ':' || description order by position) from public.permission
   where key in ('edit_dictionaries', 'manage_projects')),
  array['edit_dictionaries:Statuses, card types, pipelines and their stages',
        'manage_projects:Projects and their lanes'],
  'описания прав — по-английски');
select is(
  (select count(*)::int from public.role where name ~ '[Ѐ-ӿ]'),
  0, 'в названиях ролей нет кириллицы');
select is(
  (select count(*)::int from public.permission
   where name ~ '[Ѐ-ӿ]' or description ~ '[Ѐ-ӿ]'),
  0, 'в названиях и описаниях прав нет кириллицы');
select is(
  (select count(*)::int from public.country where name ~ '[Ѐ-ӿ]'),
  0, 'в названиях стран нет кириллицы');
select is(
  (select array_agg(table_name || '.' || column_name order by table_name, column_name)
   from information_schema.columns
   where table_schema = 'public' and table_name in ('role', 'permission', 'country')
     and column_name in ('name', 'description', 'name_ru', 'description_ru')),
  array['country.name', 'permission.description', 'permission.name', 'role.name'],
  'столбцы названий без «_ru»: name и description, старых name_ru и description_ru нет');
select is((select count(*)::int from public.country), 247, 'стран по-прежнему 247');
select is((select count(*)::int from public.country_timezone), 418, 'часовых поясов по-прежнему 418');
select is(
  (select array_agg(code || ':' || name order by code) from public.country
   where code in ('CI', 'GE', 'RU', 'US')),
  array['CI:Côte d’Ivoire', 'GE:Georgia', 'RU:Russia', 'US:United States'],
  'названия стран — английские из Intl.DisplayNames, с буквами вне ASCII');

-- ---------------------------------------------------------------------------------------------
-- Пересозданные функции: те же security definer, search_path и права
-- ---------------------------------------------------------------------------------------------

select is(
  (select array_agg(format('%s:%s:%s', p.proname, p.prosecdef::text, array_to_string(p.proconfig, ','))
     order by p.proname)
   from pg_proc p
   where p.pronamespace = 'private'::regnamespace
     and p.proname in ('check_person_timezone', 'check_founder_remains', 'forbid_change_log_edit',
                       'forbid_status_category_change', 'check_status_categories')),
  array[
    'check_founder_remains:true:search_path=""',
    'check_person_timezone:true:search_path=""',
    'check_status_categories:true:search_path=""',
    'forbid_change_log_edit:false:search_path=""',
    'forbid_status_category_change:false:search_path=""'],
  'пересозданные функции сохранили security definer/invoker и пустой search_path');
select ok(
  not has_function_privilege('authenticated', 'private.forbid_change_log_edit()', 'execute')
  and not has_function_privilege('authenticated', 'private.forbid_status_category_change()', 'execute')
  and not has_function_privilege('authenticated', 'private.check_status_categories()', 'execute')
  and not has_function_privilege('anon', 'private.check_status_categories()', 'execute'),
  'функции, у которых права были отозваны, по-прежнему недоступны пользователям API');

-- public.whoami() пересоздана и вызывается через API: заголовок и права — как в исходной миграции.
select is((select prosecdef from pg_proc where oid = 'public.whoami()'::regprocedure), true,
  'whoami() по-прежнему security definer');
select is((select proconfig from pg_proc where oid = 'public.whoami()'::regprocedure), array['search_path=""'],
  'у whoami() по-прежнему пустой search_path');
select ok(has_function_privilege('authenticated', 'public.whoami()', 'execute'),
  'whoami() может вызвать authenticated');
select ok(not has_function_privilege('anon', 'public.whoami()', 'execute'),
  'whoami() не может вызвать anon');
select ok(
  (select p.proacl is not null
     and not exists (select 1 from aclexplode(p.proacl) a
                     where a.grantee = 0 and a.privilege_type = 'EXECUTE')
   from pg_proc p where p.oid = 'public.whoami()'::regprocedure),
  'у whoami() нет права на выполнение для public');

-- ---------------------------------------------------------------------------------------------
-- Выдуманные данные: Founder с привязанным входом — единственный
-- ---------------------------------------------------------------------------------------------

insert into auth.users (id, email) values ('a6000000-0000-4000-8000-000000000001', 'founder@t.example');
insert into public.person (id, display_name, country_code, timezone) values
  ('b6000000-0000-4000-8000-000000000001', 'Коды Основатель', 'RU', 'Europe/Moscow');
insert into public.person_contact (person_id, email, user_id) values
  ('b6000000-0000-4000-8000-000000000001', 'founder@t.example', 'a6000000-0000-4000-8000-000000000001');
insert into public.cell (id, name) values ('c6000000-0000-4000-8000-000000000001', 'Коды Альфа');
insert into public.role_assignment (id, person_id, role_key, cell_id, valid_from) values
  ('d6000000-0000-4000-8000-000000000001', 'b6000000-0000-4000-8000-000000000001', 'founder', null, '2026-01-01'),
  ('d6000000-0000-4000-8000-000000000002', 'b6000000-0000-4000-8000-000000000001', 'artist',
    'c6000000-0000-4000-8000-000000000001', '2026-01-01');

-- Founder-ы из файла сидов убираем, чтобы проверка «последнего Founder» шла на данных теста.
delete from public.role_assignment
where role_key = 'founder' and person_id <> 'b6000000-0000-4000-8000-000000000001';
set constraints all immediate;

-- ---------------------------------------------------------------------------------------------
-- Ошибки базы: код, пояснение, значения
-- ---------------------------------------------------------------------------------------------

create table t.outcome as
select v.key, t.err(v.stmt) as e
from (values
  ('timezone_unknown',
   $$insert into public.person (display_name, country_code, timezone) values ('Коды Марс', 'RU', 'Mars/Olympus')$$),
  ('last_founder',
   $$update public.role_assignment set valid_to = '2099-12-31' where id = 'd6000000-0000-4000-8000-000000000001'$$),
  ('change_log_append_only',
   $$truncate public.change_log$$),
  ('status_category_fixed',
   $$update public.status set category = 'done' where category = 'queue'$$),
  ('last_status_in_category',
   $$update public.status set is_archived = true where category = 'done'$$)
) as v (key, stmt);

set constraints all deferred;

select is(
  (select array_agg(key || ' ' || (e ->> 'code') || ' ' || (e ->> 'message') order by key) from t.outcome),
  array[
    'change_log_append_only 42501 change_log_append_only',
    'last_founder 23514 last_founder',
    'last_status_in_category 23514 last_status_in_category',
    'status_category_fixed 23514 status_category_fixed',
    'timezone_unknown 22023 timezone_unknown'],
  'каждая ошибка базы отдаёт в message свой код, SQLSTATE прежний');

select is((select e ->> 'hint' from t.outcome where key = 'timezone_unknown')::jsonb,
  '{"timezone": "Mars/Olympus"}'::jsonb, 'timezone_unknown: в hint передан пояс');
select is((select e ->> 'hint' from t.outcome where key = 'last_status_in_category')::jsonb,
  '{"category": "done"}'::jsonb, 'last_status_in_category: в hint передана категория');
select is((select e ->> 'hint' from t.outcome where key = 'last_founder'), null,
  'last_founder: подставляемых значений нет, hint пуст');
select is((select e ->> 'hint' from t.outcome where key = 'change_log_append_only'), null,
  'change_log_append_only: подставляемых значений нет, hint пуст');
select is((select e ->> 'hint' from t.outcome where key = 'status_category_fixed'), null,
  'status_category_fixed: подставляемых значений нет, hint пуст');

select is((select e ->> 'detail' from t.outcome where key = 'timezone_unknown'),
  'Time zone Mars/Olympus is not known to the database', 'timezone_unknown: пояснение по-английски');
select is((select e ->> 'detail' from t.outcome where key = 'last_status_in_category'),
  'Category done must keep at least one active status', 'last_status_in_category: пояснение по-английски');
select ok((select e ->> 'detail' from t.outcome where key = 'last_founder') ~ '^MOP must keep',
  'last_founder: пояснение по-английски');
select ok((select e ->> 'detail' from t.outcome where key = 'change_log_append_only') ~ '^The change log is append-only',
  'change_log_append_only: пояснение по-английски');
select ok((select e ->> 'detail' from t.outcome where key = 'status_category_fixed') ~ '^A status category cannot be changed',
  'status_category_fixed: пояснение по-английски');
select is(
  (select count(*)::int from t.outcome
   where (e ->> 'message') ~ '[Ѐ-ӿ]' or (e ->> 'detail') ~ '[Ѐ-ӿ]'
      or coalesce(e ->> 'hint', '') ~ '[Ѐ-ӿ]'),
  0, 'в ошибках базы нет кириллицы');
select is(
  (select count(*)::int from t.outcome where (e ->> 'message') !~ '^[a-z][a-z0-9]*(_[a-z0-9]+)*$'),
  0, 'коды ошибок — нижний регистр, snake_case');

-- Ошибки откатились вместе с попытками: данные не тронуты.
select ok(
  (select count(*) from public.status where category = 'queue') > 0
  and (select count(*) from public.status where category = 'done' and not is_archived) > 0
  and exists (select 1 from public.role_assignment
              where id = 'd6000000-0000-4000-8000-000000000001' and valid_to is null)
  and not exists (select 1 from public.person where display_name = 'Коды Марс'),
  'отклонённые попытки ничего не изменили');

-- ---------------------------------------------------------------------------------------------
-- «Кто я» отдаёт английское название роли
-- ---------------------------------------------------------------------------------------------

-- В вебе «кто я» показывает все действующие роли, включая роль художника.
select t.login('a6000000-0000-4000-8000-000000000001');
select is(
  (select array_agg((r ->> 'role_key') || ':' || (r ->> 'role_name') order by r ->> 'role_key')
   from jsonb_array_elements(public.whoami() -> 'roles') r),
  array['artist:Artist', 'founder:Founder'],
  'whoami() отдаёт названия ролей по-английски');
select is(
  (select array_agg(distinct k order by k)
   from jsonb_array_elements(public.whoami() -> 'roles') r, jsonb_object_keys(r) k),
  array['cell_id', 'cell_name', 'role_key', 'role_name', 'valid_from', 'valid_to'],
  'после переименования столбца whoami() отдаёт у ролей прежние ключи, включая role_name');
reset role;

select * from finish();
rollback;
