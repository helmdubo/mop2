-- Шаг 2, часть B: карточки (объекты и стадии), статусы через действия, «On hold», архив,
-- проверяющий, PM проекта и очередь заданий для бота Discord (тред объекта).
--
-- Решения — docs/decisions/step2-cards.md. Коротко:
--   * Дерево: проект → тема → объект (карточка без родителя) → стадия (карточка с родителем).
--     Глубина — два уровня; стадия может быть без оболочки. Проверяет триггер дерева.
--   * Карточку меняют только функции этой миграции: прав на запись в таблицу нет ни у кого.
--     Статус между категориями переводят только действия; каждая смена пишется в status_change.
--   * Видимость зашита: художник — свои карточки и объект над своей стадией; Cell Lead — карточки
--     своей ячейки, карточки, где он проверяющий, и объекты над ними; исполнитель и наблюдатель
--     (card_member) — эту карточку и объект над ней; Team Lead, PM, Founder — всё.
--   * Проверяющий: пустой reviewer_id — «лид ячейки карточки на сегодня»; хранится только замена
--     (лид другой ячейки). Кто проверяющий сейчас — private.card_reviewer_id().
--   * Действия матрицы прав (галочки Founder): create_cards, distribute_cards, assign_cards —
--     только веб; hold_cards, archive_cards — и через бота. Права Cell Lead в своей ячейке и права
--     ответственного зашиты.
--   * Через бота работают только действия из брифа для Discord: взять в работу, сменить статус
--     внутри категории, «On hold», архив. Остальное — только веб (web_only), какой бы ни была роль.
--   * Бот сам (не от имени человека) берёт задания из bot_job и сообщает результат — только узкими
--     функциями, которые вызывает лишь учётная запись бота (bot_only).

-- ---------------------------------------------------------------------------------------------
-- Новые действия в матрице прав
-- ---------------------------------------------------------------------------------------------

insert into public.permission (key, name, description, position, via_bot) values
  ('create_cards',     'Create cards',     'Create objects and stages in any cell, rename cards and move them between lanes', 30, false),
  ('distribute_cards', 'Distribute cards', 'Move cards between cells', 40, false),
  ('assign_cards',     'Assign cards',     'Set the responsible person, the reviewer, executors and watchers on any card', 50, false),
  ('hold_cards',       'Put cards on hold', 'Put any card on hold and take it off hold', 60, true),
  ('archive_cards',    'Archive cards',    'Archive any card and restore it', 70, true);

-- Стартовые галочки. Founder их меняет сам. Cell Lead в своей ячейке без галочек заводит и правит
-- карточки, назначает людей, ставит «On hold» и убирает в архив; распределять по ячейкам — только с галочкой.
-- assign_cards: PM и Founder (решение Founder 2026-11-27: ответственного назначают лид ячейки, PM и Founder).
insert into public.role_permission (role_key, permission_key, enabled)
select r.key, p.key,
  case p.key
    when 'create_cards' then r.key in ('founder', 'pm', 'team_lead')
    when 'distribute_cards' then r.key in ('founder', 'pm', 'team_lead')
    when 'assign_cards' then r.key in ('founder', 'pm')
    when 'hold_cards' then r.key = 'pm'
    when 'archive_cards' then r.key = 'pm'
  end
from public.role r
cross join public.permission p
where p.key in ('create_cards', 'distribute_cards', 'assign_cards', 'hold_cards', 'archive_cards');

-- ---------------------------------------------------------------------------------------------
-- PM проекта
-- ---------------------------------------------------------------------------------------------

-- Ставит только Founder (функция public.project_set_pm). Вставка в project раньше была разрешена
-- по всей таблице, а такое право покрывает и новые столбцы: PM с галочкой «проекты» завёл бы
-- проект с собой в PM. Поэтому вставка теперь по столбцам — те же, что были, кроме pm_person_id.
alter table public.project add column pm_person_id uuid references public.person (id);

revoke insert on public.project from authenticated;
grant insert (id, name, kind, is_archived, created_at) on public.project to authenticated;

-- Для ссылки карточки на тему вместе с проектом.
alter table public.lane add constraint lane_id_project_key unique (id, project_id);

-- ---------------------------------------------------------------------------------------------
-- Карточка
-- ---------------------------------------------------------------------------------------------

create table public.card (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.project (id),
  lane_id uuid not null,
  parent_id uuid references public.card (id),
  card_type_id uuid not null references public.card_type (id),
  pipeline_id uuid references public.pipeline (id),
  name text not null check (length(btrim(name)) between 1 and 200),
  cell_id uuid references public.cell (id),
  assignee_id uuid references public.person (id),
  -- Только замена проверяющего. Пусто — проверяющий лид ячейки карточки на сегодня.
  reviewer_id uuid references public.person (id),
  status_id uuid not null references public.status (id),
  is_on_hold boolean not null default false,
  is_archived boolean not null default false,
  discord_guild_id text check (discord_guild_id is null or discord_guild_id ~ '^[0-9]{17,20}$'),
  discord_thread_id text unique check (discord_thread_id is null or discord_thread_id ~ '^[0-9]{17,20}$'),
  created_at timestamptz not null default now(),
  created_by uuid references public.person (id),
  foreign key (lane_id, project_id) references public.lane (id, project_id),
  -- Пайплайн бывает только у объекта; у стадии его нет.
  check (parent_id is null or pipeline_id is null),
  check ((discord_guild_id is null) = (discord_thread_id is null))
);

create index card_parent_idx on public.card (parent_id);
create index card_lane_idx on public.card (lane_id);
create index card_cell_idx on public.card (cell_id);
create index card_assignee_idx on public.card (assignee_id);
create index card_reviewer_idx on public.card (reviewer_id);
create index card_status_idx on public.card (status_id);
create index card_type_idx on public.card (card_type_id);

-- Смена статуса: пишется автоматически при создании карточки и при каждой смене. Только дописывается.
create table public.status_change (
  id bigint generated always as identity primary key,
  card_id uuid not null references public.card (id),
  from_status_id uuid references public.status (id),
  to_status_id uuid not null references public.status (id),
  actor_person_id uuid references public.person (id),
  via text not null check (via in ('web', 'bot', 'system')),
  at timestamptz not null default now()
);

create index status_change_card_idx on public.status_change (card_id, at);

-- Постановка и снятие «On hold». Причина обязательна при постановке. Только дописывается.
create table public.on_hold_change (
  id bigint generated always as identity primary key,
  card_id uuid not null references public.card (id),
  is_on_hold boolean not null,
  reason text check (reason is null or length(btrim(reason)) between 1 and 500),
  actor_person_id uuid references public.person (id),
  via text not null check (via in ('web', 'bot', 'system')),
  at timestamptz not null default now(),
  check (not is_on_hold or reason is not null)
);

create index on_hold_change_card_idx on public.on_hold_change (card_id, at);

-- Очередь заданий для бота: создать тред объекта, опубликовать сообщение (появится в части D).
-- Бот берёт задание на время (taken_until): если он упал, задание вернётся в очередь.
create table public.bot_job (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('create_thread', 'post_message')),
  card_id uuid not null references public.card (id),
  payload jsonb not null default '{}'::jsonb,
  state text not null default 'pending' check (state in ('pending', 'taken', 'done', 'failed')),
  attempts integer not null default 0,
  taken_until timestamptz,
  lease_token uuid,
  result jsonb,
  error text check (error is null or length(error) <= 2000),
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

create index bot_job_queue_idx on public.bot_job (id) where state in ('pending', 'taken');
-- У карточки не больше одного живого задания «создать тред».
create unique index bot_job_one_thread_key on public.bot_job (card_id)
  where kind = 'create_thread' and state <> 'failed';

-- Участники карточки кроме ответственного (решение Founder 2026-11-27): исполнители (executor) —
-- тоже работают над карточкой и пишут в неё часы; наблюдатели (watcher, «как в Jira») — следят.
-- Ответственный остаётся один (assignee_id), проверяющий — один (reviewer_id). У ответственного
-- строки участника на этой карточке нет. В части B участник карточку только видит.
create table public.card_member (
  card_id uuid not null references public.card (id),
  person_id uuid not null references public.person (id),
  kind text not null check (kind in ('executor', 'watcher')),
  added_by uuid references public.person (id),
  added_at timestamptz not null default now(),
  primary key (card_id, person_id)
);

create index card_member_person_idx on public.card_member (person_id);

-- ---------------------------------------------------------------------------------------------
-- Кто есть кто для карточек
-- ---------------------------------------------------------------------------------------------

-- Действует ли сегодня (по его часовому поясу) у человека роль; для ролей ячейки — в этой ячейке.
create function private.person_has_active_role(p_person_id uuid, p_role_key text, p_cell_id uuid default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.role_assignment ra
    join public.person p on p.id = ra.person_id
    where ra.person_id = p_person_id
      and ra.role_key = p_role_key
      and (p_cell_id is null or ra.cell_id = p_cell_id)
      and p.status = 'employee'
      and ra.valid_from <= (now() at time zone p.timezone)::date
      and (ra.valid_to is null or ra.valid_to >= (now() at time zone p.timezone)::date)
  )
$$;

-- Лид ячейки на сегодня (по его часовому поясу). В ячейке не больше одного лида на дату.
create function private.cell_lead_of(p_cell_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select ra.person_id
  from public.role_assignment ra
  join public.person p on p.id = ra.person_id
  where ra.role_key = 'cell_lead'
    and ra.cell_id = p_cell_id
    and p.status = 'employee'
    and ra.valid_from <= (now() at time zone p.timezone)::date
    and (ra.valid_to is null or ra.valid_to >= (now() at time zone p.timezone)::date)
  order by ra.valid_from desc
  limit 1
$$;

-- Кто проверяющий карточки сейчас: замена, если она есть, иначе лид ячейки карточки на сегодня.
-- Единственное место, где это решается: видимость, веб и (позже) ревью берут ответ отсюда.
create function private.card_reviewer_id(p_card_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(c.reviewer_id, private.cell_lead_of(c.cell_id))
  from public.card c
  where c.id = p_card_id
$$;

-- Видит ли текущий человек все карточки (Team Lead, PM, Founder; через бота — только PM).
create function private.sees_all_cards()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from private.active_roles() a where a.role_key in ('team_lead', 'pm', 'founder')
  )
$$;

-- Лид ли текущий человек этой ячейки сегодня.
create function private.is_cell_lead_of(p_cell_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_cell_id is not null and exists (
    select 1 from private.active_roles() a where a.role_key = 'cell_lead' and a.cell_id = p_cell_id
  )
$$;

-- Состоит ли текущий человек сегодня в ячейке (художником или лидом). Ответственный видит и ведёт
-- карточку, только пока он в её ячейке: перешёл в другую ячейку — права сменились сами.
create function private.is_member_of_cell(p_cell_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_cell_id is not null and exists (
    select 1 from private.active_roles() a
    where a.role_key in ('artist', 'cell_lead') and a.cell_id = p_cell_id
  )
$$;

-- Видит ли текущий человек карточку. Карточку видно, если она «своя», или если это объект,
-- у которого «своя» хотя бы одна стадия (художник видит объект над своей стадией, но не соседние
-- стадии). «Своя»: он ответственный и сегодня состоит в её ячейке; он исполнитель или наблюдатель
-- (строка card_member) с любой действующей ролью; он лид её ячейки; он её проверяющий и у него
-- действует роль Cell Lead. Функция с security definer: политика на card не может сама читать
-- card (рекурсия).
create function private.card_visible(p_card_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_staff() and (
    private.sees_all_cards()
    or exists (
      select 1
      from public.card c
      where (c.id = p_card_id or c.parent_id = p_card_id)
        and (
          (c.assignee_id = private.current_person_id() and private.is_member_of_cell(c.cell_id))
          or exists (
            select 1 from public.card_member m
            where m.card_id = c.id and m.person_id = private.current_person_id()
          )
          or private.is_cell_lead_of(c.cell_id)
          or (private.has_role('cell_lead') and private.card_reviewer_id(c.id) = private.current_person_id())
        )
    )
  )
$$;

-- Может ли текущий человек работать с карточкой как исполнитель: взять в работу, менять статус до
-- ревью. Сейчас это только ответственный, пока он состоит в ячейке карточки. Разрешить и исполнителям (вопрос к Founder открыт) —
-- правка одной этой функции, без изменения схемы.
create function private.works_on_card(p_card public.card)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_card.assignee_id is not null
    and p_card.assignee_id = private.current_person_id()
    and private.is_member_of_cell(p_card.cell_id)
$$;

-- Может ли текущий человек назначать людей на карточку (ответственного, замену проверяющего,
-- исполнителей, наблюдателей): лид её ячейки (в том числе себя) или галочка assign_cards.
create function private.can_assign_on(p_card public.card)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_cell_lead_of(p_card.cell_id) or private.can('assign_cards')
$$;

-- Вычисляемые поля для API: /card?select=*,current_reviewer_id,effective_status_id,is_on_board
-- Их можно вызвать и как /rpc/<имя> со строкой, собранной самим вызывающим, поэтому каждое берёт из
-- строки только id, читает карточку из базы и отвечает только о карточке, которую человек видит:
-- о невидимой и несуществующей ответ одинаковый — null.

-- Проверяющий сейчас (с учётом лида ячейки по умолчанию).
create function public.current_reviewer_id(c public.card)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case when private.card_visible(c.id) then private.card_reviewer_id(c.id) end
$$;

-- На доске ли карточка: она сама и её объект не в архиве (объект в архиве уносит стадии с доски).
create function public.is_on_board(c public.card)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not x.is_archived and not coalesce(p.is_archived, false)
  from public.card x
  left join public.card p on p.id = x.parent_id
  where x.id = c.id and private.card_visible(x.id)
$$;

-- Статус для показа. У объекта со стадиями он выводится из стадий (не в архиве) и вручную не
-- ставится: все стадии в «Готово» — Готово; все в «Ревью» или «Готово» — Ревью; хоть одна начата —
-- Работа; иначе Очередь. Если своя категория объекта совпадает с выведенной, остаётся его статус,
-- иначе — первый статус выведенной категории. У карточки без стадий — её собственный статус.
create function public.effective_status_id(c public.card)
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
    select case
      when not exists (select 1 from stages) then null
      when (select min(rank) from stages) = 3 then 'done'
      when (select min(rank) from stages) >= 2 then 'review'
      when (select max(rank) from stages) >= 1 then 'work'
      else 'queue'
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

-- ---------------------------------------------------------------------------------------------
-- Проверки и история
-- ---------------------------------------------------------------------------------------------

-- Дерево: стадия висит только на объекте верхнего уровня и берёт его проект и тему; ребёнок —
-- всегда тип-стадия; пайплайн — только у объекта, и тип объекта совпадает с оболочкой пайплайна.
create function private.check_card_tree()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text;
  v_parent public.card;
  v_parent_kind text;
begin
  select ct.kind into v_kind from public.card_type ct where ct.id = new.card_type_id;

  if new.parent_id is not null then
    select * into v_parent from public.card c where c.id = new.parent_id;
    select ct.kind into v_parent_kind from public.card_type ct where ct.id = v_parent.card_type_id;
    if v_parent.id is null or v_parent.parent_id is not null or v_parent_kind <> 'object'
       or new.parent_id = new.id then
      raise exception 'card_parent_invalid'
        using errcode = '23514',
              detail = 'A stage hangs only on a top-level object card: the tree is two levels deep';
    end if;
    if v_kind <> 'stage' then
      raise exception 'card_type_kind_mismatch'
        using errcode = '23514',
              detail = 'The card type does not fit here: an object takes an object type, a child card a stage type';
    end if;
    new.project_id := v_parent.project_id;
    new.lane_id := v_parent.lane_id;
  end if;

  if new.pipeline_id is not null and (v_kind <> 'object' or not exists (
    select 1 from public.pipeline p where p.id = new.pipeline_id and p.object_card_type_id = new.card_type_id
  )) then
    raise exception 'card_type_kind_mismatch'
      using errcode = '23514',
            detail = 'The card type does not fit here: an object takes an object type, a child card a stage type';
  end if;

  -- Карточка, у которой есть стадии, остаётся объектом.
  if tg_op = 'UPDATE' and v_kind <> 'object'
     and exists (select 1 from public.card ch where ch.parent_id = new.id) then
    raise exception 'card_type_kind_mismatch'
      using errcode = '23514',
            detail = 'The card type does not fit here: an object takes an object type, a child card a stage type';
  end if;
  return new;
end
$$;

create trigger card_check_tree
before insert or update of parent_id, card_type_id, pipeline_id, project_id, lane_id on public.card
for each row execute function private.check_card_tree();

-- Каждая смена статуса — строка истории: кто, когда, через что, из какого в какой.
create function private.record_status_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.status_id is not distinct from old.status_id then
    return null;
  end if;
  insert into public.status_change (card_id, from_status_id, to_status_id, actor_person_id, via)
  values (
    new.id,
    case when tg_op = 'UPDATE' then old.status_id end,
    new.status_id,
    private.current_person_id(),
    coalesce(private.request_via(), 'system')
  );
  return null;
end
$$;

create trigger card_status_history
after insert or update of status_id on public.card
for each row execute function private.record_status_change();

-- Для объекта верхнего уровня и для стадии без оболочки бот создаёт тред на форуме.
-- У стадии объекта треда нет (она живёт в треде объекта), у задачи (созвон, дейли) — тоже.
create function private.enqueue_thread_job()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.parent_id is null
     and exists (select 1 from public.card_type ct where ct.id = new.card_type_id and ct.kind in ('object', 'stage')) then
    insert into public.bot_job (kind, card_id) values ('create_thread', new.id);
  end if;
  return null;
end
$$;

create trigger card_enqueue_thread
after insert on public.card
for each row execute function private.enqueue_thread_job();

-- История статусов и «On hold» только дописывается.
create function private.forbid_history_edit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'history_append_only'
    using errcode = '42501',
          detail = 'Card history is append-only: entries cannot be changed or deleted';
end
$$;

create trigger status_change_no_update
before update or delete on public.status_change
for each row execute function private.forbid_history_edit();
create trigger status_change_no_truncate
before truncate on public.status_change
for each statement execute function private.forbid_history_edit();
create trigger on_hold_change_no_update
before update or delete on public.on_hold_change
for each row execute function private.forbid_history_edit();
create trigger on_hold_change_no_truncate
before truncate on public.on_hold_change
for each statement execute function private.forbid_history_edit();

-- Шаг 1, правило для типов карточек: вид и вид работы не меняются, когда карточки этого типа уже
-- есть (в том числе в архиве) — иначе задним числом поменялась бы оплачиваемость.
create function private.forbid_card_type_change_in_use()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (new.kind is distinct from old.kind or new.work_class is distinct from old.work_class)
     and exists (select 1 from public.card c where c.card_type_id = old.id) then
    raise exception 'card_type_in_use'
      using errcode = '23514',
            detail = 'Cards of this type exist: its kind and work class cannot change';
  end if;
  return new;
end
$$;

create trigger card_type_fixed_in_use
before update of kind, work_class on public.card_type
for each row execute function private.forbid_card_type_change_in_use();

-- Шаг 1, правило для статусов: статус, на котором стоят карточки (в том числе в архиве), не уходит в архив.
create function private.forbid_status_archive_in_use()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.is_archived and not old.is_archived
     and exists (select 1 from public.card c where c.status_id = old.id) then
    raise exception 'status_in_use'
      using errcode = '23514',
            detail = 'Cards still hold this status: move them first';
  end if;
  return new;
end
$$;

create trigger status_archive_in_use
before update of is_archived on public.status
for each row execute function private.forbid_status_archive_in_use();

-- ---------------------------------------------------------------------------------------------
-- Общие проверки действий
-- ---------------------------------------------------------------------------------------------

-- Действие только из веба: через учётную запись бота отказ, какой бы ни была роль.
create function private.require_web()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if private.request_via() is distinct from 'web' then
    raise exception 'web_only'
      using errcode = '42501',
            detail = 'This action is available on the web only, not through Discord';
  end if;
end
$$;

create function private.deny()
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  raise exception 'action_denied'
    using errcode = '42501',
          detail = 'The current person may not do this action';
end
$$;

-- Карточка для действия: блокирует строку; невидимая и несуществующая одинаково «не найдена».
create function private.card_for_action(p_card_id uuid)
returns public.card
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_card public.card;
begin
  select * into v_card from public.card c where c.id = p_card_id for update;
  if v_card.id is null or not private.card_visible(p_card_id) then
    raise exception 'card_not_found'
      using errcode = 'P0002',
            detail = 'No such card, or the current person cannot see it';
  end if;
  return v_card;
end
$$;

create function private.require_not_archived(p_card public.card)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- Стадия объекта в архиве ушла с доски вместе с ним: с ней тоже ничего не делают.
  if p_card.is_archived
     or exists (select 1 from public.card p where p.id = p_card.parent_id and p.is_archived) then
    raise exception 'card_archived'
      using errcode = '23514',
            detail = 'The card is archived: restore it first';
  end if;
end
$$;

-- Название карточки: от 1 до 200 знаков после обрезки пробелов.
create function private.check_card_name(p_name text)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_name is null or length(btrim(p_name)) not between 1 and 200 then
    raise exception 'card_name_invalid'
      using errcode = '23514',
            detail = 'A card name is 1 to 200 characters';
  end if;
end
$$;

-- Причина у «On hold»: не длиннее 500 знаков.
create function private.check_hold_reason_length(p_reason text)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_reason is not null and length(btrim(p_reason)) > 500 then
    raise exception 'on_hold_reason_too_long'
      using errcode = '23514',
            detail = 'An on-hold reason is at most 500 characters';
  end if;
end
$$;

-- Ссылка на запись справочника в архиве (тема, проект, пайплайн, тип, ячейка) — отказ.
create function private.require_active_reference(p_is_archived boolean)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_is_archived then
    raise exception 'reference_archived'
      using errcode = '23514',
            detail = 'The chosen lane, project, pipeline, card type or cell is archived';
  end if;
end
$$;

-- Стартовый статус карточки — первый статус очереди; «взять в работу» — первый статус работы.
create function private.first_status(p_category text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select s.id from public.status s
  where s.category = p_category and not s.is_archived
  order by s.position, s.id
  limit 1
$$;

-- Есть ли у карточки стадии (не в архиве): такая оболочка своим статусом не управляет.
create function private.card_has_stages(p_card_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.card ch where ch.parent_id = p_card_id and not ch.is_archived)
$$;

-- Может ли текущий человек заводить и править карточки этой ячейки.
create function private.can_edit_cards_in(p_cell_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.can('create_cards') or private.is_cell_lead_of(p_cell_id)
$$;

-- Вставка стадии под объектом (права проверяет вызывающая функция).
create function private.insert_stage(p_parent public.card, p_card_type_id uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_type public.card_type;
  v_id uuid;
begin
  select * into v_type from public.card_type ct where ct.id = p_card_type_id;
  if v_type.id is null or v_type.kind <> 'stage' then
    raise exception 'card_type_kind_mismatch'
      using errcode = '23514',
            detail = 'The card type does not fit here: an object takes an object type, a child card a stage type';
  end if;
  perform private.require_active_reference(v_type.is_archived);
  insert into public.card (project_id, lane_id, parent_id, card_type_id, name, cell_id, status_id, created_by)
  values (p_parent.project_id, p_parent.lane_id, p_parent.id, v_type.id, v_type.name, p_parent.cell_id,
    private.first_status('queue'), private.current_person_id())
  returning id into v_id;
  return v_id;
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Действия: завести и править (только веб)
-- ---------------------------------------------------------------------------------------------

-- Завести карточку верхнего уровня. С пайплайном — объект его типа, и стадии создаются тем же
-- действием: p_stage_type_ids = null — стадии пайплайна, отмеченные по умолчанию; массив — ровно
-- эти (пустой — без стадий). Без пайплайна — карточка указанного типа (объект, стадия без оболочки
-- или задача). Кто: галочка create_cards или Cell Lead, если карточка заводится в его ячейку.
create function public.card_create(
  p_lane_id uuid,
  p_name text,
  p_card_type_id uuid default null,
  p_pipeline_id uuid default null,
  p_cell_id uuid default null,
  p_stage_type_ids uuid[] default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_lane public.lane;
  v_project public.project;
  v_pipeline public.pipeline;
  v_type public.card_type;
  v_cell public.cell;
  v_card public.card;
  v_stage uuid;
begin
  perform private.require_web();
  if not private.can_edit_cards_in(p_cell_id) then
    perform private.deny();
  end if;

  select * into v_lane from public.lane l where l.id = p_lane_id;
  if v_lane.id is null then
    raise exception 'reference_archived'
      using errcode = '23514',
            detail = 'The chosen lane, project, pipeline, card type or cell is archived';
  end if;
  select * into v_project from public.project p where p.id = v_lane.project_id;
  perform private.require_active_reference(v_lane.is_archived or v_project.is_archived);

  if p_pipeline_id is not null then
    select * into v_pipeline from public.pipeline p where p.id = p_pipeline_id;
    if v_pipeline.id is null or (p_card_type_id is not null and p_card_type_id <> v_pipeline.object_card_type_id) then
      raise exception 'card_type_kind_mismatch'
        using errcode = '23514',
              detail = 'The card type does not fit here: an object takes an object type, a child card a stage type';
    end if;
    perform private.require_active_reference(v_pipeline.is_archived);
    select * into v_type from public.card_type ct where ct.id = v_pipeline.object_card_type_id;
  else
    select * into v_type from public.card_type ct where ct.id = p_card_type_id;
    if v_type.id is null then
      raise exception 'card_type_kind_mismatch'
        using errcode = '23514',
              detail = 'The card type does not fit here: an object takes an object type, a child card a stage type';
    end if;
  end if;
  perform private.require_active_reference(v_type.is_archived);

  if p_cell_id is not null then
    select * into v_cell from public.cell c where c.id = p_cell_id;
    if v_cell.id is null then
      raise exception 'reference_archived'
        using errcode = '23514',
              detail = 'The chosen lane, project, pipeline, card type or cell is archived';
    end if;
    perform private.require_active_reference(v_cell.is_archived);
  end if;

  perform private.check_card_name(p_name);

  if v_type.kind <> 'object' and coalesce(array_length(p_stage_type_ids, 1), 0) > 0 then
    raise exception 'card_parent_invalid'
      using errcode = '23514',
            detail = 'A stage hangs only on a top-level object card: the tree is two levels deep';
  end if;

  insert into public.card (project_id, lane_id, card_type_id, pipeline_id, name, cell_id, status_id, created_by)
  values (v_lane.project_id, v_lane.id, v_type.id, v_pipeline.id, btrim(p_name), p_cell_id,
    private.first_status('queue'), private.current_person_id())
  returning * into v_card;

  if p_stage_type_ids is null and v_pipeline.id is not null then
    for v_stage in
      select ps.card_type_id from public.pipeline_stage ps
      where ps.pipeline_id = v_pipeline.id and ps.is_default
      order by ps.position
    loop
      perform private.insert_stage(v_card, v_stage);
    end loop;
  elsif p_stage_type_ids is not null then
    -- Выбранные стадии — в порядке пайплайна, остальные — в порядке списка.
    for v_stage in
      select s.type_id
      from (
        select distinct on (u.type_id) u.type_id, u.ord
        from unnest(p_stage_type_ids) with ordinality as u (type_id, ord)
        order by u.type_id, u.ord
      ) s
      left join public.pipeline_stage ps on ps.pipeline_id = v_pipeline.id and ps.card_type_id = s.type_id
      order by ps.position nulls last, s.ord
    loop
      perform private.insert_stage(v_card, v_stage);
    end loop;
  end if;

  return v_card.id;
end
$$;

-- Добавить стадию к объекту. Кто: галочка create_cards или Cell Lead ячейки объекта.
create function public.card_add_stage(p_parent_id uuid, p_card_type_id uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_parent public.card;
begin
  perform private.require_web();
  v_parent := private.card_for_action(p_parent_id);
  if not private.can_edit_cards_in(v_parent.cell_id) then
    perform private.deny();
  end if;
  perform private.require_not_archived(v_parent);
  if v_parent.parent_id is not null
     or not exists (select 1 from public.card_type ct where ct.id = v_parent.card_type_id and ct.kind = 'object') then
    raise exception 'card_parent_invalid'
      using errcode = '23514',
            detail = 'A stage hangs only on a top-level object card: the tree is two levels deep';
  end if;
  return private.insert_stage(v_parent, p_card_type_id);
end
$$;

-- Переименовать карточку и (у карточки верхнего уровня) перенести в другую тему того же проекта;
-- стадии объекта переезжают вместе с ним. Пустое название или пустая тема — оставить как есть. Кто: галочка create_cards или Cell Lead ячейки карточки.
create function public.card_update(p_card_id uuid, p_name text, p_lane_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_card public.card;
  v_lane public.lane;
  v_name text;
  v_lane_id uuid;
begin
  perform private.require_web();
  v_card := private.card_for_action(p_card_id);
  if not private.can_edit_cards_in(v_card.cell_id) then
    perform private.deny();
  end if;
  perform private.require_not_archived(v_card);
  v_name := coalesce(p_name, v_card.name);
  perform private.check_card_name(v_name);
  v_lane_id := coalesce(p_lane_id, v_card.lane_id);

  if v_lane_id <> v_card.lane_id then
    if v_card.parent_id is not null then
      raise exception 'card_parent_invalid'
        using errcode = '23514',
              detail = 'A stage hangs only on a top-level object card: the tree is two levels deep';
    end if;
    select * into v_lane from public.lane l where l.id = v_lane_id;
    if v_lane.id is null then
      raise exception 'reference_archived'
        using errcode = '23514',
              detail = 'The chosen lane, project, pipeline, card type or cell is archived';
    end if;
    if v_lane.project_id <> v_card.project_id then
      raise exception 'lane_other_project'
        using errcode = '23514',
              detail = 'A card moves only between lanes of its own project';
    end if;
    perform private.require_active_reference(v_lane.is_archived);
  end if;

  update public.card set name = btrim(v_name), lane_id = v_lane_id where id = v_card.id;
  update public.card set lane_id = v_lane_id where parent_id = v_card.id and lane_id <> v_lane_id;
end
$$;

-- Распределить карточку в ячейку (пусто — убрать из ячейки). Ответственный, которого нет в новой
-- ячейке, снимается; замена проверяющего снимается — проверяющим становится лид новой ячейки.
-- Кто: галочка distribute_cards.
create function public.card_set_cell(p_card_id uuid, p_cell_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_card public.card;
  v_cell public.cell;
begin
  perform private.require_web();
  v_card := private.card_for_action(p_card_id);
  if not private.can('distribute_cards') then
    perform private.deny();
  end if;
  perform private.require_not_archived(v_card);
  if p_cell_id is not distinct from v_card.cell_id then
    return;
  end if;
  if p_cell_id is not null then
    select * into v_cell from public.cell c where c.id = p_cell_id;
    if v_cell.id is null then
      raise exception 'reference_archived'
        using errcode = '23514',
              detail = 'The chosen lane, project, pipeline, card type or cell is archived';
    end if;
    perform private.require_active_reference(v_cell.is_archived);
  end if;

  update public.card
  set cell_id = p_cell_id,
      reviewer_id = null,
      assignee_id = case
        when assignee_id is not null and p_cell_id is not null
          and (private.person_has_active_role(assignee_id, 'artist', p_cell_id)
            or private.person_has_active_role(assignee_id, 'cell_lead', p_cell_id))
        then assignee_id
      end
  where id = v_card.id;
end
$$;

-- Назначить ответственного (пусто — снять). Ответственный — человек с действующей ролью художника
-- или лида в ячейке карточки. Строка участника нового ответственного на этой карточке снимается
-- тем же действием. Кто: Cell Lead ячейки карточки (в том числе себя) или галочка assign_cards.
create function public.card_set_assignee(p_card_id uuid, p_person_id uuid)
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
  if not private.can_assign_on(v_card) then
    perform private.deny();
  end if;
  perform private.require_not_archived(v_card);
  if p_person_id is not null and not (
    v_card.cell_id is not null
    and (private.person_has_active_role(p_person_id, 'artist', v_card.cell_id)
      or private.person_has_active_role(p_person_id, 'cell_lead', v_card.cell_id))
  ) then
    raise exception 'assignee_not_in_cell'
      using errcode = '23514',
            detail = 'The responsible person must be an artist or the lead of the card cell today';
  end if;
  update public.card set assignee_id = p_person_id where id = v_card.id;
  if p_person_id is not null then
    delete from public.card_member m where m.card_id = v_card.id and m.person_id = p_person_id;
  end if;
end
$$;

-- Добавить исполнителя или наблюдателя (или сменить вид уже добавленного). Исполнитель — человек с
-- действующей ролью художника или лида в любой ячейке; наблюдатель — любой с действующей ролью.
-- Ответственный участником своей карточки не бывает. Кто: как для ответственного.
create function public.card_add_member(p_card_id uuid, p_person_id uuid, p_kind text)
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
  if not private.can_assign_on(v_card) then
    perform private.deny();
  end if;
  perform private.require_not_archived(v_card);
  if p_person_id is not null and p_person_id = v_card.assignee_id then
    raise exception 'member_is_assignee'
      using errcode = '23514',
            detail = 'The responsible person is not added as an executor or a watcher of the same card';
  end if;
  if p_kind is null or p_kind not in ('executor', 'watcher') or p_person_id is null
     or (p_kind = 'executor' and not (private.person_has_active_role(p_person_id, 'artist')
       or private.person_has_active_role(p_person_id, 'cell_lead')))
     or (p_kind = 'watcher' and not exists (
       select 1 from public.role r where private.person_has_active_role(p_person_id, r.key))) then
    raise exception 'member_role_invalid'
      using errcode = '23514',
            detail = 'An executor needs an active artist or Cell Lead role; a watcher needs any active role';
  end if;
  insert into public.card_member (card_id, person_id, kind, added_by)
  values (v_card.id, p_person_id, p_kind, private.current_person_id())
  on conflict (card_id, person_id) do update set kind = excluded.kind
  where public.card_member.kind is distinct from excluded.kind;
end
$$;

-- Убрать исполнителя или наблюдателя (если его нет — ничего не происходит). Кто: как для ответственного.
create function public.card_remove_member(p_card_id uuid, p_person_id uuid)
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
  if not private.can_assign_on(v_card) then
    perform private.deny();
  end if;
  delete from public.card_member m where m.card_id = v_card.id and m.person_id = p_person_id;
end
$$;

-- Заменить проверяющего (пусто или лид ячейки карточки — вернуть проверяющего по умолчанию).
-- Проверяющий — человек с действующей ролью Cell Lead. Кто: как для ответственного.
create function public.card_set_reviewer(p_card_id uuid, p_person_id uuid)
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
  if not private.can_assign_on(v_card) then
    perform private.deny();
  end if;
  perform private.require_not_archived(v_card);
  if p_person_id is not null and not private.person_has_active_role(p_person_id, 'cell_lead') then
    raise exception 'reviewer_not_cell_lead'
      using errcode = '23514',
            detail = 'Only a person with an active Cell Lead role can be a reviewer';
  end if;
  update public.card
  set reviewer_id = case
    when p_person_id is null or p_person_id = private.cell_lead_of(v_card.cell_id) then null
    else p_person_id
  end
  where id = v_card.id;
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Действия: статус, «On hold», архив (веб и бот)
-- ---------------------------------------------------------------------------------------------

-- Взять в работу: тот, кто работает с карточкой (private.works_on_card: сейчас ответственный), из очереди в первый статус работы. Не для оболочки со
-- стадиями, не для карточки с «On hold» и не для карточки в архиве.
create function public.card_take(p_card_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_card public.card;
begin
  v_card := private.card_for_action(p_card_id);
  if not private.works_on_card(v_card) then
    perform private.deny();
  end if;
  perform private.require_not_archived(v_card);
  if private.card_has_stages(v_card.id) then
    raise exception 'card_is_shell'
      using errcode = '23514',
            detail = 'The status of an object with stages follows its stages and is not set by hand';
  end if;
  if v_card.is_on_hold then
    raise exception 'card_on_hold'
      using errcode = '23514',
            detail = 'The card is on hold';
  end if;
  if (select s.category from public.status s where s.id = v_card.status_id) <> 'queue' then
    raise exception 'card_not_in_queue'
      using errcode = '23514',
            detail = 'Only a card that has not been started can be taken into work';
  end if;
  update public.card set status_id = private.first_status('work') where id = v_card.id;
end
$$;

-- Сменить статус внутри категории. Между категориями карточку переводят только действия.
-- Кто: тот, кто работает с карточкой (сейчас ответственный), — в очереди и в работе (до ревью); Cell Lead ячейки карточки — в любой категории.
create function public.card_set_status(p_card_id uuid, p_status_id uuid)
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
  v_card := private.card_for_action(p_card_id);
  select s.category into v_from from public.status s where s.id = v_card.status_id;
  if not (
    private.is_cell_lead_of(v_card.cell_id)
    or (private.works_on_card(v_card) and v_from in ('queue', 'work'))
  ) then
    perform private.deny();
  end if;
  perform private.require_not_archived(v_card);
  if private.card_has_stages(v_card.id) then
    raise exception 'card_is_shell'
      using errcode = '23514',
            detail = 'The status of an object with stages follows its stages and is not set by hand';
  end if;
  select * into v_to from public.status s where s.id = p_status_id;
  if v_to.id is null or v_to.category <> v_from then
    raise exception 'card_wrong_category'
      using errcode = '23514',
            detail = 'A status can only change within its category; moving between categories is done by actions';
  end if;
  if v_to.is_archived then
    raise exception 'status_archived'
      using errcode = '23514',
            detail = 'The chosen status is archived';
  end if;
  update public.card set status_id = v_to.id where id = v_card.id;
end
$$;

-- Поставить «On hold» с причиной. Кто: галочка hold_cards или Cell Lead ячейки карточки.
create function public.card_hold(p_card_id uuid, p_reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_card public.card;
begin
  v_card := private.card_for_action(p_card_id);
  if not (private.can('hold_cards') or private.is_cell_lead_of(v_card.cell_id)) then
    perform private.deny();
  end if;
  perform private.require_not_archived(v_card);
  if nullif(btrim(p_reason), '') is null then
    raise exception 'on_hold_reason_required'
      using errcode = '23514',
            detail = 'A reason is required to put a card on hold';
  end if;
  perform private.check_hold_reason_length(p_reason);
  if v_card.is_on_hold then
    raise exception 'card_on_hold'
      using errcode = '23514',
            detail = 'The card is on hold';
  end if;
  update public.card set is_on_hold = true where id = v_card.id;
  insert into public.on_hold_change (card_id, is_on_hold, reason, actor_person_id, via)
  values (v_card.id, true, btrim(p_reason), private.current_person_id(), coalesce(private.request_via(), 'system'));
end
$$;

-- Снять «On hold» (комментарий необязателен). Кто: как для постановки.
create function public.card_release(p_card_id uuid, p_reason text default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_card public.card;
begin
  v_card := private.card_for_action(p_card_id);
  if not (private.can('hold_cards') or private.is_cell_lead_of(v_card.cell_id)) then
    perform private.deny();
  end if;
  perform private.require_not_archived(v_card);
  if not v_card.is_on_hold then
    raise exception 'card_not_on_hold'
      using errcode = '23514',
            detail = 'The card is not on hold';
  end if;
  perform private.check_hold_reason_length(p_reason);
  update public.card set is_on_hold = false where id = v_card.id;
  insert into public.on_hold_change (card_id, is_on_hold, reason, actor_person_id, via)
  values (v_card.id, false, nullif(btrim(p_reason), ''), private.current_person_id(),
    coalesce(private.request_via(), 'system'));
end
$$;

-- Убрать в архив и вернуть. Карточка не удаляется; объект в архиве уносит свои стадии с доски
-- (is_on_board), а возвращаясь, возвращает их. Кто: галочка archive_cards или Cell Lead ячейки карточки.
create function private.set_card_archived(p_card_id uuid, p_archived boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_card public.card;
begin
  v_card := private.card_for_action(p_card_id);
  if not (private.can('archive_cards') or private.is_cell_lead_of(v_card.cell_id)) then
    perform private.deny();
  end if;
  update public.card set is_archived = p_archived where id = v_card.id and is_archived <> p_archived;
end
$$;

create function public.card_archive(p_card_id uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  select private.set_card_archived(p_card_id, true)
$$;

create function public.card_unarchive(p_card_id uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  select private.set_card_archived(p_card_id, false)
$$;

-- ---------------------------------------------------------------------------------------------
-- PM проекта (только Founder, только веб)
-- ---------------------------------------------------------------------------------------------

create function public.project_set_pm(p_project_id uuid, p_person_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.require_web();
  if not private.is_founder() then
    perform private.deny();
  end if;
  if not exists (select 1 from public.project p where p.id = p_project_id) then
    raise exception 'project_not_found'
      using errcode = 'P0002',
            detail = 'No such project';
  end if;
  if p_person_id is not null and not private.person_has_active_role(p_person_id, 'pm') then
    raise exception 'project_pm_not_pm'
      using errcode = '23514',
            detail = 'The project PM must have an active PM role';
  end if;
  update public.project set pm_person_id = p_person_id
  where id = p_project_id and pm_person_id is distinct from p_person_id;
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Бот: задания (вызывает только учётная запись бота, сама, не от имени человека).
-- Задание берётся с одноразовым ключом (lease_token) на 5 минут: отчитаться о нём можно только этим
-- ключом и только пока срок не истёк, поэтому после повторной выдачи старый отчёт не пройдёт.
-- Попытка засчитывается при выдаче; после пятой задание уходит в failed, вернуть его может Founder.
-- ---------------------------------------------------------------------------------------------

create function private.require_bot()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- Сам бот: учётная запись бота и ни одного человека за запросом (без заголовка с Discord).
  if private.request_via() is distinct from 'bot'
     or nullif(btrim(coalesce(
          nullif(current_setting('request.headers', true), '')::json ->> 'x-mop-discord-user-id', '')), '') is not null then
    raise exception 'bot_only'
      using errcode = '42501',
            detail = 'Only the Discord bot account itself, with no person behind the request, may call this function';
  end if;
end
$$;

-- Взять задания: свободные и те, срок которых истёк (бот упал, не ответив), если попытки не кончились.
-- Задание берётся на пять минут с новым ключом. В payload — всё, что нужно для работы: бот сам
-- карточки не читает.
create function public.bot_job_take(p_limit integer default 10)
returns table (job_id bigint, kind text, card_id uuid, attempts integer, lease_token uuid, payload jsonb)
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.require_bot();

  -- Просроченные задания, у которых кончились попытки, больше не выдаются.
  update public.bot_job j
  set state = 'failed', taken_until = null, lease_token = null, finished_at = now(),
      error = coalesce(j.error, 'The bot took the job and did not report back')
  where j.state = 'taken' and j.taken_until < now() and j.attempts >= 5;

  return query
  with picked as (
    select j.id
    from public.bot_job j
    where (j.state = 'pending' or (j.state = 'taken' and j.taken_until < now()))
      and j.attempts < 5
    order by j.id
    limit greatest(1, least(coalesce(p_limit, 10), 50))
    for update skip locked
  ),
  taken as (
    update public.bot_job j
    set state = 'taken', taken_until = now() + interval '5 minutes', attempts = j.attempts + 1,
        lease_token = gen_random_uuid()
    from picked
    where j.id = picked.id
    returning j.id, j.kind, j.card_id, j.attempts, j.lease_token, j.payload
  )
  select t.id, t.kind, t.card_id, t.attempts, t.lease_token,
    t.payload || jsonb_build_object(
      'card_name', c.name,
      'card_type', ct.name,
      'project_name', p.name,
      'lane_name', l.name,
      'discord_thread_id', c.discord_thread_id
    )
  from taken t
  join public.card c on c.id = t.card_id
  join public.card_type ct on ct.id = c.card_type_id
  join public.project p on p.id = c.project_id
  join public.lane l on l.id = c.lane_id
  order by t.id;
end
$$;

-- Задание, взятое этим ключом и пока не просроченное. Иначе — отказ (выполненное, проваленное и
-- чужое задание отчётом не перезаписать).
create function private.bot_job_for_report(p_job_id bigint, p_lease_token uuid)
returns public.bot_job
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_job public.bot_job;
begin
  select * into v_job from public.bot_job j where j.id = p_job_id for update;
  if v_job.id is null or v_job.state <> 'taken' then
    raise exception 'bot_job_not_found'
      using errcode = 'P0002',
            detail = 'No such job taken by the bot';
  end if;
  if p_lease_token is null or v_job.lease_token is distinct from p_lease_token or v_job.taken_until < now() then
    raise exception 'bot_job_lease_invalid'
      using errcode = '55000',
            detail = 'The job was not taken with this key, or the key has expired: take the job again';
  end if;
  return v_job;
end
$$;

-- Задание выполнено. Для create_thread в p_result обязательны guild_id и thread_id созданного треда:
-- они записываются в карточку (у карточки тред бывает только один).
create function public.bot_job_done(p_job_id bigint, p_lease_token uuid, p_result jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_job public.bot_job;
begin
  perform private.require_bot();
  v_job := private.bot_job_for_report(p_job_id, p_lease_token);
  if v_job.kind = 'create_thread' then
    if coalesce(p_result ->> 'guild_id', '') !~ '^[0-9]{17,20}$'
       or coalesce(p_result ->> 'thread_id', '') !~ '^[0-9]{17,20}$' then
      raise exception 'bot_job_result_invalid'
        using errcode = '22023',
              detail = 'A thread job is closed only with the guild_id and thread_id of the created thread';
    end if;
    if exists (select 1 from public.card c where c.id = v_job.card_id and c.discord_thread_id is not null) then
      raise exception 'thread_already_set'
        using errcode = '23514',
              detail = 'The card already has a Discord thread';
    end if;
    update public.card
    set discord_guild_id = p_result ->> 'guild_id', discord_thread_id = p_result ->> 'thread_id'
    where id = v_job.card_id;
  end if;
  update public.bot_job
  set state = 'done', result = p_result, taken_until = null, lease_token = null, finished_at = now()
  where id = v_job.id;
end
$$;

-- Задание не удалось: вернётся в очередь, после пятой попытки — failed.
create function public.bot_job_fail(p_job_id bigint, p_lease_token uuid, p_error text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_job public.bot_job;
begin
  perform private.require_bot();
  v_job := private.bot_job_for_report(p_job_id, p_lease_token);
  update public.bot_job
  set state = case when v_job.attempts >= 5 then 'failed' else 'pending' end,
      error = left(p_error, 2000),
      taken_until = null,
      lease_token = null,
      finished_at = case when v_job.attempts >= 5 then now() end
  where id = v_job.id;
end
$$;

-- Вернуть проваленное задание в очередь с новыми попытками (например, когда починили права бота
-- на форуме). Только Founder, только веб.
create function public.bot_job_retry(p_job_id bigint)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_job public.bot_job;
begin
  perform private.require_web();
  if not private.is_founder() then
    perform private.deny();
  end if;
  select * into v_job from public.bot_job j where j.id = p_job_id for update;
  if v_job.id is null then
    raise exception 'bot_job_not_found'
      using errcode = 'P0002',
            detail = 'No such job taken by the bot';
  end if;
  if v_job.state <> 'failed' then
    raise exception 'bot_job_not_failed'
      using errcode = '23514',
            detail = 'Only a failed job can be put back in the queue';
  end if;
  update public.bot_job
  set state = 'pending', attempts = 0, taken_until = null, lease_token = null, finished_at = null
  where id = v_job.id;
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Права на функции
-- ---------------------------------------------------------------------------------------------

revoke all on function private.person_has_active_role(uuid, text, uuid) from public;
revoke all on function private.cell_lead_of(uuid) from public;
revoke all on function private.card_reviewer_id(uuid) from public;
revoke all on function private.sees_all_cards() from public;
revoke all on function private.is_cell_lead_of(uuid) from public;
revoke all on function private.card_visible(uuid) from public;
revoke all on function private.check_card_tree() from public;
revoke all on function private.record_status_change() from public;
revoke all on function private.enqueue_thread_job() from public;
revoke all on function private.forbid_history_edit() from public;
revoke all on function private.forbid_card_type_change_in_use() from public;
revoke all on function private.forbid_status_archive_in_use() from public;
revoke all on function private.require_web() from public;
revoke all on function private.deny() from public;
revoke all on function private.card_for_action(uuid) from public;
revoke all on function private.require_not_archived(public.card) from public;
revoke all on function private.require_active_reference(boolean) from public;
revoke all on function private.first_status(text) from public;
revoke all on function private.card_has_stages(uuid) from public;
revoke all on function private.can_edit_cards_in(uuid) from public;
revoke all on function private.insert_stage(public.card, uuid) from public;
revoke all on function private.set_card_archived(uuid, boolean) from public;
revoke all on function private.require_bot() from public;
revoke all on function private.is_member_of_cell(uuid) from public;
revoke all on function private.check_card_name(text) from public;
revoke all on function private.check_hold_reason_length(text) from public;
revoke all on function private.bot_job_for_report(bigint, uuid) from public;
revoke all on function private.works_on_card(public.card) from public;
revoke all on function private.can_assign_on(public.card) from public;

-- Политики и вычисляемые поля вызывают эти помощники от имени вошедшего.
grant execute on function private.sees_all_cards() to authenticated, service_role;
grant execute on function private.card_visible(uuid) to authenticated, service_role;
grant execute on function private.card_reviewer_id(uuid) to authenticated, service_role;

revoke all on function public.current_reviewer_id(public.card) from public, anon;
revoke all on function public.is_on_board(public.card) from public, anon;
revoke all on function public.effective_status_id(public.card) from public, anon;
revoke all on function public.card_create(uuid, text, uuid, uuid, uuid, uuid[]) from public, anon;
revoke all on function public.card_add_stage(uuid, uuid) from public, anon;
revoke all on function public.card_update(uuid, text, uuid) from public, anon;
revoke all on function public.card_set_cell(uuid, uuid) from public, anon;
revoke all on function public.card_set_assignee(uuid, uuid) from public, anon;
revoke all on function public.card_set_reviewer(uuid, uuid) from public, anon;
revoke all on function public.card_add_member(uuid, uuid, text) from public, anon;
revoke all on function public.card_remove_member(uuid, uuid) from public, anon;
revoke all on function public.card_take(uuid) from public, anon;
revoke all on function public.card_set_status(uuid, uuid) from public, anon;
revoke all on function public.card_hold(uuid, text) from public, anon;
revoke all on function public.card_release(uuid, text) from public, anon;
revoke all on function public.card_archive(uuid) from public, anon;
revoke all on function public.card_unarchive(uuid) from public, anon;
revoke all on function public.project_set_pm(uuid, uuid) from public, anon;
revoke all on function public.bot_job_take(integer) from public, anon;
revoke all on function public.bot_job_done(bigint, uuid, jsonb) from public, anon;
revoke all on function public.bot_job_fail(bigint, uuid, text) from public, anon;
revoke all on function public.bot_job_retry(bigint) from public, anon;

grant execute on function public.current_reviewer_id(public.card) to authenticated;
grant execute on function public.is_on_board(public.card) to authenticated;
grant execute on function public.effective_status_id(public.card) to authenticated;
grant execute on function public.card_create(uuid, text, uuid, uuid, uuid, uuid[]) to authenticated;
grant execute on function public.card_add_stage(uuid, uuid) to authenticated;
grant execute on function public.card_update(uuid, text, uuid) to authenticated;
grant execute on function public.card_set_cell(uuid, uuid) to authenticated;
grant execute on function public.card_set_assignee(uuid, uuid) to authenticated;
grant execute on function public.card_set_reviewer(uuid, uuid) to authenticated;
grant execute on function public.card_add_member(uuid, uuid, text) to authenticated;
grant execute on function public.card_remove_member(uuid, uuid) to authenticated;
grant execute on function public.card_take(uuid) to authenticated;
grant execute on function public.card_set_status(uuid, uuid) to authenticated;
grant execute on function public.card_hold(uuid, text) to authenticated;
grant execute on function public.card_release(uuid, text) to authenticated;
grant execute on function public.card_archive(uuid) to authenticated;
grant execute on function public.card_unarchive(uuid) to authenticated;
grant execute on function public.project_set_pm(uuid, uuid) to authenticated;
grant execute on function public.bot_job_take(integer) to authenticated;
grant execute on function public.bot_job_done(bigint, uuid, jsonb) to authenticated;
grant execute on function public.bot_job_fail(bigint, uuid, text) to authenticated;
grant execute on function public.bot_job_retry(bigint) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Права доступа (RLS). Писать в эти таблицы напрямую не может никто: только функции выше.
-- ---------------------------------------------------------------------------------------------

alter table public.card enable row level security;
alter table public.status_change enable row level security;
alter table public.on_hold_change enable row level security;
alter table public.bot_job enable row level security;
alter table public.card_member enable row level security;

revoke all on public.card, public.status_change, public.on_hold_change, public.bot_job, public.card_member
  from anon, authenticated;

grant select on public.card, public.status_change, public.on_hold_change, public.bot_job, public.card_member
  to authenticated;

create policy card_select on public.card for select to authenticated
  using ((select private.sees_all_cards()) or private.card_visible(id));
create policy status_change_select on public.status_change for select to authenticated
  using ((select private.sees_all_cards()) or private.card_visible(card_id));
create policy on_hold_change_select on public.on_hold_change for select to authenticated
  using ((select private.sees_all_cards()) or private.card_visible(card_id));
create policy card_member_select on public.card_member for select to authenticated
  using ((select private.sees_all_cards()) or private.card_visible(card_id));
-- Очередь бота: читает Founder (разбор, если тред не появился).
create policy bot_job_select on public.bot_job for select to authenticated
  using ((select private.is_founder()));

-- ---------------------------------------------------------------------------------------------
-- Журнал изменений: карточка — таблица ядра (ячейка, ответственный, проверяющий, название, тема,
-- архив, тред) — и её участники. PM проекта журналирует уже подключённый триггер project_log.
-- ---------------------------------------------------------------------------------------------

create trigger card_log after insert or update or delete on public.card
  for each row execute function private.log_change();
create trigger card_member_log after insert or update or delete on public.card_member
  for each row execute function private.log_change('card_id', 'person_id');
