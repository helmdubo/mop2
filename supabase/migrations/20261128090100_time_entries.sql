-- Шаг 2, часть C: запись времени.
--
-- Решения — docs/decisions/step2-time.md. Коротко:
--   * Запись времени — факт: человек, карточка, день работы, минуты, комментарий. Каждый записывает
--     только своё, лид не подтверждает. Время приходит текстом (1h 40m, 1h, 60m, 420m), день — текстом
--     (ГГГГ-ММ-ДД, ДД.ММ.ГГГГ, ДД.ММ) или пусто (сегодня по часовому поясу автора): разбирает база,
--     чтобы бот и веб не разошлись. Одна запись и один день человека — не больше 24 часов.
--   * День работы и момент внесения хранятся отдельно; entered_on — дата внесения по поясу автора на
--     тот момент (пояс может смениться позже). «Внесено позже» — день внесения позже дня работы.
--   * Запись не удаляется: её исправляют и отменяют (отменённая не считается, отмена окончательна).
--     Каждое изменение пишет триггер в time_entry_revision: кто, когда, через что, что было и что
--     стало. История только дописывается, в том числе для прямого запроса под владельцем базы.
--   * Кто записывает: автор — через бота (зашито) или в вебе с галочкой log_time_web. На какую
--     карточку — по роли на ДЕНЬ РАБОТЫ: ответственный и лид её ячейки; исполнитель — по строке
--     участника сейчас; на постоянную карточку — любой сотрудник.
--   * Кто исправляет: автор; PM проекта (галочка edit_project_time, работает и через бота), кроме
--     записей Founder; Founder — любую, только в вебе. Чужую запись исправляют с причиной.
--   * Кто видит: автор — свои; Cell Lead — записи людей своей ячейки (по дню работы) и записи на
--     карточках своей ячейки; Team Lead, PM, Founder — все (через бота из них — только PM).
--   * Тип часа не хранится, а считается функцией private.time_entry_hour_type(): сейчас internal для
--     всего, что не delivery, иначе new. Часть D заменит только её (правка), записи не меняются.

-- ---------------------------------------------------------------------------------------------
-- Новые действия в матрице прав
-- ---------------------------------------------------------------------------------------------

insert into public.permission (key, name, description, position, via_bot) values
  ('log_time_web',      'Log time on the web', 'Log and correct one''s own time records on the web', 80, false),
  ('edit_project_time', 'Correct project time', 'Correct and void time records in projects where one is the project PM, except the Founder''s records', 90, true);

insert into public.role_permission (role_key, permission_key, enabled)
select r.key, p.key,
  case p.key
    when 'log_time_web' then r.key in ('founder', 'team_lead', 'pm')
    when 'edit_project_time' then r.key = 'pm'
  end
from public.role r
cross join public.permission p
where p.key in ('log_time_web', 'edit_project_time');

-- ---------------------------------------------------------------------------------------------
-- Таблицы
-- ---------------------------------------------------------------------------------------------

create table public.time_entry (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.person (id),
  card_id uuid not null references public.card (id),
  work_date date not null,
  minutes integer not null check (minutes between 1 and 1440),
  comment text not null check (length(btrim(comment)) between 1 and 1000),
  is_voided boolean not null default false,
  entered_at timestamptz not null default now(),
  -- Дата внесения по часовому поясу автора в момент внесения. Ставит триггер.
  entered_on date not null,
  entered_via text not null check (entered_via in ('web', 'bot', 'system'))
);

create index time_entry_person_day_idx on public.time_entry (person_id, work_date);
create index time_entry_card_idx on public.time_entry (card_id);

-- История записи: создание, правки и отмена. Только дописывается.
create table public.time_entry_revision (
  id bigint generated always as identity primary key,
  entry_id uuid not null references public.time_entry (id),
  kind text not null check (kind in ('create', 'edit', 'void')),
  actor_person_id uuid references public.person (id),
  via text not null check (via in ('web', 'bot', 'system')),
  at timestamptz not null default now(),
  old_minutes integer,
  new_minutes integer not null,
  old_work_date date,
  new_work_date date not null,
  old_comment text,
  new_comment text not null,
  reason text check (reason is null or length(btrim(reason)) between 1 and 500)
);

create index time_entry_revision_entry_idx on public.time_entry_revision (entry_id, id);

-- ---------------------------------------------------------------------------------------------
-- Разбор времени и дня
-- ---------------------------------------------------------------------------------------------

-- Время текстом → минуты. Форматы: 1h 40m, 1h40m, 1h, 60m, 420m (регистр не важен, пробелы
-- необязательны). С часами минуты — от 0 до 59; всего больше 0 и не больше 24 часов.
create function private.parse_minutes(p_text text)
returns integer
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_match text[];
  v_hours integer;
  v_mins integer;
  v_total integer;
begin
  -- Длинный текст не разбирается вовсе: настоящее время короче 64 знаков даже с пробелами.
  if length(coalesce(p_text, '')) <= 64 then
    v_match := regexp_match(coalesce(p_text, ''), '^\s*(?:([0-9]{1,4})\s*h)?\s*(?:([0-9]{1,4})\s*m)?\s*$', 'i');
  end if;
  if v_match is null or (v_match[1] is null and v_match[2] is null) then
    raise exception 'time_format_invalid'
      using errcode = '22023',
            detail = 'Time is written as hours and minutes: 1h 40m, 1h40m, 1h, 60m or 420m';
  end if;
  v_hours := coalesce(v_match[1]::integer, 0);
  v_mins := coalesce(v_match[2]::integer, 0);
  if v_match[1] is not null and v_mins > 59 then
    raise exception 'time_minutes_over_59'
      using errcode = '22023',
            detail = 'With hours, minutes are 0 to 59: write 2h 30m, not 1h 90m';
  end if;
  v_total := v_hours * 60 + v_mins;
  if v_total = 0 then
    raise exception 'time_zero'
      using errcode = '22023',
            detail = 'A time record is more than zero minutes';
  end if;
  if v_total > 1440 then
    raise exception 'time_too_long'
      using errcode = '22023',
            detail = 'A time record is at most 24 hours';
  end if;
  return v_total;
end
$$;

-- Настоящая дата календаря или null.
create function private.calendar_date(p_year integer, p_month integer, p_day integer)
returns date
language plpgsql
immutable
set search_path = ''
as $$
begin
  return make_date(p_year, p_month, p_day);
exception when others then
  return null;
end
$$;

-- День работы текстом → дата. Пусто — сегодня. ГГГГ-ММ-ДД, ДД.ММ.ГГГГ или ДД.ММ (день и месяц —
-- одна или две цифры). ДД.ММ без года — этот год; если такой день этого года ещё не наступил, а тот
-- же день прошлого года был не раньше чем 31 день назад (после Нового года вписывают конец
-- декабря), — прошлый год. День позже «сегодня» не принимается. «Сегодня» передаёт вызывающий.
create function private.parse_work_day(p_text text, p_today date)
returns date
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_text text := btrim(coalesce(p_text, ''));
  v_match text[];
  v_date date;
  v_last_year date;
begin
  if v_text = '' then
    return p_today;
  end if;
  -- Длинный текст не разбирается вовсе: настоящий день короче 64 знаков даже с пробелами.
  if length(coalesce(p_text, '')) > 64 then
    raise exception 'work_day_invalid'
      using errcode = '22023',
            detail = 'A work day is written as YYYY-MM-DD, DD.MM.YYYY or DD.MM and must be a real date';
  end if;
  v_match := regexp_match(v_text, '^([0-9]{4})-([0-9]{2})-([0-9]{2})$');
  if v_match is not null then
    v_date := private.calendar_date(v_match[1]::integer, v_match[2]::integer, v_match[3]::integer);
  else
    v_match := regexp_match(v_text, '^([0-9]{1,2})\.([0-9]{1,2})(?:\.([0-9]{4}))?$');
    if v_match is not null then
      if v_match[3] is not null then
        v_date := private.calendar_date(v_match[3]::integer, v_match[2]::integer, v_match[1]::integer);
      else
        v_date := private.calendar_date(extract(year from p_today)::integer, v_match[2]::integer, v_match[1]::integer);
        v_last_year := private.calendar_date(extract(year from p_today)::integer - 1, v_match[2]::integer, v_match[1]::integer);
        if v_last_year is not null and p_today - v_last_year <= 31 and (v_date is null or v_date > p_today) then
          v_date := v_last_year;
        end if;
      end if;
    end if;
  end if;
  if v_date is null then
    raise exception 'work_day_invalid'
      using errcode = '22023',
            detail = 'A work day is written as YYYY-MM-DD, DD.MM.YYYY or DD.MM and must be a real date';
  end if;
  if v_date > p_today then
    raise exception 'work_day_future'
      using errcode = '22023',
            detail = 'Time cannot be logged for a day that has not come yet in the person''s time zone';
  end if;
  return v_date;
end
$$;

-- Дата в часовом поясе в данный момент.
create function private.local_day(p_zone text, p_at timestamptz)
returns date
language sql
stable
set search_path = ''
as $$
  select (p_at at time zone p_zone)::date
$$;

-- ---------------------------------------------------------------------------------------------
-- Кто есть кто для записей времени
-- ---------------------------------------------------------------------------------------------

-- Действовала ли у человека роль в день (для ролей ячейки — в этой ячейке). Бывший сотрудник для
-- прошлых дней — тоже сотрудник того дня: статус «больше не работает» здесь не смотрится.
create function private.person_had_role_on(p_person_id uuid, p_role_key text, p_cell_id uuid, p_day date)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.role_assignment ra
    where ra.person_id = p_person_id
      and ra.role_key = p_role_key
      and (p_cell_id is null or ra.cell_id = p_cell_id)
      and ra.valid_from <= p_day
      and (ra.valid_to is null or ra.valid_to >= p_day)
  )
$$;

-- Может ли человек записать своё время на карточку за этот день.
--   постоянная карточка — любой сотрудник;
--   ответственный — если в день работы он был художником или лидом ячейки карточки;
--   лид ячейки карточки в день работы;
--   исполнитель (строка участника сейчас).
-- Наблюдатель, проверяющий-замена, PM, Team Lead и Founder — только если они исполнители.
-- Действующую роль сегодня проверяет вызывающий (private.can_log_on для текущего человека).
create function private.person_can_log_on(p_card public.card, p_person_id uuid, p_day date)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_person_id is not null and (
    p_card.is_standing
    or (p_card.assignee_id = p_person_id and p_card.cell_id is not null and (
      private.person_had_role_on(p_person_id, 'artist', p_card.cell_id, p_day)
      or private.person_had_role_on(p_person_id, 'cell_lead', p_card.cell_id, p_day)))
    or (p_card.cell_id is not null
        and private.person_had_role_on(p_person_id, 'cell_lead', p_card.cell_id, p_day))
    or exists (
      select 1 from public.card_member m
      where m.card_id = p_card.id and m.person_id = p_person_id and m.kind = 'executor'
    )
  )
$$;

-- Может ли текущий человек (с действующей ролью) записать своё время на карточку за этот день.
create function private.can_log_on(p_card public.card, p_day date)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_staff() and private.person_can_log_on(p_card, private.current_person_id(), p_day)
$$;

-- Видит ли текущий человек запись. Автор — свою (с действующей ролью); Team Lead, PM, Founder — все
-- (через бота — только PM); Cell Lead — записи людей, которые в день работы были в его ячейке, и
-- записи на карточках его ячейки.
create function private.time_entry_visible(p_entry_id uuid)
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
      from public.time_entry e
      join public.card c on c.id = e.card_id
      where e.id = p_entry_id
        and (
          e.person_id = private.current_person_id()
          or private.is_cell_lead_of(c.cell_id)
          or exists (
            select 1
            from private.active_roles() a
            join public.role_assignment ra
              on ra.cell_id = a.cell_id
             and ra.person_id = e.person_id
             and ra.role_key in ('artist', 'cell_lead')
             and ra.valid_from <= e.work_date
             and (ra.valid_to is null or ra.valid_to >= e.work_date)
            where a.role_key = 'cell_lead'
          )
        )
    )
  )
$$;

-- В день работы у автора должна была действовать хоть одна роль в MOP: иначе это опечатка в дате
-- (0001-01-01, не тот год) или день до прихода в студию. Все пути записи дня (time_log и перенос дня
-- в time_edit) проходят через эту функцию: другая граница дня добавлялась бы проверкой здесь.
-- Границы давности нет (решение Founder 2026-11-27): любой прошлый день, в который у автора была
-- роль, записывается и помечается «внесено через N дней».
create function private.check_work_day_allowed(p_person_id uuid, p_day date)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.role_assignment ra
    where ra.person_id = p_person_id
      and ra.valid_from <= p_day
      and (ra.valid_to is null or ra.valid_to >= p_day)
  ) then
    raise exception 'work_day_no_role'
      using errcode = '23514',
            detail = 'The author had no role in MOP on this work day';
  end if;
end
$$;

-- Был ли человек Founder в день работы или сегодня: такие записи PM не исправляет.
create function private.person_is_founder_for(p_person_id uuid, p_day date)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.person_had_role_on(p_person_id, 'founder', null, p_day)
    or private.person_has_active_role(p_person_id, 'founder')
$$;

-- Может ли текущий человек исправить и отменить запись (отменённую — никто).
--   автор — через бота или в вебе с галочкой log_time_web;
--   PM проекта карточки — с галочкой edit_project_time (работает и через бота), кроме записей Founder;
--   Founder — любую запись, только в вебе.
create function private.can_edit_entry(p_entry public.time_entry)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_staff() and not p_entry.is_voided and (
    (p_entry.person_id = private.current_person_id()
      and (private.request_via() = 'bot' or private.can('log_time_web')))
    or (private.has_role('pm')
      and private.can('edit_project_time')
      and p_entry.person_id <> private.current_person_id()
      and not private.person_is_founder_for(p_entry.person_id, p_entry.work_date)
      and exists (
        select 1 from public.card c join public.project p on p.id = c.project_id
        where c.id = p_entry.card_id and p.pm_person_id = private.current_person_id()
      ))
    or (private.is_founder() and private.request_via() = 'web')
  )
$$;

-- Тип часа: internal — всё, что не delivery (по виду работы у типа карточки); иначе new.
-- Правку (rework) добавит часть D, заменив только эту функцию: записи не меняются.
create function private.time_entry_hour_type(p_entry_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when ct.work_class = 'delivery' then 'new' else 'internal' end
  from public.time_entry e
  join public.card c on c.id = e.card_id
  join public.card_type ct on ct.id = c.card_type_id
  where e.id = p_entry_id
$$;

-- На сколько дней позже дня работы внесена запись (0 — в тот же день).
create function private.time_entry_days_late(p_entry_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(e.entered_on - e.work_date, 0) from public.time_entry e where e.id = p_entry_id
$$;

create function private.time_entry_is_edited(p_entry_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.time_entry_revision r where r.entry_id = p_entry_id and r.kind = 'edit')
$$;

-- ---------------------------------------------------------------------------------------------
-- Триггеры: дата внесения, неизменные поля, история, запрет удаления
-- ---------------------------------------------------------------------------------------------

create function private.time_entry_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.entered_on := (
    select private.local_day(p.timezone, new.entered_at) from public.person p where p.id = new.person_id
  );
  new.entered_via := coalesce(private.request_via(), 'system');
  return new;
end
$$;

create trigger time_entry_set_entered
before insert on public.time_entry
for each row execute function private.time_entry_before_insert();

-- У записи меняются только время, день, комментарий и отметка «отменена». Отменённую не правят и не
-- возвращают: отмена окончательна.
create function private.time_entry_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.id <> old.id or new.person_id <> old.person_id or new.card_id <> old.card_id
     or new.entered_at <> old.entered_at or new.entered_on <> old.entered_on
     or new.entered_via <> old.entered_via then
    raise exception 'time_entry_field_fixed'
      using errcode = '23514',
            detail = 'Only the time, the work day, the comment and the void mark of a time record change';
  end if;
  if old.is_voided then
    raise exception 'time_entry_voided'
      using errcode = '23514',
            detail = 'The time record is voided: it no longer changes';
  end if;
  return new;
end
$$;

create trigger time_entry_fixed_fields
before update on public.time_entry
for each row execute function private.time_entry_before_update();

-- Каждое изменение записи — строка истории. Причину правки функции передают настройкой
-- mop.time_entry_reason на время своей транзакции.
create function private.time_entry_record_revision()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text;
begin
  if tg_op = 'UPDATE' then
    if new.minutes = old.minutes and new.work_date = old.work_date and new.comment = old.comment
       and new.is_voided = old.is_voided then
      return null;
    end if;
    v_kind := case when new.is_voided and not old.is_voided then 'void' else 'edit' end;
  else
    v_kind := 'create';
  end if;
  insert into public.time_entry_revision (entry_id, kind, actor_person_id, via,
    old_minutes, new_minutes, old_work_date, new_work_date, old_comment, new_comment, reason)
  values (
    new.id, v_kind, private.current_person_id(), coalesce(private.request_via(), 'system'),
    case when tg_op = 'UPDATE' then old.minutes end, new.minutes,
    case when tg_op = 'UPDATE' then old.work_date end, new.work_date,
    case when tg_op = 'UPDATE' then old.comment end, new.comment,
    nullif(btrim(coalesce(current_setting('mop.time_entry_reason', true), '')), '')
  );
  return null;
end
$$;

create trigger time_entry_history
after insert or update on public.time_entry
for each row execute function private.time_entry_record_revision();

create function private.forbid_time_entry_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'time_entry_not_deletable'
    using errcode = '42501',
          detail = 'Time records are not deleted: void them instead';
end
$$;

create trigger time_entry_no_delete
before delete on public.time_entry
for each row execute function private.forbid_time_entry_delete();
create trigger time_entry_no_truncate
before truncate on public.time_entry
for each statement execute function private.forbid_time_entry_delete();

create function private.forbid_time_history_edit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'history_append_only'
    using errcode = '42501',
          detail = 'Time record history is append-only: entries cannot be changed or deleted';
end
$$;

create trigger time_entry_revision_no_update
before update or delete on public.time_entry_revision
for each row execute function private.forbid_time_history_edit();
create trigger time_entry_revision_no_truncate
before truncate on public.time_entry_revision
for each statement execute function private.forbid_time_history_edit();

-- ---------------------------------------------------------------------------------------------
-- Общие проверки действий
-- ---------------------------------------------------------------------------------------------

create function private.check_time_comment(p_comment text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
begin
  if nullif(btrim(coalesce(p_comment, '')), '') is null then
    raise exception 'time_comment_required'
      using errcode = '23514',
            detail = 'A time record needs a comment: what the time was spent on';
  end if;
  if length(btrim(p_comment)) > 1000 then
    raise exception 'time_comment_too_long'
      using errcode = '23514',
            detail = 'A time record comment is at most 1000 characters';
  end if;
  return btrim(p_comment);
end
$$;

-- Причина правки: обязательна, если исправляет не автор; не длиннее 500 знаков.
create function private.check_time_reason(p_reason text, p_required boolean)
returns text
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_required and nullif(btrim(coalesce(p_reason, '')), '') is null then
    raise exception 'time_reason_required'
      using errcode = '23514',
            detail = 'Correcting someone else''s time record needs a reason';
  end if;
  if p_reason is not null and length(btrim(p_reason)) > 500 then
    raise exception 'time_reason_too_long'
      using errcode = '23514',
            detail = 'A correction reason is at most 500 characters';
  end if;
  return nullif(btrim(coalesce(p_reason, '')), '');
end
$$;

-- Не больше 24 часов за день у человека (отменённые не считаются). Строка человека блокируется,
-- чтобы две записи в один день не прошли параллельно. Блокировка FOR NO KEY UPDATE: две такие
-- блокировки одной строки ждут друг друга, поэтому вторая запись того же человека считает сумму
-- только после того, как первая закончилась, — этого достаточно. С FOR KEY SHARE, которую берут
-- проверки внешних ключей (карточка или запись времени, где этот человек — ответственный или
-- автор), она не конфликтует: параллельные действия с карточкой не ждут её и не заходят в тупик.
create function private.check_time_day_cap(p_person_id uuid, p_day date, p_minutes integer, p_except_entry uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform 1 from public.person p where p.id = p_person_id for no key update;
  if coalesce((
       select sum(e.minutes) from public.time_entry e
       where e.person_id = p_person_id and e.work_date = p_day and not e.is_voided
         and e.id is distinct from p_except_entry
     ), 0) + p_minutes > 1440 then
    raise exception 'time_day_cap'
      using errcode = '23514',
            detail = 'A person logs at most 24 hours in one work day';
  end if;
end
$$;

-- Запись для правки: блокирует строку; невидимая и несуществующая одинаково «не найдена».
create function private.time_entry_for_action(p_entry_id uuid)
returns public.time_entry
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_entry public.time_entry;
begin
  select * into v_entry from public.time_entry e where e.id = p_entry_id for update;
  if v_entry.id is null or not private.time_entry_visible(p_entry_id) then
    raise exception 'time_entry_not_found'
      using errcode = 'P0002',
            detail = 'No such time record, or the current person cannot see it';
  end if;
  return v_entry;
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Действия: записать, исправить, отменить
-- ---------------------------------------------------------------------------------------------

-- Записать своё время. Через бота — художник, лид ячейки, PM (у Founder и Team Lead через бота
-- ролей нет); в вебе — с галочкой log_time_web. Возвращает номер записи.
create function public.time_log(p_card_id uuid, p_time text, p_comment text, p_work_day text default null)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.current_person_id();
  v_minutes integer;
  v_comment text;
  v_day date;
  v_card public.card;
  v_id uuid;
begin
  if not private.is_staff() or (private.request_via() = 'web' and not private.can('log_time_web')) then
    perform private.deny();
  end if;
  v_minutes := private.parse_minutes(p_time);
  v_comment := private.check_time_comment(p_comment);
  v_day := private.parse_work_day(p_work_day, private.person_today(v_me));
  perform private.check_work_day_allowed(v_me, v_day);

  select * into v_card from public.card c where c.id = p_card_id;
  if v_card.id is null or not (private.can_log_on(v_card, v_day) or private.card_visible(v_card.id)) then
    raise exception 'card_not_found'
      using errcode = 'P0002',
            detail = 'No such card, or the current person cannot see it';
  end if;
  if not private.can_log_on(v_card, v_day) then
    raise exception 'time_card_not_allowed'
      using errcode = '42501',
            detail = 'The current person may not log time on this card for this day';
  end if;

  perform private.check_time_day_cap(v_me, v_day, v_minutes, null);
  perform set_config('mop.time_entry_reason', '', true);
  insert into public.time_entry (person_id, card_id, work_date, minutes, comment, entered_via)
  values (v_me, v_card.id, v_day, v_minutes, v_comment, 'system')
  returning id into v_id;
  return v_id;
end
$$;

-- Исправить запись. Пустой параметр — поле не меняется. Карточка записи не меняется: чтобы
-- перенести время, запись отменяют и вносят заново. День проверяется по поясу автора.
create function public.time_edit(
  p_entry_id uuid,
  p_time text default null,
  p_work_day text default null,
  p_comment text default null,
  p_reason text default null
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_entry public.time_entry;
  v_card public.card;
  v_minutes integer;
  v_day date;
  v_comment text;
  v_reason text;
begin
  v_entry := private.time_entry_for_action(p_entry_id);
  if v_entry.is_voided then
    raise exception 'time_entry_voided'
      using errcode = '23514',
            detail = 'The time record is voided: it no longer changes';
  end if;
  if not private.can_edit_entry(v_entry) then
    perform private.deny();
  end if;
  v_reason := private.check_time_reason(p_reason, v_entry.person_id <> private.current_person_id());

  v_minutes := case when nullif(btrim(coalesce(p_time, '')), '') is null then v_entry.minutes
                    else private.parse_minutes(p_time) end;
  v_day := case when nullif(btrim(coalesce(p_work_day, '')), '') is null then v_entry.work_date
                else private.parse_work_day(p_work_day, private.person_today(v_entry.person_id)) end;
  v_comment := case when p_comment is null then v_entry.comment else private.check_time_comment(p_comment) end;

  if v_minutes = v_entry.minutes and v_day = v_entry.work_date and v_comment = v_entry.comment then
    return;
  end if;

  -- Перенос на другой день: у автора в тот день должно быть право на эту карточку.
  if v_day <> v_entry.work_date then
    perform private.check_work_day_allowed(v_entry.person_id, v_day);
    select * into v_card from public.card c where c.id = v_entry.card_id;
    if not private.person_can_log_on(v_card, v_entry.person_id, v_day) then
      raise exception 'time_card_not_allowed'
        using errcode = '42501',
              detail = 'The current person may not log time on this card for this day';
    end if;
  end if;

  perform private.check_time_day_cap(v_entry.person_id, v_day, v_minutes, v_entry.id);
  perform set_config('mop.time_entry_reason', coalesce(v_reason, ''), true);
  update public.time_entry set minutes = v_minutes, work_date = v_day, comment = v_comment
  where id = v_entry.id;
  perform set_config('mop.time_entry_reason', '', true);
end
$$;

-- Отменить запись: она перестаёт считаться, но остаётся вместе с историей. Отмена окончательна.
create function public.time_void(p_entry_id uuid, p_reason text default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_entry public.time_entry;
  v_reason text;
begin
  v_entry := private.time_entry_for_action(p_entry_id);
  if v_entry.is_voided then
    raise exception 'time_entry_voided'
      using errcode = '23514',
            detail = 'The time record is voided: it no longer changes';
  end if;
  if not private.can_edit_entry(v_entry) then
    perform private.deny();
  end if;
  v_reason := private.check_time_reason(p_reason, v_entry.person_id <> private.current_person_id());
  perform set_config('mop.time_entry_reason', coalesce(v_reason, ''), true);
  update public.time_entry set is_voided = true where id = v_entry.id;
  perform set_config('mop.time_entry_reason', '', true);
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Чтение
-- ---------------------------------------------------------------------------------------------

-- Вычисляемые поля записи для API: /time_entry?select=*,days_late,is_late,is_edited,hour_type,can_edit
-- Каждое берёт из строки только id и о невидимой записи отвечает пусто.
create function public.days_late(e public.time_entry)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case when private.time_entry_visible(e.id) then private.time_entry_days_late(e.id) end
$$;

create function public.is_late(e public.time_entry)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case when private.time_entry_visible(e.id) then private.time_entry_days_late(e.id) > 0 end
$$;

create function public.is_edited(e public.time_entry)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case when private.time_entry_visible(e.id) then private.time_entry_is_edited(e.id) end
$$;

create function public.hour_type(e public.time_entry)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when private.time_entry_visible(e.id) then private.time_entry_hour_type(e.id) end
$$;

create function public.can_edit(e public.time_entry)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case when private.time_entry_visible(x.id) then private.can_edit_entry(x) end
  from public.time_entry x where x.id = e.id
$$;

-- Карточки, на которые я могу записать время сегодня: мои и постоянные. Для подсказок бота и
-- выбора в вебе. Поиск — каждое слово встречается в названии карточки, объекта, проекта или типа.
-- Не больше 25, сначала с самой свежей активностью (моя запись, смена статуса, создание). Карточки в
-- архиве и проекты в архиве в подсказки не попадают (записать на них по номеру можно).
create function public.time_cards(p_search text default null, p_limit integer default 25)
returns table (
  card_id uuid,
  card_name text,
  parent_name text,
  project_id uuid,
  project_name text,
  card_type_name text,
  work_class text,
  is_standing boolean,
  has_stages boolean,
  last_activity_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  with words as (
    -- Строка поиска усекается до 200 знаков: длиннее подсказку никто не вписывает.
    select w from regexp_split_to_table(btrim(left(coalesce(p_search, ''), 200)), '\s+') w where w <> ''
  ),
  candidates as (
    select c.*, pc.name as parent_name, p.name as project_name, ct.name as type_name, ct.work_class
    from public.card c
    join public.project p on p.id = c.project_id
    join public.card_type ct on ct.id = c.card_type_id
    left join public.card pc on pc.id = c.parent_id
    where not c.is_archived and not coalesce(pc.is_archived, false) and not p.is_archived
      and private.can_log_on(c, private.person_today(private.current_person_id()))
  )
  select x.id, x.name, x.parent_name, x.project_id, x.project_name, x.type_name, x.work_class, x.is_standing,
    exists (select 1 from public.card ch where ch.parent_id = x.id and not ch.is_archived),
    greatest(
      x.created_at,
      (select max(sc.at) from public.status_change sc where sc.card_id = x.id),
      (select max(e.entered_at) from public.time_entry e
       where e.card_id = x.id and e.person_id = private.current_person_id())
    ) as last_activity_at
  from candidates x
  where not exists (
    select 1 from words
    where concat_ws(' ', x.name, x.parent_name, x.project_name, x.type_name) not ilike
      '%' || replace(replace(replace(words.w, '\', '\\'), '%', '\%'), '_', '\_') || '%'
  )
  order by last_activity_at desc, x.name, x.id
  limit least(greatest(coalesce(p_limit, 25), 1), 25)
$$;

-- Карточки треда Discord, на которые я могу записать время: сама карточка треда и её стадии.
-- Задел на потом: пока у карточек нет тредов, бот берёт подсказки из public.time_cards.
create function public.time_cards_for_thread(p_thread_id text)
returns table (
  card_id uuid,
  card_name text,
  parent_name text,
  project_id uuid,
  project_name text,
  card_type_name text,
  work_class text,
  is_standing boolean,
  has_stages boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, c.name, pc.name, c.project_id, p.name, ct.name, ct.work_class, c.is_standing,
    exists (select 1 from public.card ch where ch.parent_id = c.id and not ch.is_archived)
  from public.card t
  join public.card c on c.id = t.id or c.parent_id = t.id
  join public.project p on p.id = c.project_id
  join public.card_type ct on ct.id = c.card_type_id
  left join public.card pc on pc.id = c.parent_id
  where t.discord_thread_id = nullif(btrim(coalesce(p_thread_id, '')), '')
    and t.parent_id is null
    and not c.is_archived
    and private.can_log_on(c, private.person_today(private.current_person_id()))
  order by c.parent_id nulls first, c.created_at, c.id
$$;

-- Сегодня и предыдущие дни по часовому поясу текущего человека: для подсказок дня (не больше 31).
create function public.time_days(p_count integer default 14)
returns table (work_day date, is_today boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select d.today - g.n, g.n = 0
  from (select private.person_today(private.current_person_id()) as today where private.is_staff()) d
  cross join generate_series(0, least(greatest(coalesce(p_count, 14), 1), 31) - 1) as g (n)
  order by g.n
$$;

-- Мои последние записи (не отменённые), сначала последние внесённые: для выбора записи в /logedit.
create function public.time_entries_recent(p_limit integer default 25)
returns table (
  entry_id uuid,
  card_id uuid,
  card_name text,
  parent_name text,
  project_name text,
  work_date date,
  minutes integer,
  comment text,
  entered_at timestamptz,
  days_late integer,
  is_edited boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select e.id, c.id, c.name, pc.name, p.name, e.work_date, e.minutes, e.comment, e.entered_at,
    private.time_entry_days_late(e.id), private.time_entry_is_edited(e.id)
  from public.time_entry e
  join public.card c on c.id = e.card_id
  join public.project p on p.id = c.project_id
  left join public.card pc on pc.id = c.parent_id
  where private.is_staff() and e.person_id = private.current_person_id() and not e.is_voided
  order by e.entered_at desc, e.id
  limit least(greatest(coalesce(p_limit, 25), 1), 25)
$$;

-- История записи: создание, правки, отмена. Невидимая запись — «не найдена».
create function public.time_entry_history(p_entry_id uuid)
returns table (
  revision_id bigint,
  kind text,
  actor_person_id uuid,
  actor_name text,
  via text,
  at timestamptz,
  old_minutes integer,
  new_minutes integer,
  old_work_date date,
  new_work_date date,
  old_comment text,
  new_comment text,
  reason text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.time_entry_visible(p_entry_id) then
    raise exception 'time_entry_not_found'
      using errcode = 'P0002',
            detail = 'No such time record, or the current person cannot see it';
  end if;
  return query
    select r.id, r.kind, r.actor_person_id, a.display_name, r.via, r.at, r.old_minutes, r.new_minutes,
      r.old_work_date, r.new_work_date, r.old_comment, r.new_comment, r.reason
    from public.time_entry_revision r
    left join public.person a on a.id = r.actor_person_id
    where r.entry_id = p_entry_id
    order by r.id;
end
$$;

-- Табель человека за неделю (понедельник — воскресенье) по ЕГО часовому поясу: дни работы записаны
-- в его датах, и «эта неделя» — неделя, в которой его сегодня. Кого смотреть: никого — себя;
-- p_person_id — человек MOP (веб); p_discord_user_id — человек по Discord, только через бота (PM
-- выбирает из списка участников сервера). Смотрят: сам человек; Team Lead, PM, Founder — любого (через бота — PM);
-- Cell Lead — людей своей ячейки (сегодня или в эту неделю). Неизвестный Discord, Discord без
-- человека и человек, которого смотреть нельзя, дают один и тот же ответ person_not_found.
-- Discord и почты в ответе нет. Отменённые записи есть в списке, но не в суммах.
create function public.time_week(
  p_person_id uuid default null,
  p_discord_user_id text default null,
  p_day date default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.current_person_id();
  v_target uuid;
  v_today date;
  v_start date;
  v_end date;
  v_result jsonb;
begin
  if p_person_id is not null and nullif(btrim(coalesce(p_discord_user_id, '')), '') is not null then
    raise exception 'time_target_invalid'
      using errcode = '22023',
            detail = 'Name the person either by MOP id or by Discord id, not both';
  end if;

  if nullif(btrim(coalesce(p_discord_user_id, '')), '') is not null then
    -- Discord принимается только в запросе через бота (PM выбирает человека из списка участников
    -- сервера). В вебе человека выбирают по номеру MOP из списка людей: запрос с Discord получает
    -- тот же ответ, что и неизвестный Discord, — иначе по нему можно узнать, чья это учётная запись.
    if private.request_via() = 'bot' then
      select pc.person_id into v_target from public.person_contact pc
      where pc.discord_user_id = btrim(p_discord_user_id);
    end if;
  else
    v_target := coalesce(p_person_id, v_me);
  end if;

  select private.person_today(p.id) into v_today from public.person p where p.id = v_target;
  v_start := date_trunc('week', coalesce(p_day, v_today)::timestamp)::date;
  v_end := v_start + 6;

  if v_target is null or v_today is null or not private.is_staff() or not (
    v_target = v_me
    or private.sees_all_cards()
    or exists (
      select 1
      from private.active_roles() a
      join public.role_assignment ra
        on ra.cell_id = a.cell_id and ra.person_id = v_target and ra.role_key in ('artist', 'cell_lead')
       and ra.valid_from <= greatest(v_end, v_today)
       and (ra.valid_to is null or ra.valid_to >= least(v_start, v_today))
      where a.role_key = 'cell_lead'
    )
  ) then
    raise exception 'person_not_found'
      using errcode = 'P0002',
            detail = 'No such person, or the current person cannot see their time';
  end if;

  with entries as (
    select e.*, c.name as card_name, pc.name as parent_name, p.name as project_name, c.is_standing,
      ct.work_class
    from public.time_entry e
    join public.card c on c.id = e.card_id
    join public.card_type ct on ct.id = c.card_type_id
    join public.project p on p.id = c.project_id
    left join public.card pc on pc.id = c.parent_id
    where e.person_id = v_target and e.work_date between v_start and v_end
      and private.time_entry_visible(e.id)
  ),
  days as (
    select (v_start + g.n) as work_day from generate_series(0, 6) g (n)
  )
  select jsonb_build_object(
    'person', (select jsonb_build_object('id', p.id, 'display_name', p.display_name)
               from public.person p where p.id = v_target),
    'week_start', v_start,
    'week_end', v_end,
    'today', v_today,
    'total_minutes', (select coalesce(sum(minutes), 0) from entries where not is_voided),
    'days', (
      select jsonb_agg(jsonb_build_object(
        'work_day', d.work_day,
        'minutes', (select coalesce(sum(x.minutes), 0) from entries x where x.work_date = d.work_day and not x.is_voided))
        order by d.work_day)
      from days d
    ),
    'cards', coalesce((
      select jsonb_agg(jsonb_build_object(
        'card_id', k.card_id,
        'card_name', k.card_name,
        'parent_name', k.parent_name,
        'project_name', k.project_name,
        'is_standing', k.is_standing,
        'minutes', k.minutes,
        'days', (
          select jsonb_agg((select coalesce(sum(x.minutes), 0) from entries x
                            where x.card_id = k.card_id and x.work_date = d.work_day and not x.is_voided)
                           order by d.work_day)
          from days d)
      ) order by k.project_name, k.parent_name nulls first, k.card_name, k.card_id)
      from (
        select card_id, min(card_name) as card_name, min(parent_name) as parent_name,
          min(project_name) as project_name, bool_or(is_standing) as is_standing,
          coalesce(sum(minutes) filter (where not is_voided), 0) as minutes
        from entries group by card_id
      ) k
    ), '[]'::jsonb),
    'entries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'entry_id', x.id,
        'card_id', x.card_id,
        'work_date', x.work_date,
        'minutes', x.minutes,
        'comment', x.comment,
        'is_voided', x.is_voided,
        'entered_at', x.entered_at,
        'days_late', private.time_entry_days_late(x.id),
        'is_late', private.time_entry_days_late(x.id) > 0,
        'is_edited', private.time_entry_is_edited(x.id),
        'hour_type', private.time_entry_hour_type(x.id),
        'can_edit', (select private.can_edit_entry(te) from public.time_entry te where te.id = x.id)
      ) order by x.work_date, x.entered_at, x.id)
      from entries x
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Права на функции
-- ---------------------------------------------------------------------------------------------

revoke all on function private.parse_minutes(text) from public;
revoke all on function private.calendar_date(integer, integer, integer) from public;
revoke all on function private.parse_work_day(text, date) from public;
revoke all on function private.local_day(text, timestamptz) from public;
revoke all on function private.person_had_role_on(uuid, text, uuid, date) from public;
revoke all on function private.person_can_log_on(public.card, uuid, date) from public;
revoke all on function private.can_log_on(public.card, date) from public;
revoke all on function private.time_entry_visible(uuid) from public;
revoke all on function private.check_work_day_allowed(uuid, date) from public;
revoke all on function private.person_is_founder_for(uuid, date) from public;
revoke all on function private.can_edit_entry(public.time_entry) from public;
revoke all on function private.time_entry_hour_type(uuid) from public;
revoke all on function private.time_entry_days_late(uuid) from public;
revoke all on function private.time_entry_is_edited(uuid) from public;
revoke all on function private.time_entry_before_insert() from public;
revoke all on function private.time_entry_before_update() from public;
revoke all on function private.time_entry_record_revision() from public;
revoke all on function private.forbid_time_entry_delete() from public;
revoke all on function private.forbid_time_history_edit() from public;
revoke all on function private.check_time_comment(text) from public;
revoke all on function private.check_time_reason(text, boolean) from public;
revoke all on function private.check_time_day_cap(uuid, date, integer, uuid) from public;
revoke all on function private.time_entry_for_action(uuid) from public;

-- Политики вызывают проверку видимости от имени вошедшего.
grant execute on function private.time_entry_visible(uuid) to authenticated, service_role;

revoke all on function public.time_log(uuid, text, text, text) from public, anon;
revoke all on function public.time_edit(uuid, text, text, text, text) from public, anon;
revoke all on function public.time_void(uuid, text) from public, anon;
revoke all on function public.days_late(public.time_entry) from public, anon;
revoke all on function public.is_late(public.time_entry) from public, anon;
revoke all on function public.is_edited(public.time_entry) from public, anon;
revoke all on function public.hour_type(public.time_entry) from public, anon;
revoke all on function public.can_edit(public.time_entry) from public, anon;
revoke all on function public.time_cards(text, integer) from public, anon;
revoke all on function public.time_cards_for_thread(text) from public, anon;
revoke all on function public.time_days(integer) from public, anon;
revoke all on function public.time_entries_recent(integer) from public, anon;
revoke all on function public.time_entry_history(uuid) from public, anon;
revoke all on function public.time_week(uuid, text, date) from public, anon;

grant execute on function public.time_log(uuid, text, text, text) to authenticated;
grant execute on function public.time_edit(uuid, text, text, text, text) to authenticated;
grant execute on function public.time_void(uuid, text) to authenticated;
grant execute on function public.days_late(public.time_entry) to authenticated;
grant execute on function public.is_late(public.time_entry) to authenticated;
grant execute on function public.is_edited(public.time_entry) to authenticated;
grant execute on function public.hour_type(public.time_entry) to authenticated;
grant execute on function public.can_edit(public.time_entry) to authenticated;
grant execute on function public.time_cards(text, integer) to authenticated;
grant execute on function public.time_cards_for_thread(text) to authenticated;
grant execute on function public.time_days(integer) to authenticated;
grant execute on function public.time_entries_recent(integer) to authenticated;
grant execute on function public.time_entry_history(uuid) to authenticated;
grant execute on function public.time_week(uuid, text, date) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Права доступа (RLS). Писать в эти таблицы напрямую не может никто: только функции выше.
-- ---------------------------------------------------------------------------------------------

alter table public.time_entry enable row level security;
alter table public.time_entry_revision enable row level security;

revoke all on public.time_entry, public.time_entry_revision from anon, authenticated;
grant select on public.time_entry, public.time_entry_revision to authenticated;

create policy time_entry_select on public.time_entry for select to authenticated
  using ((select private.sees_all_cards()) or private.time_entry_visible(id));
create policy time_entry_revision_select on public.time_entry_revision for select to authenticated
  using ((select private.sees_all_cards()) or private.time_entry_visible(entry_id));

-- Проверка самой миграции.
do $$
begin
  if (select array_agg(key || ':' || via_bot order by position) from public.permission
      where key in ('log_time_web', 'edit_project_time'))
     is distinct from array['log_time_web:false', 'edit_project_time:true'] then
    raise exception 'time_permissions_unexpected'
      using detail = 'Expected log_time_web web only and edit_project_time through the bot too';
  end if;
end
$$;
