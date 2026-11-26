-- Шаг 1 «Ядро», часть 2: журнал изменений.
-- Каждая запись, изменение и удаление в таблицах ядра сама пишется в журнал: кто, когда, через
-- что (веб, бот или система), что было и что стало. Журнал читает только Founder. Исправить или
-- удалить запись журнала не может никто, в том числе прямым запросом к таблице.

create table public.change_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_person_id uuid,
  actor_user_id uuid,
  via text not null check (via in ('web', 'bot', 'system')),
  table_name text not null,
  row_key jsonb not null,
  action text not null check (action in ('insert', 'update', 'delete')),
  old_data jsonb,
  new_data jsonb
);

create index change_log_at_idx on public.change_log (at desc);
create index change_log_table_idx on public.change_log (table_name, at desc);

-- Пишет строку журнала. Аргументы триггера — имена столбцов ключа строки (по умолчанию id).
create function private.log_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_row jsonb;
  v_key jsonb := '{}'::jsonb;
  v_col text;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    v_old := to_jsonb(old);
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    v_new := to_jsonb(new);
  end if;
  if tg_op = 'UPDATE' and v_old = v_new then
    return null;
  end if;

  v_row := coalesce(v_new, v_old);
  if tg_nargs = 0 then
    v_key := jsonb_build_object('id', v_row -> 'id');
  else
    foreach v_col in array tg_argv loop
      v_key := v_key || jsonb_build_object(v_col, v_row -> v_col);
    end loop;
  end if;

  insert into public.change_log (actor_person_id, actor_user_id, via, table_name, row_key, action, old_data, new_data)
  values (
    private.current_person_id(),
    auth.uid(),
    coalesce(private.request_via(), 'system'),
    tg_table_name,
    v_key,
    lower(tg_op),
    v_old,
    v_new
  );
  return null;
end
$$;

-- Журнал только дописывается.
create function private.forbid_change_log_edit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Журнал изменений только дописывается: исправлять и удалять записи нельзя'
    using errcode = '42501';
end
$$;

create trigger change_log_no_update
before update or delete on public.change_log
for each row execute function private.forbid_change_log_edit();

create trigger change_log_no_truncate
before truncate on public.change_log
for each statement execute function private.forbid_change_log_edit();

revoke all on function private.log_change() from public;
revoke all on function private.forbid_change_log_edit() from public;

-- Права: читает только Founder, писать напрямую не может никто (пишут только триггеры).
alter table public.change_log enable row level security;
revoke all on public.change_log from anon, authenticated;
grant select on public.change_log to authenticated;
create policy change_log_select on public.change_log for select to authenticated
  using ((select private.is_founder()));

-- Журналируемые таблицы части 1.
create trigger person_log after insert or update or delete on public.person
  for each row execute function private.log_change();
create trigger person_contact_log after insert or update or delete on public.person_contact
  for each row execute function private.log_change('person_id');
create trigger bot_account_log after insert or update or delete on public.bot_account
  for each row execute function private.log_change('user_id');
create trigger cell_log after insert or update or delete on public.cell
  for each row execute function private.log_change();
create trigger role_assignment_log after insert or update or delete on public.role_assignment
  for each row execute function private.log_change();
create trigger role_permission_log after insert or update or delete on public.role_permission
  for each row execute function private.log_change('role_key', 'permission_key');
