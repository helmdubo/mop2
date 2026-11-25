-- Шаг 1 «Ядро», часть 3: справочники работы — проекты и темы, статусы, типы карточек, пайплайны.
--
-- Кто меняет (решение Founder 2026-11-25): действие включается галочкой в матрице прав.
--   * manage_projects   — проекты и темы;
--   * edit_dictionaries — статусы, типы карточек, пайплайны и их стадии.
-- Стартово оба действия включены у Founder, PM и Team Lead. Читает любой с действующей ролью.
-- Справочники не удаляются, а убираются в архив: на них будут ссылаться карточки. Исключение —
-- стадия в шаблоне пайплайна: её можно убрать из шаблона, уже созданные карточки это не затронет.

-- ---------------------------------------------------------------------------------------------
-- Проекты и темы
-- ---------------------------------------------------------------------------------------------

-- Проект: клиентский или внутренний. Клиент и ставки появятся на шаге 4 «Инвойсы».
create table public.project (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 200),
  kind text not null check (kind in ('client', 'internal')),
  is_archived boolean not null default false,
  created_at timestamptz not null default now()
);

create unique index project_name_key on public.project (lower(name));

-- Тема (lane): тематическая группа объектов внутри проекта.
create table public.lane (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.project (id),
  name text not null check (length(btrim(name)) between 1 and 200),
  position integer not null default 0,
  is_archived boolean not null default false,
  created_at timestamptz not null default now()
);

create unique index lane_project_name_key on public.lane (project_id, lower(name));

-- ---------------------------------------------------------------------------------------------
-- Статусы
-- ---------------------------------------------------------------------------------------------

-- Статус — столбец доски. Категория зашита и после создания статуса не меняется:
-- на категориях стоят расчёты.
create table public.status (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 100),
  category text not null check (category in ('queue', 'work', 'review', 'done')),
  position integer not null default 0,
  is_archived boolean not null default false,
  created_at timestamptz not null default now()
);

create unique index status_name_key on public.status (lower(name));

create function private.forbid_status_category_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.category <> old.category then
    raise exception 'Категорию статуса изменить нельзя: заведите новый статус в нужной категории'
      using errcode = '23514';
  end if;
  return new;
end
$$;

create trigger status_category_fixed
before update of category on public.status
for each row execute function private.forbid_status_category_change();

-- В каждой категории остаётся хотя бы один статус не в архиве.
create function private.check_status_categories()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_missing text;
begin
  select c.category into v_missing
  from (values ('queue'), ('work'), ('review'), ('done')) as c (category)
  where not exists (
    select 1 from public.status s where s.category = c.category and not s.is_archived
  )
  limit 1;
  if v_missing is not null then
    raise exception 'В категории % должен остаться хотя бы один статус', v_missing using errcode = '23514';
  end if;
  return null;
end
$$;

create constraint trigger status_category_not_empty
after update of is_archived on public.status
deferrable initially deferred
for each row
when (new.is_archived and not old.is_archived)
execute function private.check_status_categories();

-- ---------------------------------------------------------------------------------------------
-- Типы карточек и пайплайны
-- ---------------------------------------------------------------------------------------------

-- Тип карточки.
--   kind: object — объект (оболочка пайплайна), stage — стадия пайплайна, task — отдельная задача.
--   work_class (решение Founder 2026-11-25): delivery — работа для клиента, клиент её оплачивает;
--     project_overhead — накладные проекта (созвоны, ревью, дейли, адаптация); internal — внутренняя
--     работа студии (1x1, митинги, обучение вне проекта, настройка среды). Накладные и внутренняя
--     работа клиенту не выставляются, но оплачиваются студией сотруднику.
--   is_billable выводится из work_class: в инвойс идут только часы delivery.
create table public.card_type (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 100),
  kind text not null check (kind in ('object', 'stage', 'task')),
  work_class text not null check (work_class in ('delivery', 'project_overhead', 'internal')),
  is_billable boolean generated always as (work_class = 'delivery') stored,
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  unique (id, kind)
);

create unique index card_type_name_key on public.card_type (lower(name));

-- Пайплайн — шаблон: тип объекта-оболочки и упорядоченный набор стадий.
create table public.pipeline (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 100),
  object_card_type_id uuid not null,
  object_kind text not null default 'object' check (object_kind = 'object'),
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  foreign key (object_card_type_id, object_kind) references public.card_type (id, kind)
);

create unique index pipeline_name_key on public.pipeline (lower(name));

-- Стадия в шаблоне пайплайна. is_default = false — стадия «по необходимости»: при создании
-- объекта она предлагается, но заранее не отмечена.
create table public.pipeline_stage (
  pipeline_id uuid not null references public.pipeline (id),
  card_type_id uuid not null,
  stage_kind text not null default 'stage' check (stage_kind = 'stage'),
  position integer not null,
  is_default boolean not null default true,
  primary key (pipeline_id, card_type_id),
  foreign key (card_type_id, stage_kind) references public.card_type (id, kind)
);

revoke all on function private.forbid_status_category_change() from public;
revoke all on function private.check_status_categories() from public;

-- ---------------------------------------------------------------------------------------------
-- Стартовое наполнение (бриф «Что настраивается», docs/kaiten-reference.md, решения Founder)
-- ---------------------------------------------------------------------------------------------

insert into public.status (name, category, position) values
  ('New', 'queue', 10),
  ('In Progress', 'work', 20),
  ('In Review', 'review', 30),
  ('Done', 'done', 40);

insert into public.card_type (name, kind, work_class) values
  -- Объекты
  ('MP asset', 'object', 'delivery'),
  ('Unique asset', 'object', 'delivery'),
  -- Стадии пайплайнов (названия из Kaiten)
  ('ref/blockout', 'stage', 'delivery'),
  ('lod00', 'stage', 'delivery'),
  ('set dressing', 'stage', 'delivery'),
  ('lods/cls', 'stage', 'delivery'),
  ('Destr', 'stage', 'delivery'),
  ('Dmg', 'stage', 'delivery'),
  ('Atlas', 'stage', 'delivery'),
  ('misc', 'stage', 'delivery'),
  ('Texture/Materials', 'stage', 'delivery'),
  ('HP', 'stage', 'delivery'),
  ('LP', 'stage', 'delivery'),
  ('Bake', 'stage', 'delivery'),
  -- Отдельная задача для клиента
  ('Task', 'task', 'delivery'),
  -- Накладные проекта
  ('Внутренний фидбэк', 'task', 'project_overhead'),
  ('Ревью', 'task', 'project_overhead'),
  ('Ретро', 'task', 'project_overhead'),
  ('Дейли', 'task', 'project_overhead'),
  ('Адаптация', 'task', 'project_overhead'),
  ('CDK/Editor', 'task', 'project_overhead'),
  -- Внутренняя работа студии
  ('1x1', 'task', 'internal'),
  ('Тимбилдинг', 'task', 'internal'),
  ('Студийный митинг', 'task', 'internal'),
  ('Обучение', 'task', 'internal'),
  ('Настройка среды', 'task', 'internal');

insert into public.pipeline (name, object_card_type_id)
select 'Midpoly asset', id from public.card_type where name = 'MP asset';
insert into public.pipeline (name, object_card_type_id)
select 'Unique asset', id from public.card_type where name = 'Unique asset';

insert into public.pipeline_stage (pipeline_id, card_type_id, position, is_default)
select p.id, ct.id, s.position, s.is_default
from (values
  ('Midpoly asset', 'ref/blockout', 10, true),
  ('Midpoly asset', 'lod00', 20, true),
  ('Midpoly asset', 'set dressing', 30, true),
  ('Midpoly asset', 'lods/cls', 40, true),
  ('Midpoly asset', 'Destr', 50, true),
  ('Midpoly asset', 'misc', 60, true),
  ('Midpoly asset', 'Dmg', 70, false),
  ('Midpoly asset', 'Atlas', 80, false),
  ('Unique asset', 'ref/blockout', 10, false),
  ('Unique asset', 'HP', 20, false),
  ('Unique asset', 'LP', 30, false),
  ('Unique asset', 'lod00', 40, true),
  ('Unique asset', 'Bake', 50, false),
  ('Unique asset', 'Texture/Materials', 60, true),
  ('Unique asset', 'lods/cls', 70, true),
  ('Unique asset', 'Destr', 80, true),
  ('Unique asset', 'Dmg', 90, true),
  ('Unique asset', 'misc', 100, true)
) as s (pipeline_name, stage_name, position, is_default)
join public.pipeline p on p.name = s.pipeline_name
join public.card_type ct on ct.name = s.stage_name;

-- ---------------------------------------------------------------------------------------------
-- Права доступа
-- ---------------------------------------------------------------------------------------------

alter table public.project enable row level security;
alter table public.lane enable row level security;
alter table public.status enable row level security;
alter table public.card_type enable row level security;
alter table public.pipeline enable row level security;
alter table public.pipeline_stage enable row level security;

revoke all on public.project, public.lane, public.status, public.card_type, public.pipeline,
  public.pipeline_stage
  from anon, authenticated;

grant select, insert on public.project, public.lane to authenticated;
grant update (name, kind, is_archived) on public.project to authenticated;
grant update (name, position, is_archived) on public.lane to authenticated;
grant select, insert on public.status to authenticated;
grant update (name, position, is_archived) on public.status to authenticated;
grant select, insert on public.card_type to authenticated;
grant update (name, kind, work_class, is_archived) on public.card_type to authenticated;
grant select, insert on public.pipeline to authenticated;
grant update (name, object_card_type_id, is_archived) on public.pipeline to authenticated;
grant select, insert, delete on public.pipeline_stage to authenticated;
grant update (position, is_default) on public.pipeline_stage to authenticated;

create policy project_select on public.project for select to authenticated using ((select private.is_staff()));
create policy project_insert on public.project for insert to authenticated
  with check ((select private.can('manage_projects')));
create policy project_update on public.project for update to authenticated
  using ((select private.can('manage_projects'))) with check ((select private.can('manage_projects')));

create policy lane_select on public.lane for select to authenticated using ((select private.is_staff()));
create policy lane_insert on public.lane for insert to authenticated
  with check ((select private.can('manage_projects')));
create policy lane_update on public.lane for update to authenticated
  using ((select private.can('manage_projects'))) with check ((select private.can('manage_projects')));

create policy status_select on public.status for select to authenticated using ((select private.is_staff()));
create policy status_insert on public.status for insert to authenticated
  with check ((select private.can('edit_dictionaries')));
create policy status_update on public.status for update to authenticated
  using ((select private.can('edit_dictionaries'))) with check ((select private.can('edit_dictionaries')));

create policy card_type_select on public.card_type for select to authenticated using ((select private.is_staff()));
create policy card_type_insert on public.card_type for insert to authenticated
  with check ((select private.can('edit_dictionaries')));
create policy card_type_update on public.card_type for update to authenticated
  using ((select private.can('edit_dictionaries'))) with check ((select private.can('edit_dictionaries')));

create policy pipeline_select on public.pipeline for select to authenticated using ((select private.is_staff()));
create policy pipeline_insert on public.pipeline for insert to authenticated
  with check ((select private.can('edit_dictionaries')));
create policy pipeline_update on public.pipeline for update to authenticated
  using ((select private.can('edit_dictionaries'))) with check ((select private.can('edit_dictionaries')));

create policy pipeline_stage_select on public.pipeline_stage for select to authenticated
  using ((select private.is_staff()));
create policy pipeline_stage_insert on public.pipeline_stage for insert to authenticated
  with check ((select private.can('edit_dictionaries')));
create policy pipeline_stage_update on public.pipeline_stage for update to authenticated
  using ((select private.can('edit_dictionaries'))) with check ((select private.can('edit_dictionaries')));
create policy pipeline_stage_delete on public.pipeline_stage for delete to authenticated
  using ((select private.can('edit_dictionaries')));

-- ---------------------------------------------------------------------------------------------
-- Журнал изменений
-- ---------------------------------------------------------------------------------------------

create trigger project_log after insert or update or delete on public.project
  for each row execute function private.log_change();
create trigger lane_log after insert or update or delete on public.lane
  for each row execute function private.log_change();
create trigger status_log after insert or update or delete on public.status
  for each row execute function private.log_change();
create trigger card_type_log after insert or update or delete on public.card_type
  for each row execute function private.log_change();
create trigger pipeline_log after insert or update or delete on public.pipeline
  for each row execute function private.log_change();
create trigger pipeline_stage_log after insert or update or delete on public.pipeline_stage
  for each row execute function private.log_change('pipeline_id', 'card_type_id');
