// Проверка шлюза Supabase для бота Discord на тестовом проекте mop-test: доходит ли до базы заголовок
// x-mop-discord-user-id, когда API вызывает учётная запись бота, и находит ли база по нему человека.
// Discord для этого не нужен: скрипт сам входит учётной записью бота и вызывает public.whoami().
// Запускается только задачей GitHub «Тестовые данные mop-test» (.github/workflows/seed-test.yml).
//
// Переменные окружения:
//   MOP_TEST_BOT_PASSWORD          — пароль учётной записи бота bot@mop.example (секрет GitHub);
//   MOP_TEST_USERS_PASSWORD        — пароль тестовых учётных записей по ролям (секрет GitHub);
//   MOP_CHECK_ARTIST_DISCORD_ID    — Discord тестового художника,
//   MOP_CHECK_FOUNDER_DISCORD_ID   — Discord тестового Founder,
//   MOP_CHECK_CELLLEAD_DISCORD_ID  — Discord тестового лида ячейки.
// Discord берутся из базы, а не из репозитория: Founder заменит выдуманные Discord тестовых людей
// на настоящие, и они не должны попасть ни в репозиторий, ни в открытый журнал задачи.
//
// Скрипт никогда не печатает Discord, токены, пароли и тела ответов: только названия проверок,
// итог, коды HTTP и коды ошибок Supabase. Код выхода 1 — хотя бы одна проверка не прошла или ни одна
// проверка, доказывающая доставку заголовка (a или c), не прошла.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROJECT_REF, BOT_ACCOUNT, isBotPasswordSet } from './test-users.mjs';

export const SUPABASE_URL = `https://${PROJECT_REF}.supabase.co`;

// Публикуемый ключ mop-test. Он не секретный: тот же, что в web/src/config.ts, и так попадает в
// браузер каждого пользователя. Совпадение с web/src/config.ts проверяет тест.
export const PUBLISHABLE_KEY = 'sb_publishable_M3TSANfYyzMnCig1B9ee6A_VZkgmtFn';

export const DISCORD_HEADER = 'x-mop-discord-user-id';

// Тестовые люди и учётная запись из supabase/seed.sql.
export const ARTIST_ACCOUNT = 'artist@mop.example';
export const ARTIST_PERSON_ID = '10000000-0000-4000-8000-000000000005';
export const FOUNDER_PERSON_ID = '10000000-0000-4000-8000-000000000001';

export const CHECKS = {
  botArtist: 'bot-with-artist-header',
  botNoHeader: 'bot-without-header',
  botFounder: 'bot-with-founder-header',
  webIgnoresHeader: 'web-ignores-header',
};

const pass = () => ({ ok: true });
const fail = (reason) => ({ ok: false, reason });

// Код ошибки Supabase печатается, только если он похож на код, а не на фразу или чужие данные.
// Длинный ряд цифр отбрасывается: так выглядит Discord.
export function safeCode(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(value) && !/[0-9]{10,}/.test(value)
    ? value
    : null;
}

// Короткая причина для неудачного ответа: код HTTP и, если есть, код ошибки Supabase.
export function describeHttpFailure(response) {
  const status = Number.isInteger(response?.status) ? response.status : 'none';
  const body = response?.body;
  const code = body && typeof body === 'object'
    ? safeCode(body.code) || safeCode(body.error_code) || safeCode(body.error)
    : null;
  return code ? `HTTP ${status}, code ${code}` : `HTTP ${status}`;
}

// Общая часть всех проверок: ответ whoami() есть и это объект.
function whoamiBody(response) {
  if (!response || response.status !== 200) return { error: describeHttpFailure(response) };
  const body = response.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'whoami() returned no object (signed-in user not seen by the database)' };
  }
  return { body };
}

const roleKeys = (body) => (Array.isArray(body.roles) ? body.roles.map((r) => r?.role_key) : null);
const personId = (body) => (body.person && typeof body.person === 'object' ? body.person.id : null);

// Если via не 'bot', учётная запись бота не записана в bot_account: заголовок тут ни при чём.
function requireBot(body) {
  if (body.via === 'bot') return null;
  return body.via === 'web'
    ? 'database sees the bot as a web user: bot login is not registered in public.bot_account'
    : 'unexpected via value';
}

// a. Бот с заголовком тестового художника → база видит бота и находит художника. Роль не
// проверяется: Founder при приёмке может закрыть её или уволить человека, к шлюзу это не относится.
export function verdictBotArtist(response) {
  const { body, error } = whoamiBody(response);
  if (error) return fail(error);
  const notBot = requireBot(body);
  if (notBot) return fail(notBot);
  if (body.person == null) {
    return fail(`header ${DISCORD_HEADER} did not reach the database (bot request resolved to no person)`);
  }
  if (personId(body) !== ARTIST_PERSON_ID) return fail('header resolved to a different person than the test artist');
  return pass();
}

// b. Бот без заголовка → база видит бота, но не человека, и ролей нет.
export function verdictBotNoHeader(response) {
  const { body, error } = whoamiBody(response);
  if (error) return fail(error);
  const notBot = requireBot(body);
  if (notBot) return fail(notBot);
  if (body.person != null) return fail('bot without header resolved to a person');
  const roles = roleKeys(body);
  if (!roles || roles.length !== 0) return fail('bot without header has roles');
  return pass();
}

// c. Бот с заголовком тестового Founder → человек найден, но прав Founder через Discord нет.
// Человек должен найтись: иначе проверка прошла бы и тогда, когда заголовок до базы не доходит.
// Другие роли не мешают: если у того же человека есть роль, разрешённая боту, база права её вернуть.
export function verdictBotFounder(response) {
  const { body, error } = whoamiBody(response);
  if (error) return fail(error);
  const notBot = requireBot(body);
  if (notBot) return fail(notBot);
  if (body.person == null) {
    return fail(`header ${DISCORD_HEADER} did not reach the database (bot request resolved to no person)`);
  }
  if (personId(body) !== FOUNDER_PERSON_ID) return fail('header resolved to a different person than the test Founder');
  const roles = roleKeys(body);
  if (!roles) return fail('whoami() returned no roles list');
  if (roles.includes('founder')) return fail('founder role works through the bot');
  if (body.is_founder !== false) return fail('Founder rights work through the bot');
  return pass();
}

// d. Обычная учётная запись (тестовый художник в вебе) с заголовком лида ячейки → заголовок
// игнорируется: база видит веб и самого художника.
export function verdictWebIgnoresHeader(response) {
  const { body, error } = whoamiBody(response);
  if (error) return fail(error);
  if (body.via !== 'web') return fail('normal login is not seen as web');
  if (body.person == null) return fail('normal login resolved to no person (test login not linked)');
  if (personId(body) !== ARTIST_PERSON_ID) return fail('header changed the person for a non-bot login');
  return pass();
}

// Строка итога. Последней защитой из неё вырезаются все переданные секретные значения.
export function formatLine(name, verdict, secrets = []) {
  let line;
  if (verdict.skip) line = `SKIP ${name}: ${verdict.reason}`;
  else if (verdict.ok) line = `PASS ${name}`;
  else line = `FAIL ${name}: ${verdict.reason}`;
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret.length > 0) line = line.split(secret).join('***');
  }
  return line;
}

// Проверки, которые доказывают, что заголовок доходит до базы. Проверки b и d проходят и тогда,
// когда шлюз заголовок отбрасывает, поэтому зелёный итог требует PASS хотя бы у одной из этих.
export const HEADER_PROVING_CHECKS = [CHECKS.botArtist, CHECKS.botFounder];

export const NOT_PROVEN_LINE =
  `NOT PROVEN: delivery of header ${DISCORD_HEADER} to the database was not proven (no header-proving check passed)`;

// Итог запуска по вердиктам { имя проверки: вердикт }. Код 1 — есть FAIL или доставка заголовка
// не доказана; в последнем случае к выводу добавляется строка NOT_PROVEN_LINE.
export function summarize(verdicts) {
  const entries = Object.entries(verdicts);
  const anyFailed = entries.some(([, v]) => !v.ok && !v.skip);
  const proven = HEADER_PROVING_CHECKS.some((name) => verdicts[name]?.ok === true);
  return {
    exitCode: anyFailed || !proven ? 1 : 0,
    lines: proven ? [] : [NOT_PROVEN_LINE],
  };
}

async function request(url, { headers, body }) {
  const response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
  const text = await response.text();
  let parsed;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  return { status: response.status, body: parsed };
}

async function signIn(email, password) {
  const response = await request(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    headers: { apikey: PUBLISHABLE_KEY, 'Content-Type': 'application/json' },
    body: { email, password },
  });
  const token = response.status === 200 ? response.body?.access_token : null;
  return typeof token === 'string' && token ? { token } : { error: `sign-in failed: ${describeHttpFailure(response)}` };
}

async function whoami(token, discordId) {
  const headers = {
    apikey: PUBLISHABLE_KEY,
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
  if (discordId) headers[DISCORD_HEADER] = discordId;
  try {
    return await request(`${SUPABASE_URL}/rest/v1/rpc/whoami`, { headers, body: {} });
  } catch {
    return { status: null, body: null };
  }
}

async function main() {
  const botPassword = process.env.MOP_TEST_BOT_PASSWORD;
  const usersPassword = process.env.MOP_TEST_USERS_PASSWORD || '';
  if (!isBotPasswordSet(botPassword)) {
    process.stdout.write('::notice::Секрет MOP_TEST_BOT_PASSWORD не задан: проверка шлюза для бота пропущена.\n');
    return;
  }
  const ids = {
    artist: process.env.MOP_CHECK_ARTIST_DISCORD_ID || '',
    founder: process.env.MOP_CHECK_FOUNDER_DISCORD_ID || '',
    cellLead: process.env.MOP_CHECK_CELLLEAD_DISCORD_ID || '',
  };
  const secrets = [botPassword, usersPassword, ids.artist, ids.founder, ids.cellLead];
  const verdicts = {};
  const report = (name, verdict) => {
    verdicts[name] = verdict;
    process.stdout.write(`${formatLine(name, verdict, secrets)}\n`);
  };
  const skip = (variable) => ({ skip: true, reason: `${variable} is empty` });

  const bot = await signIn(BOT_ACCOUNT, botPassword).catch(() => ({ error: 'sign-in failed: no response' }));
  if (bot.token) secrets.push(bot.token);
  const botChecks = [
    [CHECKS.botArtist, ids.artist, 'MOP_CHECK_ARTIST_DISCORD_ID', verdictBotArtist],
    [CHECKS.botNoHeader, null, null, verdictBotNoHeader],
    [CHECKS.botFounder, ids.founder, 'MOP_CHECK_FOUNDER_DISCORD_ID', verdictBotFounder],
  ];
  for (const [name, discordId, variable, verdict] of botChecks) {
    if (variable && !discordId) report(name, skip(variable));
    else if (bot.error) report(name, fail(`bot ${bot.error}`));
    else report(name, verdict(await whoami(bot.token, discordId)));
  }

  if (!ids.cellLead) {
    report(CHECKS.webIgnoresHeader, skip('MOP_CHECK_CELLLEAD_DISCORD_ID'));
  } else {
    const web = await signIn(ARTIST_ACCOUNT, usersPassword).catch(() => ({ error: 'sign-in failed: no response' }));
    if (web.token) secrets.push(web.token);
    if (web.error) report(CHECKS.webIgnoresHeader, fail(`test artist ${web.error}`));
    else report(CHECKS.webIgnoresHeader, verdictWebIgnoresHeader(await whoami(web.token, ids.cellLead)));
  }

  const summary = summarize(verdicts);
  for (const line of summary.lines) process.stdout.write(`${line}\n`);
  process.exitCode = summary.exitCode;
}

const isEntryPoint = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isEntryPoint) {
  main().catch(() => {
    // Текст исключения может содержать данные запроса, поэтому не печатается.
    process.stderr.write('Gateway check stopped with an unexpected error.\n');
    process.exit(1);
  });
}
