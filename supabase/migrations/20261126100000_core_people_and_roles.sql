-- Шаг 1 «Ядро», часть 1: люди, ячейки, роли с датами, права-галочки и то, как база узнаёт,
-- кто сейчас работает с ней (веб или бот от имени человека).
--
-- Правила доступа (бриф, «Доступы», и решения Founder 2026-11-25):
--   * Вход сам по себе ничего не открывает: доступ даёт только действующая роль в MOP.
--   * Роль действует с полуночи valid_from до конца дня valid_to (включительно) по часовому поясу человека.
--   * Имена, ячейки и роли видит любой с действующей ролью; почту и Discord — только Founder и сам человек.
--   * Людей, ячейки, роли и галочки прав меняет только Founder (зашито, не настраивается).
--   * Бот действует от имени человека, но через бота работают только роли с bot_allowed (художник, лид ячейки).

create extension if not exists btree_gist with schema extensions;

-- Служебная схема: вспомогательные функции для правил доступа. Через API не открыта.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Справочники ролей и прав
-- ---------------------------------------------------------------------------------------------

-- Роли — строки справочника, а не перечисление в коде: так позже можно добавить свои роли.
create table public.role (
  key text primary key check (key ~ '^[a-z][a-z_]{1,39}$'),
  name_ru text not null,
  is_cell_role boolean not null default false,   -- роль внутри ячейки: требует cell_id
  bot_allowed boolean not null default false,    -- действует ли роль в запросах через бота Discord
  web_allowed boolean not null default true,     -- работает ли роль в вебе (художник — только в Discord)
  position integer not null
);

insert into public.role (key, name_ru, is_cell_role, bot_allowed, web_allowed, position) values
  ('artist',    'Художник',  true,  true,  false, 10),
  ('cell_lead', 'Cell Lead', true,  true,  true,  20),
  ('team_lead', 'Team Lead', false, false, true,  30),
  ('pm',        'PM',        false, false, true,  40),
  ('founder',   'Founder',   false, false, true,  50);

-- Действия, которые Founder включает и выключает для ролей галочками.
-- Видимость, деньги и управление людьми и правами сюда не входят: они зашиты.
create table public.permission (
  key text primary key check (key ~ '^[a-z][a-z_]{1,63}$'),
  name_ru text not null,
  description_ru text not null,
  position integer not null
);

insert into public.permission (key, name_ru, description_ru, position) values
  ('edit_dictionaries', 'Менять справочники', 'Статусы, типы карточек, пайплайны и их стадии', 10),
  ('manage_projects',   'Заводить проекты',   'Проекты и их темы', 20);

create table public.role_permission (
  role_key text not null references public.role (key),
  permission_key text not null references public.permission (key),
  enabled boolean not null default false,
  primary key (role_key, permission_key)
);

-- Стартовая матрица: справочники и проекты меняют Founder, PM и Team Lead (решение Founder 2026-11-25).
insert into public.role_permission (role_key, permission_key, enabled)
select r.key, p.key, r.key in ('founder', 'pm', 'team_lead')
from public.role r cross join public.permission p;

-- ---------------------------------------------------------------------------------------------
-- Страны и часовые пояса (IANA tzdata 2025b, zone.tab; названия по-русски)
-- ---------------------------------------------------------------------------------------------

create table public.country (
  code text primary key check (code ~ '^[A-Z]{2}$'),
  name_ru text not null
);

create table public.country_timezone (
  country_code text not null references public.country (code),
  timezone text not null,
  primary key (country_code, timezone)
);

-- 247 countries, 418 timezones
insert into public.country (code, name_ru) values
  ('AD', 'Андорра'),
  ('AE', 'ОАЭ'),
  ('AF', 'Афганистан'),
  ('AG', 'Антигуа и Барбуда'),
  ('AI', 'Ангилья'),
  ('AL', 'Албания'),
  ('AM', 'Армения'),
  ('AO', 'Ангола'),
  ('AQ', 'Антарктида'),
  ('AR', 'Аргентина'),
  ('AS', 'Американское Самоа'),
  ('AT', 'Австрия'),
  ('AU', 'Австралия'),
  ('AW', 'Аруба'),
  ('AX', 'Аландские о-ва'),
  ('AZ', 'Азербайджан'),
  ('BA', 'Босния и Герцеговина'),
  ('BB', 'Барбадос'),
  ('BD', 'Бангладеш'),
  ('BE', 'Бельгия'),
  ('BF', 'Буркина-Фасо'),
  ('BG', 'Болгария'),
  ('BH', 'Бахрейн'),
  ('BI', 'Бурунди'),
  ('BJ', 'Бенин'),
  ('BL', 'Сен-Бартелеми'),
  ('BM', 'Бермудские о-ва'),
  ('BN', 'Бруней'),
  ('BO', 'Боливия'),
  ('BQ', 'Бонэйр, Синт-Эстатиус и Саба'),
  ('BR', 'Бразилия'),
  ('BS', 'Багамы'),
  ('BT', 'Бутан'),
  ('BW', 'Ботсвана'),
  ('BY', 'Беларусь'),
  ('BZ', 'Белиз'),
  ('CA', 'Канада'),
  ('CC', 'Кокосовые о-ва'),
  ('CD', 'Конго - Киншаса'),
  ('CF', 'Центрально-Африканская Республика'),
  ('CG', 'Конго - Браззавиль'),
  ('CH', 'Швейцария'),
  ('CI', 'Кот-д’Ивуар'),
  ('CK', 'о-ва Кука'),
  ('CL', 'Чили'),
  ('CM', 'Камерун'),
  ('CN', 'Китай'),
  ('CO', 'Колумбия'),
  ('CR', 'Коста-Рика'),
  ('CU', 'Куба'),
  ('CV', 'Кабо-Верде'),
  ('CW', 'Кюрасао'),
  ('CX', 'о-в Рождества'),
  ('CY', 'Кипр'),
  ('CZ', 'Чехия'),
  ('DE', 'Германия'),
  ('DJ', 'Джибути'),
  ('DK', 'Дания'),
  ('DM', 'Доминика'),
  ('DO', 'Доминиканская Республика'),
  ('DZ', 'Алжир'),
  ('EC', 'Эквадор'),
  ('EE', 'Эстония'),
  ('EG', 'Египет'),
  ('EH', 'Западная Сахара'),
  ('ER', 'Эритрея'),
  ('ES', 'Испания'),
  ('ET', 'Эфиопия'),
  ('FI', 'Финляндия'),
  ('FJ', 'Фиджи'),
  ('FK', 'Фолклендские о-ва'),
  ('FM', 'Федеративные Штаты Микронезии'),
  ('FO', 'Фарерские о-ва'),
  ('FR', 'Франция'),
  ('GA', 'Габон'),
  ('GB', 'Великобритания'),
  ('GD', 'Гренада'),
  ('GE', 'Грузия'),
  ('GF', 'Французская Гвиана'),
  ('GG', 'Гернси'),
  ('GH', 'Гана'),
  ('GI', 'Гибралтар'),
  ('GL', 'Гренландия'),
  ('GM', 'Гамбия'),
  ('GN', 'Гвинея'),
  ('GP', 'Гваделупа'),
  ('GQ', 'Экваториальная Гвинея'),
  ('GR', 'Греция'),
  ('GS', 'Южная Георгия и Южные Сандвичевы о-ва'),
  ('GT', 'Гватемала'),
  ('GU', 'Гуам'),
  ('GW', 'Гвинея-Бисау'),
  ('GY', 'Гайана'),
  ('HK', 'Гонконг (САР)'),
  ('HN', 'Гондурас'),
  ('HR', 'Хорватия'),
  ('HT', 'Гаити'),
  ('HU', 'Венгрия'),
  ('ID', 'Индонезия'),
  ('IE', 'Ирландия'),
  ('IL', 'Израиль'),
  ('IM', 'о-в Мэн'),
  ('IN', 'Индия'),
  ('IO', 'Британская территория в Индийском океане'),
  ('IQ', 'Ирак'),
  ('IR', 'Иран'),
  ('IS', 'Исландия'),
  ('IT', 'Италия'),
  ('JE', 'Джерси'),
  ('JM', 'Ямайка'),
  ('JO', 'Иордания'),
  ('JP', 'Япония'),
  ('KE', 'Кения'),
  ('KG', 'Киргизия'),
  ('KH', 'Камбоджа'),
  ('KI', 'Кирибати'),
  ('KM', 'Коморы'),
  ('KN', 'Сент-Китс и Невис'),
  ('KP', 'КНДР'),
  ('KR', 'Республика Корея'),
  ('KW', 'Кувейт'),
  ('KY', 'о-ва Кайман'),
  ('KZ', 'Казахстан'),
  ('LA', 'Лаос'),
  ('LB', 'Ливан'),
  ('LC', 'Сент-Люсия'),
  ('LI', 'Лихтенштейн'),
  ('LK', 'Шри-Ланка'),
  ('LR', 'Либерия'),
  ('LS', 'Лесото'),
  ('LT', 'Литва'),
  ('LU', 'Люксембург'),
  ('LV', 'Латвия'),
  ('LY', 'Ливия'),
  ('MA', 'Марокко'),
  ('MC', 'Монако'),
  ('MD', 'Молдова'),
  ('ME', 'Черногория'),
  ('MF', 'Сен-Мартен'),
  ('MG', 'Мадагаскар'),
  ('MH', 'Маршалловы о-ва'),
  ('MK', 'Северная Македония'),
  ('ML', 'Мали'),
  ('MM', 'Мьянма (Бирма)'),
  ('MN', 'Монголия'),
  ('MO', 'Макао (САР)'),
  ('MP', 'Северные Марианские о-ва'),
  ('MQ', 'Мартиника'),
  ('MR', 'Мавритания'),
  ('MS', 'Монтсеррат'),
  ('MT', 'Мальта'),
  ('MU', 'Маврикий'),
  ('MV', 'Мальдивы'),
  ('MW', 'Малави'),
  ('MX', 'Мексика'),
  ('MY', 'Малайзия'),
  ('MZ', 'Мозамбик'),
  ('NA', 'Намибия'),
  ('NC', 'Новая Каледония'),
  ('NE', 'Нигер'),
  ('NF', 'о-в Норфолк'),
  ('NG', 'Нигерия'),
  ('NI', 'Никарагуа'),
  ('NL', 'Нидерланды'),
  ('NO', 'Норвегия'),
  ('NP', 'Непал'),
  ('NR', 'Науру'),
  ('NU', 'Ниуэ'),
  ('NZ', 'Новая Зеландия'),
  ('OM', 'Оман'),
  ('PA', 'Панама'),
  ('PE', 'Перу'),
  ('PF', 'Французская Полинезия'),
  ('PG', 'Папуа — Новая Гвинея'),
  ('PH', 'Филиппины'),
  ('PK', 'Пакистан'),
  ('PL', 'Польша'),
  ('PM', 'Сен-Пьер и Микелон'),
  ('PN', 'о-ва Питкэрн'),
  ('PR', 'Пуэрто-Рико'),
  ('PS', 'Палестинские территории'),
  ('PT', 'Португалия'),
  ('PW', 'Палау'),
  ('PY', 'Парагвай'),
  ('QA', 'Катар'),
  ('RE', 'Реюньон'),
  ('RO', 'Румыния'),
  ('RS', 'Сербия'),
  ('RU', 'Россия'),
  ('RW', 'Руанда'),
  ('SA', 'Саудовская Аравия'),
  ('SB', 'Соломоновы о-ва'),
  ('SC', 'Сейшельские о-ва'),
  ('SD', 'Судан'),
  ('SE', 'Швеция'),
  ('SG', 'Сингапур'),
  ('SH', 'о-в Св. Елены'),
  ('SI', 'Словения'),
  ('SJ', 'Шпицберген и Ян-Майен'),
  ('SK', 'Словакия'),
  ('SL', 'Сьерра-Леоне'),
  ('SM', 'Сан-Марино'),
  ('SN', 'Сенегал'),
  ('SO', 'Сомали'),
  ('SR', 'Суринам'),
  ('SS', 'Южный Судан'),
  ('ST', 'Сан-Томе и Принсипи'),
  ('SV', 'Сальвадор'),
  ('SX', 'Синт-Мартен'),
  ('SY', 'Сирия'),
  ('SZ', 'Эсватини'),
  ('TC', 'Тёркс и Кайкос'),
  ('TD', 'Чад'),
  ('TF', 'Французские Южные территории'),
  ('TG', 'Того'),
  ('TH', 'Таиланд'),
  ('TJ', 'Таджикистан'),
  ('TK', 'Токелау'),
  ('TL', 'Восточный Тимор'),
  ('TM', 'Туркменистан'),
  ('TN', 'Тунис'),
  ('TO', 'Тонга'),
  ('TR', 'Турция'),
  ('TT', 'Тринидад и Тобаго'),
  ('TV', 'Тувалу'),
  ('TW', 'Тайвань'),
  ('TZ', 'Танзания'),
  ('UA', 'Украина'),
  ('UG', 'Уганда'),
  ('UM', 'Внешние малые о-ва (США)'),
  ('US', 'Соединенные Штаты'),
  ('UY', 'Уругвай'),
  ('UZ', 'Узбекистан'),
  ('VA', 'Ватикан'),
  ('VC', 'Сент-Винсент и Гренадины'),
  ('VE', 'Венесуэла'),
  ('VG', 'Виргинские о-ва (Великобритания)'),
  ('VI', 'Виргинские о-ва (США)'),
  ('VN', 'Вьетнам'),
  ('VU', 'Вануату'),
  ('WF', 'Уоллис и Футуна'),
  ('WS', 'Самоа'),
  ('YE', 'Йемен'),
  ('YT', 'Майотта'),
  ('ZA', 'Южно-Африканская Республика'),
  ('ZM', 'Замбия'),
  ('ZW', 'Зимбабве');

insert into public.country_timezone (country_code, timezone) values
  ('AD', 'Europe/Andorra'),
  ('AE', 'Asia/Dubai'),
  ('AF', 'Asia/Kabul'),
  ('AG', 'America/Antigua'),
  ('AI', 'America/Anguilla'),
  ('AL', 'Europe/Tirane'),
  ('AM', 'Asia/Yerevan'),
  ('AO', 'Africa/Luanda'),
  ('AQ', 'Antarctica/Casey'),
  ('AQ', 'Antarctica/Davis'),
  ('AQ', 'Antarctica/DumontDUrville'),
  ('AQ', 'Antarctica/Mawson'),
  ('AQ', 'Antarctica/McMurdo'),
  ('AQ', 'Antarctica/Palmer'),
  ('AQ', 'Antarctica/Rothera'),
  ('AQ', 'Antarctica/Syowa'),
  ('AQ', 'Antarctica/Troll'),
  ('AQ', 'Antarctica/Vostok'),
  ('AR', 'America/Argentina/Buenos_Aires'),
  ('AR', 'America/Argentina/Catamarca'),
  ('AR', 'America/Argentina/Cordoba'),
  ('AR', 'America/Argentina/Jujuy'),
  ('AR', 'America/Argentina/La_Rioja'),
  ('AR', 'America/Argentina/Mendoza'),
  ('AR', 'America/Argentina/Rio_Gallegos'),
  ('AR', 'America/Argentina/Salta'),
  ('AR', 'America/Argentina/San_Juan'),
  ('AR', 'America/Argentina/San_Luis'),
  ('AR', 'America/Argentina/Tucuman'),
  ('AR', 'America/Argentina/Ushuaia'),
  ('AS', 'Pacific/Pago_Pago'),
  ('AT', 'Europe/Vienna'),
  ('AU', 'Antarctica/Macquarie'),
  ('AU', 'Australia/Adelaide'),
  ('AU', 'Australia/Brisbane'),
  ('AU', 'Australia/Broken_Hill'),
  ('AU', 'Australia/Darwin'),
  ('AU', 'Australia/Eucla'),
  ('AU', 'Australia/Hobart'),
  ('AU', 'Australia/Lindeman'),
  ('AU', 'Australia/Lord_Howe'),
  ('AU', 'Australia/Melbourne'),
  ('AU', 'Australia/Perth'),
  ('AU', 'Australia/Sydney'),
  ('AW', 'America/Aruba'),
  ('AX', 'Europe/Mariehamn'),
  ('AZ', 'Asia/Baku'),
  ('BA', 'Europe/Sarajevo'),
  ('BB', 'America/Barbados'),
  ('BD', 'Asia/Dhaka'),
  ('BE', 'Europe/Brussels'),
  ('BF', 'Africa/Ouagadougou'),
  ('BG', 'Europe/Sofia'),
  ('BH', 'Asia/Bahrain'),
  ('BI', 'Africa/Bujumbura'),
  ('BJ', 'Africa/Porto-Novo'),
  ('BL', 'America/St_Barthelemy'),
  ('BM', 'Atlantic/Bermuda'),
  ('BN', 'Asia/Brunei'),
  ('BO', 'America/La_Paz'),
  ('BQ', 'America/Kralendijk'),
  ('BR', 'America/Araguaina'),
  ('BR', 'America/Bahia'),
  ('BR', 'America/Belem'),
  ('BR', 'America/Boa_Vista'),
  ('BR', 'America/Campo_Grande'),
  ('BR', 'America/Cuiaba'),
  ('BR', 'America/Eirunepe'),
  ('BR', 'America/Fortaleza'),
  ('BR', 'America/Maceio'),
  ('BR', 'America/Manaus'),
  ('BR', 'America/Noronha'),
  ('BR', 'America/Porto_Velho'),
  ('BR', 'America/Recife'),
  ('BR', 'America/Rio_Branco'),
  ('BR', 'America/Santarem'),
  ('BR', 'America/Sao_Paulo'),
  ('BS', 'America/Nassau'),
  ('BT', 'Asia/Thimphu'),
  ('BW', 'Africa/Gaborone'),
  ('BY', 'Europe/Minsk'),
  ('BZ', 'America/Belize'),
  ('CA', 'America/Atikokan'),
  ('CA', 'America/Blanc-Sablon'),
  ('CA', 'America/Cambridge_Bay'),
  ('CA', 'America/Creston'),
  ('CA', 'America/Dawson'),
  ('CA', 'America/Dawson_Creek'),
  ('CA', 'America/Edmonton'),
  ('CA', 'America/Fort_Nelson'),
  ('CA', 'America/Glace_Bay'),
  ('CA', 'America/Goose_Bay'),
  ('CA', 'America/Halifax'),
  ('CA', 'America/Inuvik'),
  ('CA', 'America/Iqaluit'),
  ('CA', 'America/Moncton'),
  ('CA', 'America/Rankin_Inlet'),
  ('CA', 'America/Regina'),
  ('CA', 'America/Resolute'),
  ('CA', 'America/St_Johns'),
  ('CA', 'America/Swift_Current'),
  ('CA', 'America/Toronto'),
  ('CA', 'America/Vancouver'),
  ('CA', 'America/Whitehorse'),
  ('CA', 'America/Winnipeg'),
  ('CC', 'Indian/Cocos'),
  ('CD', 'Africa/Kinshasa'),
  ('CD', 'Africa/Lubumbashi'),
  ('CF', 'Africa/Bangui'),
  ('CG', 'Africa/Brazzaville'),
  ('CH', 'Europe/Zurich'),
  ('CI', 'Africa/Abidjan'),
  ('CK', 'Pacific/Rarotonga'),
  ('CL', 'America/Coyhaique'),
  ('CL', 'America/Punta_Arenas'),
  ('CL', 'America/Santiago'),
  ('CL', 'Pacific/Easter'),
  ('CM', 'Africa/Douala'),
  ('CN', 'Asia/Shanghai'),
  ('CN', 'Asia/Urumqi'),
  ('CO', 'America/Bogota'),
  ('CR', 'America/Costa_Rica'),
  ('CU', 'America/Havana'),
  ('CV', 'Atlantic/Cape_Verde'),
  ('CW', 'America/Curacao'),
  ('CX', 'Indian/Christmas'),
  ('CY', 'Asia/Famagusta'),
  ('CY', 'Asia/Nicosia'),
  ('CZ', 'Europe/Prague'),
  ('DE', 'Europe/Berlin'),
  ('DE', 'Europe/Busingen'),
  ('DJ', 'Africa/Djibouti'),
  ('DK', 'Europe/Copenhagen'),
  ('DM', 'America/Dominica'),
  ('DO', 'America/Santo_Domingo'),
  ('DZ', 'Africa/Algiers'),
  ('EC', 'America/Guayaquil'),
  ('EC', 'Pacific/Galapagos'),
  ('EE', 'Europe/Tallinn'),
  ('EG', 'Africa/Cairo'),
  ('EH', 'Africa/El_Aaiun'),
  ('ER', 'Africa/Asmara'),
  ('ES', 'Africa/Ceuta'),
  ('ES', 'Atlantic/Canary'),
  ('ES', 'Europe/Madrid'),
  ('ET', 'Africa/Addis_Ababa'),
  ('FI', 'Europe/Helsinki'),
  ('FJ', 'Pacific/Fiji'),
  ('FK', 'Atlantic/Stanley'),
  ('FM', 'Pacific/Chuuk'),
  ('FM', 'Pacific/Kosrae'),
  ('FM', 'Pacific/Pohnpei'),
  ('FO', 'Atlantic/Faroe'),
  ('FR', 'Europe/Paris'),
  ('GA', 'Africa/Libreville'),
  ('GB', 'Europe/London'),
  ('GD', 'America/Grenada'),
  ('GE', 'Asia/Tbilisi'),
  ('GF', 'America/Cayenne'),
  ('GG', 'Europe/Guernsey'),
  ('GH', 'Africa/Accra'),
  ('GI', 'Europe/Gibraltar'),
  ('GL', 'America/Danmarkshavn'),
  ('GL', 'America/Nuuk'),
  ('GL', 'America/Scoresbysund'),
  ('GL', 'America/Thule'),
  ('GM', 'Africa/Banjul'),
  ('GN', 'Africa/Conakry'),
  ('GP', 'America/Guadeloupe'),
  ('GQ', 'Africa/Malabo'),
  ('GR', 'Europe/Athens'),
  ('GS', 'Atlantic/South_Georgia'),
  ('GT', 'America/Guatemala'),
  ('GU', 'Pacific/Guam'),
  ('GW', 'Africa/Bissau'),
  ('GY', 'America/Guyana'),
  ('HK', 'Asia/Hong_Kong'),
  ('HN', 'America/Tegucigalpa'),
  ('HR', 'Europe/Zagreb'),
  ('HT', 'America/Port-au-Prince'),
  ('HU', 'Europe/Budapest'),
  ('ID', 'Asia/Jakarta'),
  ('ID', 'Asia/Jayapura'),
  ('ID', 'Asia/Makassar'),
  ('ID', 'Asia/Pontianak'),
  ('IE', 'Europe/Dublin'),
  ('IL', 'Asia/Jerusalem'),
  ('IM', 'Europe/Isle_of_Man'),
  ('IN', 'Asia/Kolkata'),
  ('IO', 'Indian/Chagos'),
  ('IQ', 'Asia/Baghdad'),
  ('IR', 'Asia/Tehran'),
  ('IS', 'Atlantic/Reykjavik'),
  ('IT', 'Europe/Rome'),
  ('JE', 'Europe/Jersey'),
  ('JM', 'America/Jamaica'),
  ('JO', 'Asia/Amman'),
  ('JP', 'Asia/Tokyo'),
  ('KE', 'Africa/Nairobi'),
  ('KG', 'Asia/Bishkek'),
  ('KH', 'Asia/Phnom_Penh'),
  ('KI', 'Pacific/Kanton'),
  ('KI', 'Pacific/Kiritimati'),
  ('KI', 'Pacific/Tarawa'),
  ('KM', 'Indian/Comoro'),
  ('KN', 'America/St_Kitts'),
  ('KP', 'Asia/Pyongyang'),
  ('KR', 'Asia/Seoul'),
  ('KW', 'Asia/Kuwait'),
  ('KY', 'America/Cayman'),
  ('KZ', 'Asia/Almaty'),
  ('KZ', 'Asia/Aqtau'),
  ('KZ', 'Asia/Aqtobe'),
  ('KZ', 'Asia/Atyrau'),
  ('KZ', 'Asia/Oral'),
  ('KZ', 'Asia/Qostanay'),
  ('KZ', 'Asia/Qyzylorda'),
  ('LA', 'Asia/Vientiane'),
  ('LB', 'Asia/Beirut'),
  ('LC', 'America/St_Lucia'),
  ('LI', 'Europe/Vaduz'),
  ('LK', 'Asia/Colombo'),
  ('LR', 'Africa/Monrovia'),
  ('LS', 'Africa/Maseru'),
  ('LT', 'Europe/Vilnius'),
  ('LU', 'Europe/Luxembourg'),
  ('LV', 'Europe/Riga'),
  ('LY', 'Africa/Tripoli'),
  ('MA', 'Africa/Casablanca'),
  ('MC', 'Europe/Monaco'),
  ('MD', 'Europe/Chisinau'),
  ('ME', 'Europe/Podgorica'),
  ('MF', 'America/Marigot'),
  ('MG', 'Indian/Antananarivo'),
  ('MH', 'Pacific/Kwajalein'),
  ('MH', 'Pacific/Majuro'),
  ('MK', 'Europe/Skopje'),
  ('ML', 'Africa/Bamako'),
  ('MM', 'Asia/Yangon'),
  ('MN', 'Asia/Hovd'),
  ('MN', 'Asia/Ulaanbaatar'),
  ('MO', 'Asia/Macau'),
  ('MP', 'Pacific/Saipan'),
  ('MQ', 'America/Martinique'),
  ('MR', 'Africa/Nouakchott'),
  ('MS', 'America/Montserrat'),
  ('MT', 'Europe/Malta'),
  ('MU', 'Indian/Mauritius'),
  ('MV', 'Indian/Maldives'),
  ('MW', 'Africa/Blantyre'),
  ('MX', 'America/Bahia_Banderas'),
  ('MX', 'America/Cancun'),
  ('MX', 'America/Chihuahua'),
  ('MX', 'America/Ciudad_Juarez'),
  ('MX', 'America/Hermosillo'),
  ('MX', 'America/Matamoros'),
  ('MX', 'America/Mazatlan'),
  ('MX', 'America/Merida'),
  ('MX', 'America/Mexico_City'),
  ('MX', 'America/Monterrey'),
  ('MX', 'America/Ojinaga'),
  ('MX', 'America/Tijuana'),
  ('MY', 'Asia/Kuala_Lumpur'),
  ('MY', 'Asia/Kuching'),
  ('MZ', 'Africa/Maputo'),
  ('NA', 'Africa/Windhoek'),
  ('NC', 'Pacific/Noumea'),
  ('NE', 'Africa/Niamey'),
  ('NF', 'Pacific/Norfolk'),
  ('NG', 'Africa/Lagos'),
  ('NI', 'America/Managua'),
  ('NL', 'Europe/Amsterdam'),
  ('NO', 'Europe/Oslo'),
  ('NP', 'Asia/Kathmandu'),
  ('NR', 'Pacific/Nauru'),
  ('NU', 'Pacific/Niue'),
  ('NZ', 'Pacific/Auckland'),
  ('NZ', 'Pacific/Chatham'),
  ('OM', 'Asia/Muscat'),
  ('PA', 'America/Panama'),
  ('PE', 'America/Lima'),
  ('PF', 'Pacific/Gambier'),
  ('PF', 'Pacific/Marquesas'),
  ('PF', 'Pacific/Tahiti'),
  ('PG', 'Pacific/Bougainville'),
  ('PG', 'Pacific/Port_Moresby'),
  ('PH', 'Asia/Manila'),
  ('PK', 'Asia/Karachi'),
  ('PL', 'Europe/Warsaw'),
  ('PM', 'America/Miquelon'),
  ('PN', 'Pacific/Pitcairn'),
  ('PR', 'America/Puerto_Rico'),
  ('PS', 'Asia/Gaza'),
  ('PS', 'Asia/Hebron'),
  ('PT', 'Atlantic/Azores'),
  ('PT', 'Atlantic/Madeira'),
  ('PT', 'Europe/Lisbon'),
  ('PW', 'Pacific/Palau'),
  ('PY', 'America/Asuncion'),
  ('QA', 'Asia/Qatar'),
  ('RE', 'Indian/Reunion'),
  ('RO', 'Europe/Bucharest'),
  ('RS', 'Europe/Belgrade'),
  ('RU', 'Asia/Anadyr'),
  ('RU', 'Asia/Barnaul'),
  ('RU', 'Asia/Chita'),
  ('RU', 'Asia/Irkutsk'),
  ('RU', 'Asia/Kamchatka'),
  ('RU', 'Asia/Khandyga'),
  ('RU', 'Asia/Krasnoyarsk'),
  ('RU', 'Asia/Magadan'),
  ('RU', 'Asia/Novokuznetsk'),
  ('RU', 'Asia/Novosibirsk'),
  ('RU', 'Asia/Omsk'),
  ('RU', 'Asia/Sakhalin'),
  ('RU', 'Asia/Srednekolymsk'),
  ('RU', 'Asia/Tomsk'),
  ('RU', 'Asia/Ust-Nera'),
  ('RU', 'Asia/Vladivostok'),
  ('RU', 'Asia/Yakutsk'),
  ('RU', 'Asia/Yekaterinburg'),
  ('RU', 'Europe/Astrakhan'),
  ('RU', 'Europe/Kaliningrad'),
  ('RU', 'Europe/Kirov'),
  ('RU', 'Europe/Moscow'),
  ('RU', 'Europe/Samara'),
  ('RU', 'Europe/Saratov'),
  ('RU', 'Europe/Ulyanovsk'),
  ('RU', 'Europe/Volgograd'),
  ('RW', 'Africa/Kigali'),
  ('SA', 'Asia/Riyadh'),
  ('SB', 'Pacific/Guadalcanal'),
  ('SC', 'Indian/Mahe'),
  ('SD', 'Africa/Khartoum'),
  ('SE', 'Europe/Stockholm'),
  ('SG', 'Asia/Singapore'),
  ('SH', 'Atlantic/St_Helena'),
  ('SI', 'Europe/Ljubljana'),
  ('SJ', 'Arctic/Longyearbyen'),
  ('SK', 'Europe/Bratislava'),
  ('SL', 'Africa/Freetown'),
  ('SM', 'Europe/San_Marino'),
  ('SN', 'Africa/Dakar'),
  ('SO', 'Africa/Mogadishu'),
  ('SR', 'America/Paramaribo'),
  ('SS', 'Africa/Juba'),
  ('ST', 'Africa/Sao_Tome'),
  ('SV', 'America/El_Salvador'),
  ('SX', 'America/Lower_Princes'),
  ('SY', 'Asia/Damascus'),
  ('SZ', 'Africa/Mbabane'),
  ('TC', 'America/Grand_Turk'),
  ('TD', 'Africa/Ndjamena'),
  ('TF', 'Indian/Kerguelen'),
  ('TG', 'Africa/Lome'),
  ('TH', 'Asia/Bangkok'),
  ('TJ', 'Asia/Dushanbe'),
  ('TK', 'Pacific/Fakaofo'),
  ('TL', 'Asia/Dili'),
  ('TM', 'Asia/Ashgabat'),
  ('TN', 'Africa/Tunis'),
  ('TO', 'Pacific/Tongatapu'),
  ('TR', 'Europe/Istanbul'),
  ('TT', 'America/Port_of_Spain'),
  ('TV', 'Pacific/Funafuti'),
  ('TW', 'Asia/Taipei'),
  ('TZ', 'Africa/Dar_es_Salaam'),
  ('UA', 'Europe/Kyiv'),
  ('UA', 'Europe/Simferopol'),
  ('UG', 'Africa/Kampala'),
  ('UM', 'Pacific/Midway'),
  ('UM', 'Pacific/Wake'),
  ('US', 'America/Adak'),
  ('US', 'America/Anchorage'),
  ('US', 'America/Boise'),
  ('US', 'America/Chicago'),
  ('US', 'America/Denver'),
  ('US', 'America/Detroit'),
  ('US', 'America/Indiana/Indianapolis'),
  ('US', 'America/Indiana/Knox'),
  ('US', 'America/Indiana/Marengo'),
  ('US', 'America/Indiana/Petersburg'),
  ('US', 'America/Indiana/Tell_City'),
  ('US', 'America/Indiana/Vevay'),
  ('US', 'America/Indiana/Vincennes'),
  ('US', 'America/Indiana/Winamac'),
  ('US', 'America/Juneau'),
  ('US', 'America/Kentucky/Louisville'),
  ('US', 'America/Kentucky/Monticello'),
  ('US', 'America/Los_Angeles'),
  ('US', 'America/Menominee'),
  ('US', 'America/Metlakatla'),
  ('US', 'America/New_York'),
  ('US', 'America/Nome'),
  ('US', 'America/North_Dakota/Beulah'),
  ('US', 'America/North_Dakota/Center'),
  ('US', 'America/North_Dakota/New_Salem'),
  ('US', 'America/Phoenix'),
  ('US', 'America/Sitka'),
  ('US', 'America/Yakutat'),
  ('US', 'Pacific/Honolulu'),
  ('UY', 'America/Montevideo'),
  ('UZ', 'Asia/Samarkand'),
  ('UZ', 'Asia/Tashkent'),
  ('VA', 'Europe/Vatican'),
  ('VC', 'America/St_Vincent'),
  ('VE', 'America/Caracas'),
  ('VG', 'America/Tortola'),
  ('VI', 'America/St_Thomas'),
  ('VN', 'Asia/Ho_Chi_Minh'),
  ('VU', 'Pacific/Efate'),
  ('WF', 'Pacific/Wallis'),
  ('WS', 'Pacific/Apia'),
  ('YE', 'Asia/Aden'),
  ('YT', 'Indian/Mayotte'),
  ('ZA', 'Africa/Johannesburg'),
  ('ZM', 'Africa/Lusaka'),
  ('ZW', 'Africa/Harare');

-- ---------------------------------------------------------------------------------------------
-- Люди и ячейки
-- ---------------------------------------------------------------------------------------------

-- Человек. Сотрудник и (позже) кандидат — одна запись с разным статусом.
create table public.person (
  id uuid primary key default gen_random_uuid(),
  display_name text not null check (length(btrim(display_name)) between 1 and 200),
  status text not null default 'employee' check (status in ('employee', 'former')),
  country_code text not null,
  timezone text not null,
  created_at timestamptz not null default now(),
  foreign key (country_code, timezone) references public.country_timezone (country_code, timezone)
);

-- Контакты человека отдельно от карточки: их видят только Founder и сам человек.
-- user_id — учётная запись входа (Supabase Auth). Её ставит только привязка входа через Google
-- или загрузка тестовых данных; вручную через API не меняется.
create table public.person_contact (
  person_id uuid primary key references public.person (id),
  email text check (email is null or email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  discord_user_id text check (discord_user_id is null or discord_user_id ~ '^[0-9]{17,20}$'),
  user_id uuid unique references auth.users (id) on delete set null
);

create unique index person_contact_email_key on public.person_contact (lower(email));
create unique index person_contact_discord_key on public.person_contact (discord_user_id);

-- Учётные записи входа, под которыми работает бот Discord (заводит Founder).
create table public.bot_account (
  user_id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 100)
);

create table public.cell (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 100),
  is_archived boolean not null default false,
  created_at timestamptz not null default now()
);

create unique index cell_name_key on public.cell (lower(name));

-- Роль человека с датами действия. valid_to — последний день действия включительно; пусто — бессрочно.
create table public.role_assignment (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.person (id),
  role_key text not null references public.role (key),
  cell_id uuid references public.cell (id),
  valid_from date not null,
  valid_to date,
  note text check (note is null or length(note) <= 500),
  created_at timestamptz not null default now(),
  check (valid_to is null or valid_to >= valid_from),
  -- Художник и лид ячейки всегда в ячейке; остальные роли — без ячейки.
  check ((role_key in ('artist', 'cell_lead')) = (cell_id is not null)),
  -- Одна и та же роль у человека не пересекается по датам сама с собой.
  constraint role_assignment_no_overlap exclude using gist (
    person_id with =,
    role_key with =,
    (coalesce(cell_id, '00000000-0000-0000-0000-000000000000'::uuid)) with =,
    (daterange(valid_from, valid_to, '[]')) with &&
  ),
  -- Человек в каждый момент состоит не больше чем в одной ячейке (художником или лидом).
  constraint role_assignment_one_cell_at_a_time exclude using gist (
    person_id with =,
    (daterange(valid_from, valid_to, '[]')) with &&
  ) where (role_key in ('artist', 'cell_lead')),
  -- У ячейки в каждый момент не больше одного лида.
  constraint role_assignment_one_lead_per_cell exclude using gist (
    cell_id with =,
    (daterange(valid_from, valid_to, '[]')) with &&
  ) where (role_key = 'cell_lead')
);

create index role_assignment_person_idx on public.role_assignment (person_id);
create index role_assignment_cell_idx on public.role_assignment (cell_id);

-- ---------------------------------------------------------------------------------------------
-- Кто сейчас работает с базой
-- ---------------------------------------------------------------------------------------------

-- Канал запроса: 'bot' — учётная запись бота, 'web' — любая другая вошедшая, null — без входа.
create function private.request_via()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when auth.uid() is null then null
    when exists (select 1 from public.bot_account b where b.user_id = auth.uid()) then 'bot'
    else 'web'
  end
$$;

-- Человек, от имени которого идёт запрос.
--   web: человек, к которому привязана учётная запись входа.
--   bot: человек, чей Discord указан в заголовке x-mop-discord-user-id (заголовок учитывается
--        только для учётной записи бота; у остальных он игнорируется).
create function private.current_person_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case private.request_via()
    when 'web' then (
      select pc.person_id from public.person_contact pc where pc.user_id = auth.uid()
    )
    when 'bot' then (
      select pc.person_id
      from public.person_contact pc
      where pc.discord_user_id = nullif(btrim(
        (nullif(current_setting('request.headers', true), '')::json ->> 'x-mop-discord-user-id')
      ), '')
    )
  end
$$;

-- Сегодняшняя дата по часовому поясу человека.
create function private.person_today(p_person_id uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select (now() at time zone p.timezone)::date from public.person p where p.id = p_person_id
$$;

-- Действующие сегодня роли текущего человека. Бывший сотрудник ролей не имеет.
-- Через бота учитываются только роли с bot_allowed.
create function private.active_roles()
returns table (role_key text, cell_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select p.id, (now() at time zone p.timezone)::date as today
    from public.person p
    where p.id = private.current_person_id() and p.status = 'employee'
  )
  select ra.role_key, ra.cell_id
  from me
  join public.role_assignment ra on ra.person_id = me.id
  join public.role r on r.key = ra.role_key
  where ra.valid_from <= me.today
    and (ra.valid_to is null or ra.valid_to >= me.today)
    and (private.request_via() = 'web' or r.bot_allowed)
$$;

create function private.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.active_roles())
$$;

create function private.has_role(p_role_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.active_roles() a where a.role_key = p_role_key)
$$;

create function private.is_founder()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_role('founder')
$$;

-- Включено ли действие хотя бы для одной действующей роли текущего человека.
create function private.can(p_permission_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from private.active_roles() a
    join public.role_permission rp on rp.role_key = a.role_key
    where rp.permission_key = p_permission_key and rp.enabled
  )
$$;

revoke all on function private.request_via() from public;
revoke all on function private.current_person_id() from public;
revoke all on function private.person_today(uuid) from public;
revoke all on function private.active_roles() from public;
revoke all on function private.is_staff() from public;
revoke all on function private.has_role(text) from public;
revoke all on function private.is_founder() from public;
revoke all on function private.can(text) from public;
grant execute on function private.request_via() to authenticated, service_role;
grant execute on function private.current_person_id() to authenticated, service_role;
grant execute on function private.person_today(uuid) to authenticated, service_role;
grant execute on function private.active_roles() to authenticated, service_role;
grant execute on function private.is_staff() to authenticated, service_role;
grant execute on function private.has_role(text) to authenticated, service_role;
grant execute on function private.is_founder() to authenticated, service_role;
grant execute on function private.can(text) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Проверки данных
-- ---------------------------------------------------------------------------------------------

-- Часовой пояс должен быть известен этой базе: иначе «сегодня» человека не посчитать.
create function private.check_person_timezone()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = new.timezone) then
    raise exception 'Часовой пояс % неизвестен базе', new.timezone using errcode = '22023';
  end if;
  return new;
end
$$;

create trigger person_check_timezone
before insert or update of timezone on public.person
for each row execute function private.check_person_timezone();

-- Смена почты отвязывает учётную запись входа: привязка пройдёт заново по новой почте.
create function private.reset_login_on_email_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email is distinct from old.email then
    new.user_id := null;
  end if;
  return new;
end
$$;

create trigger person_contact_reset_login
before update of email on public.person_contact
for each row execute function private.reset_login_on_email_change();

-- В MOP всегда остаётся хотя бы один действующий бессрочный Founder, который может войти
-- (к нему привязана учётная запись входа): иначе некому управлять людьми и правами, а руками
-- базу не чинят. Проверка срабатывает, когда меняется или удаляется роль Founder, меняется статус
-- человека или отвязывается вход (например, Founder сменил себе почту с опечаткой).
create function private.check_founder_remains()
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
    raise exception 'Нельзя оставить MOP без действующего Founder, который может войти: сначала назначьте роль Founder другому человеку с привязанным входом'
      using errcode = '23514';
  end if;
  return null;
end
$$;

create constraint trigger role_assignment_founder_remains
after update or delete on public.role_assignment
deferrable initially deferred
for each row
when (old.role_key = 'founder')
execute function private.check_founder_remains();

create constraint trigger person_founder_remains
after update of status, timezone on public.person
deferrable initially deferred
for each row
when (old.status = 'employee')
execute function private.check_founder_remains();

create constraint trigger person_contact_founder_remains
after update or delete on public.person_contact
deferrable initially deferred
for each row
when (old.user_id is not null)
execute function private.check_founder_remains();

-- ---------------------------------------------------------------------------------------------
-- Права доступа (RLS). По умолчанию закрыто; anon не получает ничего.
-- ---------------------------------------------------------------------------------------------

alter table public.role enable row level security;
alter table public.permission enable row level security;
alter table public.role_permission enable row level security;
alter table public.country enable row level security;
alter table public.country_timezone enable row level security;
alter table public.person enable row level security;
alter table public.person_contact enable row level security;
alter table public.bot_account enable row level security;
alter table public.cell enable row level security;
alter table public.role_assignment enable row level security;

revoke all on public.role, public.permission, public.role_permission, public.country,
  public.country_timezone, public.person, public.person_contact, public.bot_account, public.cell,
  public.role_assignment
  from anon, authenticated;

-- Справочники ролей, прав, стран: читает любой с действующей ролью, не меняет никто.
grant select on public.role, public.permission, public.country, public.country_timezone to authenticated;
create policy role_select on public.role for select to authenticated using ((select private.is_staff()));
create policy permission_select on public.permission for select to authenticated using ((select private.is_staff()));
create policy country_select on public.country for select to authenticated using ((select private.is_staff()));
create policy country_timezone_select on public.country_timezone for select to authenticated
  using ((select private.is_staff()));

-- Матрица прав: видят все с ролью, галочки переключает только Founder.
grant select on public.role_permission to authenticated;
grant update (enabled) on public.role_permission to authenticated;
create policy role_permission_select on public.role_permission for select to authenticated
  using ((select private.is_staff()));
create policy role_permission_update on public.role_permission for update to authenticated
  using ((select private.is_founder())) with check ((select private.is_founder()));

-- Люди: видят все с ролью; заводит и меняет Founder; удалять нельзя никому.
grant select, insert on public.person to authenticated;
grant update (display_name, status, country_code, timezone) on public.person to authenticated;
create policy person_select on public.person for select to authenticated using ((select private.is_staff()));
create policy person_insert on public.person for insert to authenticated with check ((select private.is_founder()));
create policy person_update on public.person for update to authenticated
  using ((select private.is_founder())) with check ((select private.is_founder()));

-- Контакты: Founder и сам человек видят. Сам — только пока у него есть действующая роль, а через бота —
-- только с ролью, которая работает через бота. Founder вписывает почту и Discord. user_id через API не меняется.
grant select on public.person_contact to authenticated;
grant insert (person_id, email, discord_user_id) on public.person_contact to authenticated;
grant update (email, discord_user_id) on public.person_contact to authenticated;
create policy person_contact_select on public.person_contact for select to authenticated
  using ((select private.is_founder())
    or (person_id = (select private.current_person_id()) and (select private.is_staff())));
create policy person_contact_insert on public.person_contact for insert to authenticated
  with check ((select private.is_founder()));
create policy person_contact_update on public.person_contact for update to authenticated
  using ((select private.is_founder())) with check ((select private.is_founder()));

-- Учётные записи бота: только Founder.
grant select, insert, delete on public.bot_account to authenticated;
create policy bot_account_select on public.bot_account for select to authenticated using ((select private.is_founder()));
create policy bot_account_insert on public.bot_account for insert to authenticated
  with check ((select private.is_founder()));
create policy bot_account_delete on public.bot_account for delete to authenticated using ((select private.is_founder()));

-- Ячейки: видят все с ролью, меняет Founder, не удаляются (только в архив).
grant select, insert on public.cell to authenticated;
grant update (name, is_archived) on public.cell to authenticated;
create policy cell_select on public.cell for select to authenticated using ((select private.is_staff()));
create policy cell_insert on public.cell for insert to authenticated with check ((select private.is_founder()));
create policy cell_update on public.cell for update to authenticated
  using ((select private.is_founder())) with check ((select private.is_founder()));

-- Роли людей: видят все с ролью; назначает и меняет Founder. Удалить можно только роль,
-- которая ещё не началась; начавшуюся закрывают датой окончания, история остаётся.
-- У назначенной роли меняются только дата окончания и заметка: человека, роль, ячейку и начало
-- не переписать (иначе можно сдвинуть начало в будущее и удалить прошлую роль).
grant select, insert, delete on public.role_assignment to authenticated;
grant update (valid_to, note) on public.role_assignment to authenticated;
create policy role_assignment_select on public.role_assignment for select to authenticated
  using ((select private.is_staff()));
create policy role_assignment_insert on public.role_assignment for insert to authenticated
  with check ((select private.is_founder()));
create policy role_assignment_update on public.role_assignment for update to authenticated
  using ((select private.is_founder())) with check ((select private.is_founder()));
create policy role_assignment_delete on public.role_assignment for delete to authenticated
  using ((select private.is_founder()) and valid_from > private.person_today(person_id));
