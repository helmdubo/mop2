-- Шаг 1 «Ядро», часть 4: привязка входа через Google и ответ «кто я» для веба и бота.

-- Привязка входа через Google к человеку MOP.
-- Founder вписывает человеку почту Google; при первом входе с этой почтой учётная запись входа
-- привязывается к человеку. Привязка идёт только для учётной записи, у которой единственный способ
-- входа — Google, а почта подтверждена самим Google. Учётная запись с паролем (или с паролем и
-- Google вместе) не привязывается никогда, как и учётная запись, у которой задан пароль: иначе можно
-- заранее завести пароль на чужую почту и войти под чужим человеком. Тестовые учётные записи привязывает загрузка тестовых данных.
create function private.link_google_login()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
begin
  if v_uid is null or private.request_via() is distinct from 'web' then
    return;
  end if;
  if exists (select 1 from public.person_contact pc where pc.user_id = v_uid) then
    return;
  end if;
  if exists (select 1 from auth.identities i where i.user_id = v_uid and i.provider <> 'google') then
    return;
  end if;
  -- Пароль у учётной записи мог остаться, даже если способ входа по почте от неё отвязали.
  if exists (select 1 from auth.users u where u.id = v_uid and coalesce(u.encrypted_password, '') <> '') then
    return;
  end if;
  if (select count(*) from auth.identities i where i.user_id = v_uid and i.provider = 'google') <> 1 then
    return;
  end if;

  select lower(btrim(i.identity_data ->> 'email')) into v_email
  from auth.identities i
  where i.user_id = v_uid
    and i.provider = 'google'
    and lower(coalesce(i.identity_data ->> 'email_verified', 'false')) = 'true';

  if v_email is null or v_email = '' then
    return;
  end if;

  update public.person_contact pc
  set user_id = v_uid
  where lower(pc.email) = v_email and pc.user_id is null;
end
$$;

revoke all on function private.link_google_login() from public;

-- «Кто я»: что веб и бот показывают человеку и какие действия ему доступны.
-- Сначала пробует привязать вход через Google. Возвращает только сведения о самом вызывающем.
create function public.whoami()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_person uuid;
  v_via text;
begin
  if auth.uid() is null then
    return null;
  end if;

  perform private.link_google_login();

  v_via := private.request_via();
  v_person := private.current_person_id();

  return jsonb_build_object(
    'via', v_via,
    'person', (
      select jsonb_build_object(
        'id', p.id,
        'display_name', p.display_name,
        'status', p.status,
        'country_code', p.country_code,
        'timezone', p.timezone,
        'today', (now() at time zone p.timezone)::date
      )
      from public.person p
      where p.id = v_person
    ),
    'roles', coalesce((
      select jsonb_agg(jsonb_build_object(
          'role_key', ra.role_key,
          'role_name', r.name_ru,
          'cell_id', ra.cell_id,
          'cell_name', c.name,
          'valid_from', ra.valid_from,
          'valid_to', ra.valid_to
        ) order by r.position)
      from public.role_assignment ra
      join public.role r on r.key = ra.role_key
      left join public.cell c on c.id = ra.cell_id
      join public.person p on p.id = ra.person_id
      where ra.person_id = v_person
        and p.status = 'employee'
        and ra.valid_from <= (now() at time zone p.timezone)::date
        and (ra.valid_to is null or ra.valid_to >= (now() at time zone p.timezone)::date)
        and (v_via = 'web' or r.bot_allowed)
    ), '[]'::jsonb),
    'permissions', coalesce((
      select jsonb_agg(pm.key order by pm.position)
      from public.permission pm
      where private.can(pm.key)
    ), '[]'::jsonb),
    'is_staff', private.is_staff(),
    'is_founder', private.is_founder(),
    'web_access', exists (
      select 1
      from private.active_roles() a
      join public.role r on r.key = a.role_key
      where r.web_allowed
    )
  );
end
$$;

revoke all on function public.whoami() from public, anon;
grant execute on function public.whoami() to authenticated;

-- Состояние роли человека на его сегодняшнюю дату: active, ended или future.
-- У бывшего сотрудника (status = 'former') все роли считаются закончившимися: прав у него нет,
-- даже если дата окончания роли не проставлена.
-- Вычисляемое поле для API: /role_assignment?select=*,state
create function public.state(ra public.role_assignment)
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select case
    when p.status <> 'employee' then 'ended'
    when ra.valid_from > (now() at time zone p.timezone)::date then 'future'
    when ra.valid_to is not null and ra.valid_to < (now() at time zone p.timezone)::date then 'ended'
    else 'active'
  end
  from public.person p
  where p.id = ra.person_id
$$;

revoke all on function public.state(public.role_assignment) from public, anon;
grant execute on function public.state(public.role_assignment) to authenticated;
