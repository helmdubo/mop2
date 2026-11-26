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

test('test-users.mjs заводит учётную запись бота, только если задан её пароль', () => {
  const source = readFileSync(path.join(root, 'tools', 'seed', 'test-users.mjs'), 'utf8');
  const main = source.slice(source.indexOf('async function main()'));
  assert.ok(main.includes('findUserByEmail(secretKey, BOT_ACCOUNT)'), 'main() ищет учётную запись бота');
  assert.ok(main.includes('email: BOT_ACCOUNT, password: botPassword, email_confirm: true'), 'main() заводит бота');
  assert.ok(main.includes('password: botPassword, email_confirm: true'), 'main() обновляет пароль бота');
  assert.ok(main.includes('::notice::Секрет MOP_TEST_BOT_PASSWORD не задан'), 'без пароля — заметка в журнале');
  assert.ok(main.indexOf('isBotPasswordSet(botPassword)') < main.indexOf('findUserByEmail(secretKey, BOT_ACCOUNT)'));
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
});

test('задача загрузки: пароль бота необязателен, Discord маскируются до печати', () => {
  const workflow = readFileSync(path.join(root, '.github', 'workflows', 'seed-test.yml'), 'utf8');
  assert.ok(workflow.includes('MOP_TEST_BOT_PASSWORD: ${{ secrets.MOP_TEST_BOT_PASSWORD }}'));
  assert.ok(workflow.includes('::add-mask::'));
  assert.ok(workflow.includes('node tools/seed/gateway-check.mjs'));
  assert.ok(!/^\s*set -[a-z]*x/m.test(workflow), 'команды задачи не печатаются в журнал');
});
