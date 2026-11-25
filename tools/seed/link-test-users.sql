-- Привязывает тестовые учётные записи входа (почта и пароль) к тестовым людям MOP.
-- Только для mop-test и только для выдуманных почт в домене mop.example: настоящие люди
-- привязываются сами при первом входе через Google (см. private.link_google_login).
-- Запускается задачей GitHub «Тестовые данные mop-test» после tools/seed/test-users.mjs.

-- Привязываются только пять тестовых учётных записей с подтверждённой почтой: чужая регистрация
-- на другую почту в домене mop.example ни к кому не привяжется.
update public.person_contact pc
set user_id = u.id
from auth.users u
where lower(u.email) = lower(pc.email)
  and lower(pc.email) in (
    'founder@mop.example', 'pm@mop.example', 'teamlead@mop.example', 'celllead@mop.example', 'artist@mop.example'
  )
  and u.email_confirmed_at is not null
  and pc.user_id is distinct from u.id;

select pc.email, (pc.user_id is not null) as linked
from public.person_contact pc
where lower(pc.email) in (
  'founder@mop.example', 'pm@mop.example', 'teamlead@mop.example', 'celllead@mop.example', 'artist@mop.example'
)
order by pc.email;
