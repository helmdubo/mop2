-- Проверка, что supabase/seed.sql можно загружать повторно после правок Founder на сайте.
-- Запускается шагом задачи «Тесты базы» на GitHub (.github/workflows/ci.yml) из корня репозитория:
--   psql <локальная база> -X -v ON_ERROR_STOP=1 -f tools/seed/seed-rerun.check.sql
-- Работает только с локальной базой задачи: меняет выдуманные данные и не откатывает их.
--
-- Что случилось в mop-test 2026-11-27: Founder на сайте удалил у тестового человека роль, которая
-- ещё не началась, и назначил ему новую. Повторная загрузка seed.sql попыталась вернуть удалённую
-- роль, нарушила правило «не больше одной ячейки в каждый момент» и остановила всю задачу.

\set ON_ERROR_STOP 1

-- Первая загрузка (или повторная, если локальная база уже с данными).
\i supabase/seed.sql

-- То же, что Founder сделал на сайте.
delete from public.role_assignment where id = '30000000-0000-4000-8000-000000000009';
insert into public.role_assignment (person_id, role_key, cell_id, valid_from)
values ('10000000-0000-4000-8000-000000000009', 'artist', '20000000-0000-4000-8000-000000000001', current_date);

-- Ещё одна правка с сайта: роль закрыта датой окончания.
update public.role_assignment set valid_to = current_date
where id = '30000000-0000-4000-8000-000000000008';

-- Повторная загрузка должна пройти без ошибок.
\i supabase/seed.sql

do $$
begin
  if exists (select 1 from public.role_assignment where id = '30000000-0000-4000-8000-000000000009') then
    raise exception 'seed.sql вернул роль, которую удалили на сайте';
  end if;
  if (select count(*) from public.role_assignment
      where person_id = '10000000-0000-4000-8000-000000000009') <> 1 then
    raise exception 'после повторной загрузки у человека должна остаться одна роль, назначенная на сайте';
  end if;
  if (select valid_to from public.role_assignment
      where id = '30000000-0000-4000-8000-000000000008') is distinct from current_date then
    raise exception 'seed.sql изменил роль, которую закрыли на сайте';
  end if;
  -- Из десяти ролей файла на месте девять: все, кроме удалённой.
  if (select count(*) from public.role_assignment
      where id::text like '30000000-0000-4000-8000-0000000000__') <> 9 then
    raise exception 'после повторной загрузки ролей из seed.sql должно быть девять, а не %',
      (select count(*) from public.role_assignment
       where id::text like '30000000-0000-4000-8000-0000000000__');
  end if;
end
$$;

select 'seed.sql: повторная загрузка после правок на сайте прошла' as result;
