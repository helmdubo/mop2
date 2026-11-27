-- Шаг 2, часть C, подготовка: постоянные карточки проекта для времени вне задачи.
--
-- Решения — docs/decisions/step2-time.md. Коротко:
--   * Постоянная карточка (card.is_standing) — дейли, ревью, ретро, митинг, обучение, простой: на неё
--     записывает время любой сотрудник. Отметка явная, а не выводится из типа: одно назначение на
--     «Daily» не должно закрыть её для всех, а любая внутренняя задача без ответственного — открыть.
--   * Постоянной бывает только карточка верхнего уровня вида task, тип которой не delivery; у неё нет
--     ответственного и участников. Это проверяют триггеры и при прямом запросе к таблице.
--   * Ставит и снимает отметку функция public.card_set_standing: только веб, только с галочкой
--     create_cards. Подпись card_create не меняется: на ней уже строится веб.
--   * Новый тип карточки Idle (простой) — внутренняя работа студии.

alter table public.card add column is_standing boolean not null default false;

comment on column public.card.is_standing is
  'Standing card of the project (daily, review, retro, meeting, training, idle): any staff member logs time on it.';

create index card_standing_idx on public.card (project_id) where is_standing;

-- Простой: часы на карточку Idle с причиной в комментарии (бриф, «Discord: художник»).
insert into public.card_type (name, kind, work_class) values ('Idle', 'task', 'internal')
on conflict do nothing;

-- ---------------------------------------------------------------------------------------------
-- Проверки
-- ---------------------------------------------------------------------------------------------

create function private.raise_standing_card_invalid()
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  raise exception 'standing_card_invalid'
    using errcode = '23514',
          detail = 'A standing card is a top-level task card of a non-delivery type, with no responsible person and no members';
end
$$;

-- Постоянная карточка: верхний уровень, вид task, вид работы не delivery, без ответственного и участников.
create function private.check_standing_card()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.is_standing and (
    new.parent_id is not null
    or new.assignee_id is not null
    or not exists (
      select 1 from public.card_type ct
      where ct.id = new.card_type_id and ct.kind = 'task' and ct.work_class <> 'delivery'
    )
    or exists (select 1 from public.card_member m where m.card_id = new.id)
  ) then
    perform private.raise_standing_card_invalid();
  end if;
  return new;
end
$$;

create trigger card_check_standing
before insert or update of is_standing, parent_id, assignee_id, card_type_id on public.card
for each row execute function private.check_standing_card();

-- Участника на постоянную карточку не добавить: на ней пишет время любой сотрудник.
create function private.check_member_not_standing()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.card c where c.id = new.card_id and c.is_standing) then
    perform private.raise_standing_card_invalid();
  end if;
  return new;
end
$$;

create trigger card_member_not_standing
before insert or update of card_id on public.card_member
for each row execute function private.check_member_not_standing();

-- ---------------------------------------------------------------------------------------------
-- Действие: поставить и снять отметку (только веб, галочка create_cards)
-- ---------------------------------------------------------------------------------------------

create function public.card_set_standing(p_card_id uuid, p_standing boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_card public.card;
begin
  perform private.require_web();
  v_card := private.card_for_action(p_card_id);
  if not private.can('create_cards') then
    perform private.deny();
  end if;
  perform private.require_not_archived(v_card);
  update public.card set is_standing = coalesce(p_standing, false)
  where id = v_card.id and is_standing is distinct from coalesce(p_standing, false);
end
$$;

revoke all on function private.raise_standing_card_invalid() from public;
revoke all on function private.check_standing_card() from public;
revoke all on function private.check_member_not_standing() from public;
revoke all on function public.card_set_standing(uuid, boolean) from public, anon;
grant execute on function public.card_set_standing(uuid, boolean) to authenticated;
