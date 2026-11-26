-- Перевод интерфейса на английский, сторона базы (решение Founder 2026-11-26, бриф редакции 126).
-- База отдаёт коды, а не готовые фразы: тексты для людей лежат в словарях веба и бота по ключам.
--
-- 1. Ошибки, которые база выбрасывает сама, отдают в message стабильный машинный код
--    (нижний регистр, snake_case), в detail — короткое английское пояснение для журналов,
--    в hint — JSON-объект с подставляемыми значениями (только там, где они есть).
--    SQLSTATE (errcode) у каждой ошибки прежний. Список кодов — docs/glossary.md, «Коды ошибок базы».
--    Функции пересоздаются с тем же поведением, тем же security definer (или invoker) и тем же
--    search_path; create or replace сохраняет владельца и права, поэтому grant/revoke не повторяются.
-- 2. Названия встроенных ролей и прав — по-английски. Ключи не меняются: клиент берёт подпись из
--    словаря по ключу, название в базе — запасное (и для будущих ролей, которые заведёт Founder).
--    Столбцы по-прежнему называются name_ru и description_ru: переименование сломало бы API.
-- 3. Названия стран — по-английски. Коды и пояса не меняются.
--
-- У таблиц role, permission и country нет ни триггеров журнала изменений, ни защитных триггеров,
-- поэтому обновление их строк ничего не журналирует и ничем не блокируется.

-- ---------------------------------------------------------------------------------------------
-- Ошибки: коды вместо фраз
-- ---------------------------------------------------------------------------------------------

-- Было: 'Часовой пояс % неизвестен базе'.
create or replace function private.check_person_timezone()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = new.timezone) then
    raise exception 'timezone_unknown'
      using errcode = '22023',
            detail = format('Time zone %s is not known to the database', new.timezone),
            hint = jsonb_build_object('timezone', new.timezone)::text;
  end if;
  return new;
end
$$;

-- Было: 'Нельзя оставить MOP без действующего Founder, который может войти: ...'.
create or replace function private.check_founder_remains()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.role_assignment ra
    join public.person p on p.id = ra.person_id
    join public.person_contact pc on pc.person_id = p.id
    where ra.role_key = 'founder'
      and ra.valid_to is null
      and p.status = 'employee'
      and ra.valid_from <= (now() at time zone p.timezone)::date
      and pc.user_id is not null
  ) then
    raise exception 'last_founder'
      using errcode = '23514',
            detail = 'MOP must keep at least one active open-ended Founder with a linked login: '
              || 'assign the Founder role to another person with a linked login first';
  end if;
  return null;
end
$$;

-- Было: 'Журнал изменений только дописывается: исправлять и удалять записи нельзя'.
create or replace function private.forbid_change_log_edit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'change_log_append_only'
    using errcode = '42501',
          detail = 'The change log is append-only: entries cannot be changed or deleted';
end
$$;

-- Было: 'Категорию статуса изменить нельзя: заведите новый статус в нужной категории'.
create or replace function private.forbid_status_category_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.category <> old.category then
    raise exception 'status_category_fixed'
      using errcode = '23514',
            detail = 'A status category cannot be changed: create a new status in the required category';
  end if;
  return new;
end
$$;

-- Было: 'В категории % должен остаться хотя бы один статус'.
create or replace function private.check_status_categories()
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
    raise exception 'last_status_in_category'
      using errcode = '23514',
            detail = format('Category %s must keep at least one active status', v_missing),
            hint = jsonb_build_object('category', v_missing)::text;
  end if;
  return null;
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Роли и права: английские названия
-- ---------------------------------------------------------------------------------------------

update public.role r
set name_ru = v.name
from (values
  ('artist',    'Artist'),
  ('cell_lead', 'Cell Lead'),
  ('team_lead', 'Team Lead'),
  ('pm',        'PM'),
  ('founder',   'Founder')
) as v (key, name)
where r.key = v.key;

update public.permission p
set name_ru = v.name, description_ru = v.description
from (values
  ('edit_dictionaries', 'Edit dictionaries', 'Statuses, card types, pipelines and their stages'),
  ('manage_projects',   'Manage projects',   'Projects and their lanes')
) as v (key, name, description)
where p.key = v.key;

-- ---------------------------------------------------------------------------------------------
-- Страны: английские названия
-- ---------------------------------------------------------------------------------------------

-- Сгенерировано программой из кодов миграции 20261126100000_core_people_and_roles.sql:
-- new Intl.DisplayNames(['en'], {type: 'region'}).of(code), Node.js v22.13.1 (ICU 76.1, CLDR 46.0).
update public.country c
set name_ru = v.name
from (values
  ('AD', 'Andorra'),
  ('AE', 'United Arab Emirates'),
  ('AF', 'Afghanistan'),
  ('AG', 'Antigua & Barbuda'),
  ('AI', 'Anguilla'),
  ('AL', 'Albania'),
  ('AM', 'Armenia'),
  ('AO', 'Angola'),
  ('AQ', 'Antarctica'),
  ('AR', 'Argentina'),
  ('AS', 'American Samoa'),
  ('AT', 'Austria'),
  ('AU', 'Australia'),
  ('AW', 'Aruba'),
  ('AX', 'Åland Islands'),
  ('AZ', 'Azerbaijan'),
  ('BA', 'Bosnia & Herzegovina'),
  ('BB', 'Barbados'),
  ('BD', 'Bangladesh'),
  ('BE', 'Belgium'),
  ('BF', 'Burkina Faso'),
  ('BG', 'Bulgaria'),
  ('BH', 'Bahrain'),
  ('BI', 'Burundi'),
  ('BJ', 'Benin'),
  ('BL', 'St. Barthélemy'),
  ('BM', 'Bermuda'),
  ('BN', 'Brunei'),
  ('BO', 'Bolivia'),
  ('BQ', 'Caribbean Netherlands'),
  ('BR', 'Brazil'),
  ('BS', 'Bahamas'),
  ('BT', 'Bhutan'),
  ('BW', 'Botswana'),
  ('BY', 'Belarus'),
  ('BZ', 'Belize'),
  ('CA', 'Canada'),
  ('CC', 'Cocos (Keeling) Islands'),
  ('CD', 'Congo - Kinshasa'),
  ('CF', 'Central African Republic'),
  ('CG', 'Congo - Brazzaville'),
  ('CH', 'Switzerland'),
  ('CI', 'Côte d’Ivoire'),
  ('CK', 'Cook Islands'),
  ('CL', 'Chile'),
  ('CM', 'Cameroon'),
  ('CN', 'China'),
  ('CO', 'Colombia'),
  ('CR', 'Costa Rica'),
  ('CU', 'Cuba'),
  ('CV', 'Cape Verde'),
  ('CW', 'Curaçao'),
  ('CX', 'Christmas Island'),
  ('CY', 'Cyprus'),
  ('CZ', 'Czechia'),
  ('DE', 'Germany'),
  ('DJ', 'Djibouti'),
  ('DK', 'Denmark'),
  ('DM', 'Dominica'),
  ('DO', 'Dominican Republic'),
  ('DZ', 'Algeria'),
  ('EC', 'Ecuador'),
  ('EE', 'Estonia'),
  ('EG', 'Egypt'),
  ('EH', 'Western Sahara'),
  ('ER', 'Eritrea'),
  ('ES', 'Spain'),
  ('ET', 'Ethiopia'),
  ('FI', 'Finland'),
  ('FJ', 'Fiji'),
  ('FK', 'Falkland Islands'),
  ('FM', 'Micronesia'),
  ('FO', 'Faroe Islands'),
  ('FR', 'France'),
  ('GA', 'Gabon'),
  ('GB', 'United Kingdom'),
  ('GD', 'Grenada'),
  ('GE', 'Georgia'),
  ('GF', 'French Guiana'),
  ('GG', 'Guernsey'),
  ('GH', 'Ghana'),
  ('GI', 'Gibraltar'),
  ('GL', 'Greenland'),
  ('GM', 'Gambia'),
  ('GN', 'Guinea'),
  ('GP', 'Guadeloupe'),
  ('GQ', 'Equatorial Guinea'),
  ('GR', 'Greece'),
  ('GS', 'South Georgia & South Sandwich Islands'),
  ('GT', 'Guatemala'),
  ('GU', 'Guam'),
  ('GW', 'Guinea-Bissau'),
  ('GY', 'Guyana'),
  ('HK', 'Hong Kong SAR China'),
  ('HN', 'Honduras'),
  ('HR', 'Croatia'),
  ('HT', 'Haiti'),
  ('HU', 'Hungary'),
  ('ID', 'Indonesia'),
  ('IE', 'Ireland'),
  ('IL', 'Israel'),
  ('IM', 'Isle of Man'),
  ('IN', 'India'),
  ('IO', 'British Indian Ocean Territory'),
  ('IQ', 'Iraq'),
  ('IR', 'Iran'),
  ('IS', 'Iceland'),
  ('IT', 'Italy'),
  ('JE', 'Jersey'),
  ('JM', 'Jamaica'),
  ('JO', 'Jordan'),
  ('JP', 'Japan'),
  ('KE', 'Kenya'),
  ('KG', 'Kyrgyzstan'),
  ('KH', 'Cambodia'),
  ('KI', 'Kiribati'),
  ('KM', 'Comoros'),
  ('KN', 'St. Kitts & Nevis'),
  ('KP', 'North Korea'),
  ('KR', 'South Korea'),
  ('KW', 'Kuwait'),
  ('KY', 'Cayman Islands'),
  ('KZ', 'Kazakhstan'),
  ('LA', 'Laos'),
  ('LB', 'Lebanon'),
  ('LC', 'St. Lucia'),
  ('LI', 'Liechtenstein'),
  ('LK', 'Sri Lanka'),
  ('LR', 'Liberia'),
  ('LS', 'Lesotho'),
  ('LT', 'Lithuania'),
  ('LU', 'Luxembourg'),
  ('LV', 'Latvia'),
  ('LY', 'Libya'),
  ('MA', 'Morocco'),
  ('MC', 'Monaco'),
  ('MD', 'Moldova'),
  ('ME', 'Montenegro'),
  ('MF', 'St. Martin'),
  ('MG', 'Madagascar'),
  ('MH', 'Marshall Islands'),
  ('MK', 'North Macedonia'),
  ('ML', 'Mali'),
  ('MM', 'Myanmar (Burma)'),
  ('MN', 'Mongolia'),
  ('MO', 'Macao SAR China'),
  ('MP', 'Northern Mariana Islands'),
  ('MQ', 'Martinique'),
  ('MR', 'Mauritania'),
  ('MS', 'Montserrat'),
  ('MT', 'Malta'),
  ('MU', 'Mauritius'),
  ('MV', 'Maldives'),
  ('MW', 'Malawi'),
  ('MX', 'Mexico'),
  ('MY', 'Malaysia'),
  ('MZ', 'Mozambique'),
  ('NA', 'Namibia'),
  ('NC', 'New Caledonia'),
  ('NE', 'Niger'),
  ('NF', 'Norfolk Island'),
  ('NG', 'Nigeria'),
  ('NI', 'Nicaragua'),
  ('NL', 'Netherlands'),
  ('NO', 'Norway'),
  ('NP', 'Nepal'),
  ('NR', 'Nauru'),
  ('NU', 'Niue'),
  ('NZ', 'New Zealand'),
  ('OM', 'Oman'),
  ('PA', 'Panama'),
  ('PE', 'Peru'),
  ('PF', 'French Polynesia'),
  ('PG', 'Papua New Guinea'),
  ('PH', 'Philippines'),
  ('PK', 'Pakistan'),
  ('PL', 'Poland'),
  ('PM', 'St. Pierre & Miquelon'),
  ('PN', 'Pitcairn Islands'),
  ('PR', 'Puerto Rico'),
  ('PS', 'Palestinian Territories'),
  ('PT', 'Portugal'),
  ('PW', 'Palau'),
  ('PY', 'Paraguay'),
  ('QA', 'Qatar'),
  ('RE', 'Réunion'),
  ('RO', 'Romania'),
  ('RS', 'Serbia'),
  ('RU', 'Russia'),
  ('RW', 'Rwanda'),
  ('SA', 'Saudi Arabia'),
  ('SB', 'Solomon Islands'),
  ('SC', 'Seychelles'),
  ('SD', 'Sudan'),
  ('SE', 'Sweden'),
  ('SG', 'Singapore'),
  ('SH', 'St. Helena'),
  ('SI', 'Slovenia'),
  ('SJ', 'Svalbard & Jan Mayen'),
  ('SK', 'Slovakia'),
  ('SL', 'Sierra Leone'),
  ('SM', 'San Marino'),
  ('SN', 'Senegal'),
  ('SO', 'Somalia'),
  ('SR', 'Suriname'),
  ('SS', 'South Sudan'),
  ('ST', 'São Tomé & Príncipe'),
  ('SV', 'El Salvador'),
  ('SX', 'Sint Maarten'),
  ('SY', 'Syria'),
  ('SZ', 'Eswatini'),
  ('TC', 'Turks & Caicos Islands'),
  ('TD', 'Chad'),
  ('TF', 'French Southern Territories'),
  ('TG', 'Togo'),
  ('TH', 'Thailand'),
  ('TJ', 'Tajikistan'),
  ('TK', 'Tokelau'),
  ('TL', 'Timor-Leste'),
  ('TM', 'Turkmenistan'),
  ('TN', 'Tunisia'),
  ('TO', 'Tonga'),
  ('TR', 'Türkiye'),
  ('TT', 'Trinidad & Tobago'),
  ('TV', 'Tuvalu'),
  ('TW', 'Taiwan'),
  ('TZ', 'Tanzania'),
  ('UA', 'Ukraine'),
  ('UG', 'Uganda'),
  ('UM', 'U.S. Outlying Islands'),
  ('US', 'United States'),
  ('UY', 'Uruguay'),
  ('UZ', 'Uzbekistan'),
  ('VA', 'Vatican City'),
  ('VC', 'St. Vincent & Grenadines'),
  ('VE', 'Venezuela'),
  ('VG', 'British Virgin Islands'),
  ('VI', 'U.S. Virgin Islands'),
  ('VN', 'Vietnam'),
  ('VU', 'Vanuatu'),
  ('WF', 'Wallis & Futuna'),
  ('WS', 'Samoa'),
  ('YE', 'Yemen'),
  ('YT', 'Mayotte'),
  ('ZA', 'South Africa'),
  ('ZM', 'Zambia'),
  ('ZW', 'Zimbabwe')
) as v (code, name)
where c.code = v.code;

-- ---------------------------------------------------------------------------------------------
-- Проверка: справочники целы и без кириллицы
-- ---------------------------------------------------------------------------------------------

do $$
begin
  if (select count(*) from public.country) <> 247
     or (select count(*) from public.country_timezone) <> 418 then
    raise exception 'interface_codes_country_count'
      using detail = 'Expected 247 countries and 418 time zones after the update';
  end if;
  if exists (select 1 from public.country where name_ru ~ '[Ѐ-ӿ]')
     or exists (select 1 from public.role where name_ru ~ '[Ѐ-ӿ]')
     or exists (select 1 from public.permission
                where name_ru ~ '[Ѐ-ӿ]' or description_ru ~ '[Ѐ-ӿ]') then
    raise exception 'interface_codes_cyrillic_left'
      using detail = 'Role, permission or country names still contain Cyrillic';
  end if;
end
$$;
