-- Шаг 2, часть B: статус объекта со стадиями идёт за самой отстающей стадией (решение Founder
-- 2026-11-27: «когда все подстадии закрепляются на какой-то стадии, то родительская идёт вслед за
-- ними»; «если хоть одна карточка вернулась на прошлый этап, то и родительская должна переместиться
-- на этот этап»). Пример: ref/blockout — Done, lod00 — In Progress, lods/cls — New → объект в New.
--
-- До этой миграции (20261127100100_cards.sql) объект был «в работе», как только начата хоть одна
-- стадия. Теперь выведенная категория — категория самой отстающей стадии не в архиве:
-- хоть одна в очереди — Очередь; все начаты, хоть одна в работе — Работа; все на ревью или готовы —
-- Ревью; все готовы — Готово. Остальное прежнее: совпала с категорией собственного статуса объекта —
-- показывается его статус, иначе первый статус выведенной категории; у карточки без стадий (или
-- когда все стадии в архиве) — собственный статус. О карточке, которую человек не видит, — null.
--
-- Подпись, тип ответа и права те же: веб и бот читают поле так же до и после миграции.

create or replace function public.effective_status_id(c public.card)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  with self as (
    select x.id, x.status_id, s.category
    from public.card x
    join public.status s on s.id = x.status_id
    where x.id = c.id and private.card_visible(x.id)
  ),
  stages as (
    select case s.category when 'queue' then 0 when 'work' then 1 when 'review' then 2 else 3 end as rank
    from public.card ch
    join public.status s on s.id = ch.status_id
    where ch.parent_id = c.id and not ch.is_archived
  ),
  derived as (
    select case (select min(rank) from stages)
      when 0 then 'queue'
      when 1 then 'work'
      when 2 then 'review'
      when 3 then 'done'
    end as category
  )
  select case
    when d.category is null or d.category = self.category then self.status_id
    else (
      select s.id from public.status s
      where s.category = d.category
      order by s.is_archived, s.position, s.id
      limit 1
    )
  end
  from self
  cross join derived d
$$;

-- create or replace сохраняет права, но повторяем их явно, как в 20261127100100_cards.sql.
revoke all on function public.effective_status_id(public.card) from public, anon;
grant execute on function public.effective_status_id(public.card) to authenticated;
