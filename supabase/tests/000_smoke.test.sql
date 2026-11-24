-- Дымовой тест: доказывает, что конвейер тестов базы работает
-- (локальная база поднялась, миграции применились, pgTAP запускается).
-- Таблиц не трогает. Запуск: npx supabase test db (нужен Docker; в CI — задача db).
begin;

create extension if not exists pgtap with schema extensions;

select plan(3);

select ok(true, 'pgTAP запускается');
select is(current_setting('server_version_num')::int / 10000, 17, 'Postgres 17, как в тестовом проекте');
select has_schema('public', 'схема public на месте');

select * from finish();
rollback;
