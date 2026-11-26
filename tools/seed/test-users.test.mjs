import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  TEST_ACCOUNTS,
  BOT_ACCOUNT,
  PROJECT_REF,
  checkPassword,
  checkSecretKey,
  checkBotPassword,
  isBotPasswordSet,
  run,
} from './test-users.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('тестовые учётные записи совпадают с почтами тестовых людей в seed.sql', () => {
  const seed = readFileSync(path.join(root, 'supabase', 'seed.sql'), 'utf8');
  for (const email of TEST_ACCOUNTS) {
    assert.ok(seed.includes(`'${email}'`), `в supabase/seed.sql нет человека с почтой ${email}`);
  }
});

test('привязываются ровно пять тестовых учётных записей, и только с подтверждённой почтой', () => {
  const link = readFileSync(path.join(root, 'tools', 'seed', 'link-test-users.sql'), 'utf8');
  const update = link.slice(link.indexOf('update public.person_contact'), link.indexOf(';', link.indexOf('update public.person_contact')));
  const listed = [...update.matchAll(/'([a-z]+@mop\.example)'/g)].map((match) => match[1]).sort();
  assert.deepEqual(listed, [...TEST_ACCOUNTS].sort());
  assert.ok(!update.includes('like'), 'привязка не идёт по всему домену mop.example');
  assert.ok(update.includes('email_confirmed_at is not null'), 'привязка только с подтверждённой почтой');
});

test('повторная загрузка seed.sql не перезаписывает правки, сделанные при приёмке', () => {
  const seed = readFileSync(path.join(root, 'supabase', 'seed.sql'), 'utf8');
  assert.ok(!/do\s+update/i.test(seed), 'в supabase/seed.sql нет «on conflict … do update»');
});

test('тестовые учётные записи — только в зарезервированном домене mop.example', () => {
  for (const email of TEST_ACCOUNTS) {
    assert.match(email, /^[a-z]+@mop\.example$/);
  }
});

test('загрузка идёт только в тестовый проект mop-test', () => {
  assert.equal(PROJECT_REF, 'bndgsvllvpelswvdrrma');
  const workflow = readFileSync(path.join(root, '.github', 'workflows', 'seed-test.yml'), 'utf8');
  assert.ok(workflow.includes(`PROJECT_REF: ${PROJECT_REF}`), 'задача загрузки проверяет идентификатор mop-test');
  assert.ok(workflow.includes("if: github.ref == 'refs/heads/main'"), 'задача загрузки работает только из main');
});

test('проверка пароля тестовых учётных записей', () => {
  assert.notEqual(checkPassword('short1'), null);
  assert.notEqual(checkPassword('onlyletterslong'), null);
  assert.notEqual(checkPassword('123456789012345'), null);
  assert.equal(checkPassword('Длинный пароль 2026'), null);
  assert.equal(checkPassword('longpassword42'), null);
});

test('проверка секретного ключа', () => {
  assert.notEqual(checkSecretKey(undefined), null);
  assert.notEqual(checkSecretKey('sb_publishable_abc'), null);
  assert.equal(checkSecretKey('sb_secret_abc'), null);
});

test('учётная запись бота — не человек: её нет среди тестовых учётных записей и в seed.sql', () => {
  assert.equal(BOT_ACCOUNT, 'bot@mop.example');
  assert.ok(!TEST_ACCOUNTS.includes(BOT_ACCOUNT));
  const seed = readFileSync(path.join(root, 'supabase', 'seed.sql'), 'utf8');
  assert.ok(!seed.includes(BOT_ACCOUNT), 'в supabase/seed.sql нет человека с почтой бота');
});

// Выдуманные значения: Admin API подменён, в сеть ничего не уходит.
const FAKE_ENV = { MOP_TEST_SECRET_KEY: 'sb_secret_abc', MOP_TEST_USERS_PASSWORD: 'longpassword42' };

function fakeRun(env) {
  const calls = [];
  const api = {
    findUserByEmail: async () => null,
    admin: async (key, method, url, body) => {
      calls.push(body.email);
      return {};
    },
  };
  const text = { stdout: '', stderr: '' };
  const out = {
    stdout: { write: (s) => { text.stdout += s; } },
    stderr: { write: (s) => { text.stderr += s; } },
  };
  return run(env, api, out).then((code) => ({ code, calls, text }));
}

test('без пароля бота: пять учётных записей, бот не заводится, код 0', async () => {
  const { code, calls, text } = await fakeRun({ ...FAKE_ENV, MOP_TEST_BOT_PASSWORD: '' });
  assert.equal(code, 0);
  assert.deepEqual(calls, TEST_ACCOUNTS);
  assert.match(text.stdout, /::notice::Секрет MOP_TEST_BOT_PASSWORD не задан/);
});

test('с паролем бота: сначала пять учётных записей, потом бот', async () => {
  const { code, calls } = await fakeRun({ ...FAKE_ENV, MOP_TEST_BOT_PASSWORD: 'botpassword42' });
  assert.equal(code, 0);
  assert.deepEqual(calls, [...TEST_ACCOUNTS, BOT_ACCOUNT]);
});

test('плохой пароль бота не мешает пяти учётным записям, но даёт код 1 без пароля в тексте', async () => {
  for (const bad of ['weakbot1', 'onlyletterslong', FAKE_ENV.MOP_TEST_USERS_PASSWORD]) {
    const { code, calls, text } = await fakeRun({ ...FAKE_ENV, MOP_TEST_BOT_PASSWORD: bad });
    assert.equal(code, 1);
    assert.deepEqual(calls, TEST_ACCOUNTS, 'пять учётных записей заведены, бот — нет');
    assert.match(text.stderr, /MOP_TEST_BOT_PASSWORD/);
    assert.ok(!text.stderr.includes(bad) && !text.stdout.includes(bad), 'пароль не попадает в журнал');
  }
});

test('пароль бота: пустой — пропуск, иначе те же правила и не совпадает с паролем тестовых учётных записей', () => {
  assert.equal(isBotPasswordSet(undefined), false);
  assert.equal(isBotPasswordSet(''), false);
  assert.equal(isBotPasswordSet('botpassword42'), true);
  assert.equal(checkBotPassword(undefined, 'longpassword42'), null);
  assert.equal(checkBotPassword('', 'longpassword42'), null);
  assert.equal(checkBotPassword('botpassword42', 'longpassword42'), null);
  assert.match(checkBotPassword('short1', 'longpassword42'), /MOP_TEST_BOT_PASSWORD/);
  assert.match(checkBotPassword('onlyletterslong', 'longpassword42'), /MOP_TEST_BOT_PASSWORD/);
  assert.match(checkBotPassword('longpassword42', 'longpassword42'), /не должен совпадать/);
  assert.ok(!checkBotPassword('longpassword42', 'longpassword42').includes('longpassword42'), 'пароль не попадает в текст ошибки');
});

test('бот записывается в bot_account только с подтверждённой почтой и после проверки, что он не привязан к человеку', () => {
  const link = readFileSync(path.join(root, 'tools', 'seed', 'link-test-users.sql'), 'utf8');
  const guard = link.indexOf('bot_login_linked_to_person');
  const insertAt = link.indexOf('insert into public.bot_account');
  assert.ok(guard > 0, 'есть проверка, что бот не привязан к человеку');
  assert.ok(insertAt > guard, 'проверка идёт до записи в bot_account');
  const insert = link.slice(insertAt, link.indexOf(';', insertAt));
  assert.ok(insert.includes(`'${BOT_ACCOUNT}'`));
  assert.ok(insert.includes('email_confirmed_at is not null'));
  assert.ok(insert.includes('on conflict do nothing'));
  assert.ok(!insert.includes('like'), 'в bot_account записывается одна почта, а не домен');
  assert.ok(link.includes('as bot_account_registered'), 'журнал показывает, записан ли бот');
  const gateOpen = link.indexOf('\\if :bot_enabled');
  const gateClose = link.indexOf('\\endif', gateOpen);
  assert.ok(gateOpen > 0 && gateOpen < insertAt && insertAt < gateClose, 'запись в bot_account — только при bot_enabled');
  assert.ok(link.indexOf('\\set bot_enabled 0') < gateOpen, 'по умолчанию бот не записывается');
  assert.ok(!/delete\s+from\s+public\.bot_account/i.test(link), 'без пароля бот из bot_account не удаляется');
});

test('задача загрузки передаёт в psql только признак bot_enabled, а не пароль бота', () => {
  const workflow = readFileSync(path.join(root, '.github', 'workflows', 'seed-test.yml'), 'utf8');
  const linkLine = workflow.split('\n').find((line) => line.includes('-f tools/seed/link-test-users.sql'));
  assert.ok(linkLine.includes('-v bot_enabled="${bot_enabled}"'));
  assert.ok(!linkLine.includes('MOP_TEST_BOT_PASSWORD'));
});

test('задача загрузки: пароль бота необязателен, Discord маскируются до печати', () => {
  const workflow = readFileSync(path.join(root, '.github', 'workflows', 'seed-test.yml'), 'utf8');
  assert.ok(workflow.includes('MOP_TEST_BOT_PASSWORD: ${{ secrets.MOP_TEST_BOT_PASSWORD }}'));
  assert.ok(workflow.includes('::add-mask::'));
  assert.ok(workflow.includes('node tools/seed/gateway-check.mjs'));
  assert.ok(!/^\s*set -[a-z]*x/m.test(workflow), 'команды задачи не печатаются в журнал');
});
