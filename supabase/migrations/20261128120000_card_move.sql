-- Шаг 2, часть B: перетаскивание карточек на доске и «начать карточку за ответственного».
--
-- Решения Founder 2026-11-27 и 2026-11-28 (бриф редакции 177):
--   * «Карточку на доске перетаскивают мышью в другой столбец: это то же действие, что на самой
--     карточке, с теми же правами. Карточка объекта со стадиями не перетаскивается».
--   * «„Взять в работу“ делает ответственный; за него карточку могут начать PM проекта, лид её
--     ячейки, Team Lead и Founder». Пример, на который он ответил «Карточка переезжает»: на стадии
--     lod00 ответственная — художница Вера; PM тянет карточку из New в In Progress. В истории
--     записан тот, кто передвинул. Про Team Lead и Founder — ответ 2026-11-28 «Да, тоже могут».
--
-- Что меняется:
--   * card_take (подпись прежняя): кроме ответственного, карточку начинают лид её ячейки, PM её
--     проекта, Team Lead и Founder (последние двое — любую карточку), только в вебе. Через бота за
--     ответственного не начать: отказ web_only (у Team Lead и Founder через бота ролей нет вовсе).
--     PM другого проекта и лид другой ячейки — нет. У карточки должен быть ответственный
--     (card_no_assignee), и он должен сегодня состоять в её ячейке (assignee_not_in_cell).
--   * card_move — одна точка входа для перетаскивания, только веб. Сама решает, какое это действие:
--     та же категория — правила card_set_status; из очереди в работу — «взять в работу», в статус
--     столбца, куда бросили; из работы в очередь — «вернуть в очередь», тоже в статус столбца;
--     в ревью, в «Готово» и из них — отказ card_move_review_only (эти переходы делают действия
--     ревью и приёмки, часть D).
--   * card_requeue — «вернуть в очередь» (решение Founder 2026-11-28 на примере «PM по ошибке
--     перетащил карточку Веры в In Progress и тянет обратно в New» — «Да, может»): те же люди, что
--     начинают карточку, в тех же каналах. Ответственный не нужен, «On hold» не мешает, часы
--     остаются на карточке. Не из работы — card_not_in_work.
--   * card_set_status не меняется: внутри категории статус меняют ответственный (до ревью) и лид
--     ячейки; PM проекта, Team Lead и Founder — нет (вопрос к Founder открыт).
--   * История: триггер private.record_status_change пишет в status_change того, кто сделал запрос
--     (private.current_person_id()), а не ответственного.

-- ---------------------------------------------------------------------------------------------
-- Помощники
-- ---------------------------------------------------------------------------------------------

-- PM ли текущий человек этого проекта: у него действует роль PM, и Founder поставил его на проект.
create function private.is_project_pm(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_role('pm') and exists (
    select 1 from public.project p
    where p.id = p_project_id and p.pm_person_id = private.current_person_id()
  )
$$;

-- Может ли текущий человек начать карточку: 'ok', 'web_only' или 'denied'.
--   ответственный (private.works_on_card) — в любом канале;
--   лид ячейки карточки, PM её проекта, Team Lead и Founder — за ответственного, только в вебе
--   (Team Lead и Founder через бота ролей не имеют); у лида и PM через бота роли
--   действуют (bot_allowed), поэтому канал проверяется здесь явно, галочки via_bot это право не
--   касаются — оно зашито.
create function private.start_right(p_card public.card)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when private.works_on_card(p_card) then 'ok'
    when not (
      private.is_cell_lead_of(p_card.cell_id)
      or private.is_project_pm(p_card.project_id)
      -- Team Lead и Founder — любую карточку (ответ Founder 2026-11-28: «Да, тоже могут»).
      or private.has_role('team_lead')
      or private.is_founder()
    ) then 'denied'
    when private.request_via() = 'web' then 'ok'
    else 'web_only'
  end
$$;

-- Отказ по ответу private.start_right.
create function private.require_start_right(p_card public.card)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_right text := private.start_right(p_card);
begin
  if v_right = 'web_only' then
    raise exception 'web_only'
      using errcode = '42501',
            detail = 'This action is available on the web only, not through Discord';
  elsif v_right <> 'ok' then
    perform private.deny();
  end if;
end
$$;

-- Начать карточку: из очереди в статус работы p_status_id. Проверки по порядку: право, архив,
-- объект со стадиями, «On hold», карточка в очереди, есть ответственный, он сегодня в её ячейке.
create function private.start_card(p_card public.card, p_status_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.require_start_right(p_card);
  perform private.require_not_archived(p_card);
  if private.card_has_stages(p_card.id) then
    raise exception 'card_is_shell'
      using errcode = '23514',
            detail = 'The status of an object with stages follows its stages and is not set by hand';
  end if;
  if p_card.is_on_hold then
    raise exception 'card_on_hold'
      using errcode = '23514',
            detail = 'The card is on hold';
  end if;
  if (select s.category from public.status s where s.id = p_card.status_id) <> 'queue' then
    raise exception 'card_not_in_queue'
      using errcode = '23514',
            detail = 'Only a card that has not been started can be taken into work';
  end if;
  if p_card.assignee_id is null then
    raise exception 'card_no_assignee'
      using errcode = '23514',
            detail = 'The card has no responsible person: assign one first';
  end if;
  if p_card.cell_id is null or not (
    private.person_has_active_role(p_card.assignee_id, 'artist', p_card.cell_id)
    or private.person_has_active_role(p_card.assignee_id, 'cell_lead', p_card.cell_id)
  ) then
    raise exception 'assignee_not_in_cell'
      using errcode = '23514',
            detail = 'The responsible person must be an artist or the lead of the card cell today';
  end if;
  update public.card set status_id = p_status_id where id = p_card.id;
end
$$;

-- Вернуть в очередь: из работы в статус очереди p_status_id. Право — как у «начать». Ответственный
-- не нужен, «On hold» не мешает: ошибочное начало можно отменить всегда; записанные часы остаются
-- на карточке. Проверки по порядку: право, архив, объект со стадиями, карточка в работе.
create function private.requeue_card(p_card public.card, p_status_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.require_start_right(p_card);
  perform private.require_not_archived(p_card);
  if private.card_has_stages(p_card.id) then
    raise exception 'card_is_shell'
      using errcode = '23514',
            detail = 'The status of an object with stages follows its stages and is not set by hand';
  end if;
  if (select s.category from public.status s where s.id = p_card.status_id) <> 'work' then
    raise exception 'card_not_in_work'
      using errcode = '23514',
            detail = 'Only a card in work can be returned to the queue';
  end if;
  update public.card set status_id = p_status_id where id = p_card.id;
end
$$;

-- Вернуть в очередь (решение Founder 2026-11-28, бриф редакции 178): те же люди, что начинают
-- карточку; в первый статус очереди.
create function public.card_requeue(p_card_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.requeue_card(private.card_for_action(p_card_id), private.first_status('queue'));
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Взять в работу (подпись прежняя): ответственный — в любом канале, лид ячейки, PM проекта,
-- Team Lead и Founder — в вебе. В первый статус работы.
-- ---------------------------------------------------------------------------------------------

create or replace function public.card_take(p_card_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.start_card(private.card_for_action(p_card_id), private.first_status('work'));
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Перетаскивание на доске: одна точка входа, только веб
-- ---------------------------------------------------------------------------------------------

-- Порядок проверок: веб, карточка видна, не в архиве, не объект со стадиями, статус есть и не в
-- архиве; тот же статус — ничего не делается; затем по паре категорий «откуда — куда».
create function public.card_move(p_card_id uuid, p_status_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_card public.card;
  v_from text;
  v_to public.status;
begin
  perform private.require_web();
  v_card := private.card_for_action(p_card_id);
  perform private.require_not_archived(v_card);
  if private.card_has_stages(v_card.id) then
    raise exception 'card_is_shell'
      using errcode = '23514',
            detail = 'The status of an object with stages follows its stages and is not set by hand';
  end if;
  select * into v_to from public.status s where s.id = p_status_id;
  if v_to.id is null then
    raise exception 'card_wrong_category'
      using errcode = '23514',
            detail = 'A status can only change within its category; moving between categories is done by actions';
  end if;
  if v_to.is_archived then
    raise exception 'status_archived'
      using errcode = '23514',
            detail = 'The chosen status is archived';
  end if;
  if v_to.id = v_card.status_id then
    return;
  end if;
  select s.category into v_from from public.status s where s.id = v_card.status_id;

  if v_from = v_to.category then
    -- Внутри категории — то же действие, что на карточке, с теми же правами.
    perform public.card_set_status(v_card.id, v_to.id);
  elsif v_from in ('review', 'done') or v_to.category in ('review', 'done') then
    raise exception 'card_move_review_only'
      using errcode = '23514',
            detail = 'Moving into or out of review and done is done by review actions, which are not built yet';
  elsif v_from = 'queue' and v_to.category = 'work' then
    perform private.start_card(v_card, v_to.id);
  else
    -- Остаётся из работы в очередь.
    perform private.requeue_card(v_card, v_to.id);
  end if;
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Права на функции
-- ---------------------------------------------------------------------------------------------

revoke all on function private.is_project_pm(uuid) from public;
revoke all on function private.start_right(public.card) from public;
revoke all on function private.require_start_right(public.card) from public;
revoke all on function private.start_card(public.card, uuid) from public;
revoke all on function private.requeue_card(public.card, uuid) from public;
revoke all on function public.card_requeue(uuid) from public, anon;
grant execute on function public.card_requeue(uuid) to authenticated;

-- create or replace сохраняет права, но повторяем их явно, как в 20261127100100_cards.sql.
revoke all on function public.card_take(uuid) from public, anon;
grant execute on function public.card_take(uuid) to authenticated;
revoke all on function public.card_move(uuid, uuid) from public, anon;
grant execute on function public.card_move(uuid, uuid) to authenticated;
