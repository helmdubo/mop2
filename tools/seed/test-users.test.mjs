import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { TEST_ACCOUNTS, PROJECT_REF, checkPassword, checkSecretKey } from './test-users.mjs';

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
