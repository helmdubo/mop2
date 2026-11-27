-- Запись времени, часть C: как база читает время и день работы, которые человек вписал текстом.
-- Правила одни для бота и веба (их нет ни в боте, ни в вебе): время — 1h 40m, 1h40m, 1h, 60m, 420m;
-- день — пусто (сегодня), ГГГГ-ММ-ДД, ДД.ММ.ГГГГ, ДД.ММ. Плюс границы суток по часовому поясу.
-- Функции чистые: «сегодня» и момент передаются явно, поэтому полночь проверяется точно.
begin;

create extension if not exists pgtap with schema extensions;

select plan(56);

create schema t;

-- Код ошибки разбора: 'ok:<результат>' или машинный код.
create function t.minutes(p_text text)
returns text
language plpgsql
as $$
begin
  return 'ok:' || private.parse_minutes(p_text);
exception when others then
  return sqlerrm;
end
$$;

create function t.day(p_text text, p_today date)
returns text
language plpgsql
as $$
begin
  return 'ok:' || private.parse_work_day(p_text, p_today);
exception when others then
  return sqlerrm;
end
$$;

-- ---------------------------------------------------------------------------------------------
-- Время
-- ---------------------------------------------------------------------------------------------

select is(t.minutes('1h 40m'), 'ok:100', '1h 40m — 100 минут');
select is(t.minutes('1h40m'), 'ok:100', '1h40m без пробела');
select is(t.minutes('1H 40M'), 'ok:100', 'регистр не важен');
select is(t.minutes('  7h30m  '), 'ok:450', 'пробелы по краям не мешают');
select is(t.minutes('1 h 40 m'), 'ok:100', 'пробелы между числом и буквой необязательны, но допустимы');
select is(t.minutes('1h'), 'ok:60', '1h');
select is(t.minutes('60m'), 'ok:60', '60m');
select is(t.minutes('420m'), 'ok:420', '420m: минуты без часов могут быть больше 59');
select is(t.minutes('1m'), 'ok:1', 'одна минута — нижняя граница');
select is(t.minutes('24h'), 'ok:1440', '24 часа — верхняя граница');
select is(t.minutes('1440m'), 'ok:1440', '1440m — тоже 24 часа');
select is(t.minutes('23h 59m'), 'ok:1439', '23h 59m');
select is(t.minutes('1h 0m'), 'ok:60', '1h 0m');

select is(t.minutes('1441m'), 'time_too_long', 'больше 24 часов в одной записи — нет');
select is(t.minutes('24h 1m'), 'time_too_long', '24h 1m — нет');
select is(t.minutes('25h'), 'time_too_long', '25h — нет');
select is(t.minutes('0h'), 'time_zero', 'ноль часов — нет');
select is(t.minutes('0m'), 'time_zero', 'ноль минут — нет');
select is(t.minutes('0h 0m'), 'time_zero', '0h 0m — нет');
select is(t.minutes('1h 60m'), 'time_minutes_over_59', 'с часами минут не больше 59');
select is(t.minutes('1h 90m'), 'time_minutes_over_59', '1h 90m — нет');
select is(t.minutes('1.5'), 'time_format_invalid', '1.5 — нет');
select is(t.minutes('1.5h'), 'time_format_invalid', '1.5h — нет');
select is(t.minutes('90'), 'time_format_invalid', 'число без единиц — нет');
select is(t.minutes('два часа'), 'time_format_invalid', 'словами — нет');
select is(t.minutes('40m 1h'), 'time_format_invalid', 'минуты перед часами — нет');
select is(t.minutes(''), 'time_format_invalid', 'пусто — нет');
select is(t.minutes(null), 'time_format_invalid', 'null — нет');
select is(t.minutes('h'), 'time_format_invalid', 'буква без числа — нет');
select is(t.minutes('-1h'), 'time_format_invalid', 'со знаком — нет');
select is(t.minutes('٣h'), 'time_format_invalid', 'цифры не латинские — нет');
select is(t.minutes('99999m'), 'time_format_invalid', 'больше четырёх цифр — формат, а не переполнение');
select is(t.minutes(repeat(' ', 100) || '1h'), 'time_format_invalid', 'очень длинный текст времени не разбирается');
select is(t.minutes(repeat('1', 100000) || 'h'), 'time_format_invalid', 'сто тысяч цифр — тот же ответ');

-- ---------------------------------------------------------------------------------------------
-- День работы
-- ---------------------------------------------------------------------------------------------

select is(t.day(null, '2026-11-26'), 'ok:2026-11-26', 'без дня — сегодня');
select is(t.day('  ', '2026-11-26'), 'ok:2026-11-26', 'пробелы — тоже сегодня');
select is(t.day('2026-11-24', '2026-11-26'), 'ok:2026-11-24', 'ГГГГ-ММ-ДД');
select is(t.day('24.11.2026', '2026-11-26'), 'ok:2026-11-24', 'ДД.ММ.ГГГГ');
select is(t.day('4.1.2026', '2026-11-26'), 'ok:2026-01-04', 'одна цифра в дне и месяце');
select is(t.day('24.11', '2026-11-26'), 'ok:2026-11-24', 'ДД.ММ — этот год');
select is(t.day('26.11', '2026-11-26'), 'ok:2026-11-26', 'ДД.ММ — сегодня');
select is(t.day('30.12', '2027-01-05'), 'ok:2026-12-30', 'после Нового года ДД.ММ декабря — прошлый год');
select is(t.day('2026-11-27', '2026-11-26'), 'work_day_future', 'завтра — нет');
select is(t.day('27.11', '2026-11-26'), 'work_day_future', 'ДД.ММ завтрашнего дня — нет (прошлый год старше 31 дня)');
select is(t.day('2026-02-30', '2026-11-26'), 'work_day_invalid', 'несуществующая дата — нет');
select is(t.day('31.04.2026', '2026-11-26'), 'work_day_invalid', '31 апреля — нет');
select is(t.day('29.02', '2027-01-10'), 'work_day_invalid', '29.02 без года, если ни этот, ни прошлый год не подходят');
select is(t.day('yesterday', '2026-11-26'), 'work_day_invalid', 'словами — нет');
select is(t.day('2026/11/24', '2026-11-26'), 'work_day_invalid', 'другой разделитель — нет');
select is(t.day(repeat(' ', 70) || '2026-11-24', '2026-11-26'), 'work_day_invalid', 'очень длинный текст дня не разбирается');
select is(t.day(repeat('1', 100000), '2026-11-26'), 'work_day_invalid', 'сто тысяч цифр — тот же ответ');

-- ---------------------------------------------------------------------------------------------
-- Границы суток по часовому поясу
-- ---------------------------------------------------------------------------------------------

select is(private.local_day('Europe/Moscow', '2026-02-28 20:59:59+00'), '2026-02-28'::date,
  'в Москве за секунду до полуночи ещё 28 февраля');
select is(private.local_day('Europe/Moscow', '2026-02-28 21:00:00+00'), '2026-03-01'::date,
  'в Москве в полночь уже 1 марта');
select is(private.local_day('Pacific/Kiritimati', '2026-06-01 10:30:00+00'), '2026-06-02'::date,
  'на Киритимати (UTC+14) в этот момент уже 2 июня');
select is(private.local_day('Pacific/Pago_Pago', '2026-06-01 10:30:00+00'), '2026-05-31'::date,
  'в Паго-Паго (UTC−11) в тот же момент ещё 31 мая: «сегодня» одного — «послезавтра» другого');
select is(
  t.day((private.local_day('Pacific/Kiritimati', '2026-06-01 10:30:00+00'))::text,
        private.local_day('Pacific/Pago_Pago', '2026-06-01 10:30:00+00')),
  'work_day_future', 'сегодняшний день Киритимати для человека из Паго-Паго — будущее');

select * from finish();
rollback;
