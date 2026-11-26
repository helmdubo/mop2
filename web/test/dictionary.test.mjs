// Гигиена словаря web/src/i18n/en.ts. Запуск: npm test
import { en } from './load.mjs';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

const entries = Object.entries(en);

describe('dictionary en.ts', () => {
  test('the dictionary loads with texts (an empty one would leave every screen blank)', () => {
    assert.ok(entries.length > 0);
  });

  test('no text is empty or only spaces (a button or message would be blank)', () => {
    const blank = entries.filter(([, text]) => typeof text !== 'string' || text.trim() === '').map(([key]) => key);
    assert.deepEqual(blank, []);
  });

  test('every placeholder is written as {name} (a broken one would show braces to the user)', () => {
    const broken = [];
    for (const [key, text] of entries) {
      const rest = text.replace(/\{\w+\}/g, '');
      if (rest.includes('{') || rest.includes('}')) broken.push(`${key}: ${text}`);
    }
    assert.deepEqual(broken, []);
  });

  test('every plural text has both forms, and the forms use {count}', () => {
    const problems = [];
    for (const [key, text] of entries) {
      const plural = /^(.*)\.(one|other)$/.exec(key);
      if (!plural) continue;
      const pair = `${plural[1]}.${plural[2] === 'one' ? 'other' : 'one'}`;
      if (!Object.hasOwn(en, pair)) problems.push(`${key}: no ${pair}`);
      if (!text.includes('{count}')) problems.push(`${key}: no {count}`);
    }
    assert.deepEqual(problems, []);
  });

  test('texts have no spaces at the start or end', () => {
    const padded = entries.filter(([, text]) => text !== text.trim()).map(([key]) => key);
    assert.deepEqual(padded, []);
  });
});
