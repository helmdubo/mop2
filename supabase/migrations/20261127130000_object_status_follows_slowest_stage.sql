-- Шаг 2, часть B: объект со стадиями стоит в столбце своей самой отстающей стадии (решение Founder
-- 2026-11-27: «когда все подстадии закрепляются на какой-то стадии, то родительская идёт вслед за
-- ними»; «если хоть одна карточка вернулась на прошлый этап, то и родительская должна переместиться
-- на этот этап»). Пример: ref/blockout — Done, lod00 — In Progress, lods/cls — New → объект в New.
--
-- До этой миграции (20261127100100_cards.sql) статус выводился по категориям: объект был «в работе»,
-- как только начата хоть одна стадия, и внутри категории оставался в своём статусе. Теперь правило
-- по столбцам: выведенный статус объекта — статус его самой отстающей стадии не в архиве.
--
-- Порядок столбцов слева направо — тот же, что у доски в вебе (web/src/cards.ts, compareStatuses):
-- категория (queue, work, review, done), затем position, затем название побайтно (collate "C"),
-- затем id. Статусы в архиве справочника в этом порядке не выделяются, как и на доске.
--
-- Стадия в статусе, который убран в архив справочника: объект показывает этот статус как есть и
-- стоит там же, где стадия (доска показывает столбец статуса в архиве, пока на нём есть плитка).
--
-- Собственный статус объекта со стадиями не участвует. У объекта без стадий или со всеми стадиями
-- в архиве — собственный статус. О карточке, которую человек не видит, — null.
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
    select x.status_id
    from public.card x
    where x.id = c.id and private.card_visible(x.id)
  ),
  slowest as (
    select ch.status_id
    from public.card ch
    join public.status s on s.id = ch.status_id
    where ch.parent_id = c.id and not ch.is_archived
    order by
      case s.category when 'queue' then 0 when 'work' then 1 when 'review' then 2 else 3 end,
      s.position,
      s.name collate "C",
      s.id
    limit 1
  )
  select coalesce((select slowest.status_id from slowest), self.status_id)
  from self
$$;

-- create or replace сохраняет права, но повторяем их явно, как в 20261127100100_cards.sql.
revoke all on function public.effective_status_id(public.card) from public, anon;
grant execute on function public.effective_status_id(public.card) to authenticated;
