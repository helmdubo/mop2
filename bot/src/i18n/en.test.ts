import assert from 'node:assert/strict';
import { test } from 'node:test';
import { en } from './en.js';
import { t, tOptional } from './index.js';

// Ограничения Discord: описание команды и параметра до 100 символов, заголовок формы и подпись
// поля до 45, имя действия над сообщением до 32.
test('command and option descriptions fit 100 characters', () => {
  for (const [key, text] of Object.entries(en)) {
    if (key.startsWith('cmd.') && key !== 'cmd.markShowing.name') {
      assert.ok(text.length >= 1 && text.length <= 100, `${key} is ${text.length} characters`);
    }
  }
});

test('modal titles and labels fit 45 characters', () => {
  for (const [key, text] of Object.entries(en)) {
    if (/\.modal\.(title|hours|complexity)$/.test(key)) {
      assert.ok(text.length <= 45, `${key} is ${text.length} characters`);
    }
  }
});

test('message command name fits 32 characters', () => {
  assert.ok(en['cmd.markShowing.name'].length <= 32);
});

test('placeholders are filled', () => {
  assert.equal(t('logwork.duration.hm', { h: 7, m: 30 }), '7 h 30 min');
  assert.equal(t('logwork.duration.h', {}), '{h} h');
});

test('optional keys fall back to undefined', () => {
  assert.equal(tOptional('role.artist'), 'Artist');
  assert.equal(tOptional('role.someone_new'), undefined);
  assert.equal(tOptional('toString'), undefined);
});
