// Заводит или обновляет тестовые учётные записи по ролям в тестовом проекте Supabase mop-test.
// Запускается только задачей GitHub «Тестовые данные mop-test» (.github/workflows/seed-test.yml).
//
// Переменные окружения (секреты GitHub, агенты их не видят):
//   MOP_TEST_SECRET_KEY      — секретный ключ sb_secret_… проекта mop-test;
//   MOP_TEST_USERS_PASSWORD  — пароль тестовых учётных записей (его знает Founder);
//   MOP_TEST_BOT_PASSWORD    — необязательный: пароль учётной записи бота bot@mop.example. Пока он
//                              не задан, учётная запись бота не заводится.
//
// Учётные записи заводятся через Admin API Supabase Auth с уже подтверждённой почтой: писем никто
// не получает. Привязку к людям MOP и запись бота в bot_account делает tools/seed/link-test-users.sql.

import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PROJECT_REF = 'bndgsvllvpelswvdrrma';

// Должны совпадать с почтами тестовых людей в supabase/seed.sql.
export const TEST_ACCOUNTS = [
  'founder@mop.example',
  'pm@mop.example',
  'teamlead@mop.example',
  'celllead@mop.example',
  'artist@mop.example',
];

// Учётная запись входа бота Discord. Бот — не человек: в TEST_ACCOUNTS её нет, и ни к какому
// человеку она не привязывается. В bot_account её записывает tools/seed/link-test-users.sql.
export const BOT_ACCOUNT = 'bot@mop.example';

const MIN_PASSWORD_LENGTH = 12;

export function checkPassword(password, label = 'Пароль тестовых учётных записей (секрет MOP_TEST_USERS_PASSWORD)') {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    return `${label} должен быть не короче ${MIN_PASSWORD_LENGTH} символов.`;
  }
  if (!/[A-Za-zА-Яа-яЁё]/.test(password) || !/[0-9]/.test(password)) {
    return `${label} должен содержать буквы и цифры.`;
  }
  return null;
}

// Секрет GitHub, которого нет, приходит пустой строкой: пусто и «не задан» — одно и то же.
export function isBotPasswordSet(botPassword) {
  return typeof botPassword === 'string' && botPassword !== '';
}

// Пароль бота: те же правила, что у тестовых учётных записей, и он не совпадает с их паролем.
// Пустой пароль — не ошибка: значит, учётная запись бота пока не нужна.
export function checkBotPassword(botPassword, usersPassword) {
  if (!isBotPasswordSet(botPassword)) return null;
  const weak = checkPassword(botPassword, 'Пароль учётной записи бота (секрет MOP_TEST_BOT_PASSWORD)');
  if (weak) return weak;
  if (botPassword === usersPassword) {
    return 'Секрет MOP_TEST_BOT_PASSWORD не должен совпадать с MOP_TEST_USERS_PASSWORD.';
  }
  return null;
}

export function checkSecretKey(key) {
  if (typeof key !== 'string' || !key.startsWith('sb_secret_')) {
    return 'Секрет MOP_TEST_SECRET_KEY должен быть секретным ключом Supabase, который начинается с sb_secret_.';
  }
  return null;
}

async function admin(secretKey, method, path, body) {
  const response = await fetch(`https://${PROJECT_REF}.supabase.co/auth/v1/admin${path}`, {
    method,
    headers: { apikey: secretKey, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text.slice(0, 200) };
  }
  if (!response.ok) {
    const reason = data?.msg || data?.message || data?.error_description || data?.error || data?.raw || '';
    const error = new Error(`Supabase Auth ответил ${response.status} на ${method} ${path}: ${reason}`);
    error.status = response.status;
    throw error;
  }
  return data;
}

async function findUserByEmail(secretKey, email) {
  for (let page = 1; page <= 50; page += 1) {
    const data = await admin(secretKey, 'GET', `/users?page=${page}&per_page=200`);
    const users = data?.users || [];
    const found = users.find((u) => (u.email || '').toLowerCase() === email);
    if (found) return found;
    if (users.length < 200) return null;
  }
  return null;
}

// Весь ход загрузки. api и out подменяются в тестах; возвращает код выхода.
// Сначала пять тестовых учётных записей, как раньше, и только потом бот: плохой пароль бота не
// мешает завести тестовые учётные записи, но всё равно даёт код выхода 1.
export async function run(env, api = { findUserByEmail, admin }, out = process) {
  const secretKey = env.MOP_TEST_SECRET_KEY;
  const password = env.MOP_TEST_USERS_PASSWORD;
  const botPassword = env.MOP_TEST_BOT_PASSWORD;
  const problems = [checkSecretKey(secretKey), checkPassword(password)].filter(Boolean);
  if (problems.length) {
    for (const p of problems) out.stderr.write(`${p}\n`);
    return 1;
  }

  for (const email of TEST_ACCOUNTS) {
    const existing = await api.findUserByEmail(secretKey, email);
    if (existing) {
      await api.admin(secretKey, 'PUT', `/users/${existing.id}`, { password, email_confirm: true });
      out.stdout.write(`Обновлена учётная запись ${email}\n`);
    } else {
      await api.admin(secretKey, 'POST', '/users', { email, password, email_confirm: true });
      out.stdout.write(`Заведена учётная запись ${email}\n`);
    }
  }

  if (!isBotPasswordSet(botPassword)) {
    out.stdout.write('::notice::Секрет MOP_TEST_BOT_PASSWORD не задан: учётная запись бота не заводится.\n');
    return 0;
  }
  const botProblem = checkBotPassword(botPassword, password);
  if (botProblem) {
    out.stderr.write(`${botProblem} Учётная запись бота не заведена и не обновлена.\n`);
    return 1;
  }
  const bot = await api.findUserByEmail(secretKey, BOT_ACCOUNT);
  if (bot) {
    await api.admin(secretKey, 'PUT', `/users/${bot.id}`, { password: botPassword, email_confirm: true });
    out.stdout.write(`Обновлена учётная запись бота ${BOT_ACCOUNT}\n`);
  } else {
    await api.admin(secretKey, 'POST', '/users', { email: BOT_ACCOUNT, password: botPassword, email_confirm: true });
    out.stdout.write(`Заведена учётная запись бота ${BOT_ACCOUNT}\n`);
  }
  return 0;
}

const isEntryPoint = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isEntryPoint) {
  run(process.env).then((code) => {
    process.exitCode = code;
  }).catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  });
}
