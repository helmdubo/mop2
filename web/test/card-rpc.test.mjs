// Договор веба с функциями базы для карточек (web/src/cardRpc.ts): каждая функция, которую зовёт
// веб, есть в миграциях с теми же именами аргументов, а вычисляемые поля карточки существуют.
// До входа на сайт вызов не проверить, поэтому опечатку ловит этот тест. Запуск: npm test
import { ROOT, cardRpc } from './load.mjs';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { stripComments } from './migrations.mjs';

const { CARD_RPC, CARD_COMPUTED, CARD_SELECT } = cardRpc;
const DIR = path.join(ROOT, 'supabase', 'migrations');

// Аргументы функции: текст между скобками после имени, разбитый по запятым верхнего уровня.
function splitArgs(text) {
  const parts = [];
  let depth = 0;
  let current = '';
  for (const ch of text) {
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (ch === ',' && depth === 0) {
      parts.push(current);
      current = '';
    } else current += ch;
  }
  if (current.trim()) parts.push(current);
  return parts.map((part) => part.trim());
}

// Последнее определение каждой функции схемы public (как в базе): имя → [{ name, type }].
function publicFunctions() {
  const found = new Map();
  const files = readdirSync(DIR).filter((name) => name.endsWith('.sql')).sort();
  for (const file of files) {
    const sql = stripComments(readFileSync(path.join(DIR, file), 'utf8'));
    const head = /create\s+(?:or\s+replace\s+)?function\s+public\.(\w+)\s*\(/gi;
    for (let match = head.exec(sql); match; match = head.exec(sql)) {
      let depth = 1;
      let i = head.lastIndex;
      for (; i < sql.length && depth > 0; i += 1) {
        if (sql[i] === '(') depth += 1;
        if (sql[i] === ')') depth -= 1;
      }
      const args = splitArgs(sql.slice(head.lastIndex, i - 1)).map((arg) => {
        const [name, ...type] = arg.split(/\s+/);
        return { name, type: type.join(' ').toLowerCase() };
      });
      found.set(match[1].toLowerCase(), args);
    }
  }
  return found;
}

const functions = publicFunctions();

describe('card functions the web calls', () => {
  for (const [name, args] of Object.entries(CARD_RPC)) {
    test(`public.${name} exists with the arguments the web sends`, () => {
      const inDatabase = functions.get(name);
      assert.ok(inDatabase, `no function public.${name} in supabase/migrations`);
      assert.deepEqual(
        inDatabase.map((arg) => arg.name),
        [...args],
        `public.${name}: the web sends ${args.join(', ')}`,
      );
    });
  }

  test('card_create takes the stage list as an array (the web always sends one, [] for none)', () => {
    const stages = functions.get('card_create').find((arg) => arg.name === 'p_stage_type_ids');
    assert.match(stages.type, /^uuid\[\]/);
  });
});

describe('computed card fields the web reads', () => {
  for (const name of CARD_COMPUTED) {
    test(`public.${name}(public.card) exists`, () => {
      const args = functions.get(name);
      assert.ok(args, `no computed field ${name}`);
      assert.equal(args.length, 1);
      assert.equal(args[0].type, 'public.card');
    });
  }

  test('the card query names every computed field (a plain * does not include them)', () => {
    for (const name of CARD_COMPUTED) assert.ok(CARD_SELECT.split(/,\s*/).includes(name), name);
    assert.ok(CARD_SELECT.startsWith('*'));
  });
});
