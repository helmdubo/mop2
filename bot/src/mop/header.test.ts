import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DISCORD_USER_HEADER, onBehalfOf } from './header.js';

// Тест запускается из bot/dist/mop/, а исходники лежат в bot/src/.
const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'src');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') ? [full] : [];
  });
}

test('the header name is the agreed one', () => {
  assert.equal(DISCORD_USER_HEADER, 'x-mop-discord' + '-user-id');
});

test('the header name appears in exactly one source file', () => {
  const files = sourceFiles(SRC);
  assert.ok(files.length > 5, 'source files were not found');
  const withHeader = files.filter((file) => readFileSync(file, 'utf8').toLowerCase().includes(DISCORD_USER_HEADER));
  assert.deepEqual(
    withHeader.map((file) => path.relative(SRC, file).split(path.sep).join('/')),
    ['mop/header.ts'],
  );
});

test('onBehalfOf sets the header on the one request', () => {
  const calls: [string, string][] = [];
  const request = {
    setHeader(name: string, value: string) {
      calls.push([name, value]);
      return 'sent';
    },
  };
  assert.equal(onBehalfOf(request, '400000000000000001'), 'sent');
  assert.deepEqual(calls, [[DISCORD_USER_HEADER, '400000000000000001']]);
});

test('onBehalfOf refuses anything that is not a Discord id', () => {
  const request = { setHeader: () => assert.fail('header must not be set') };
  assert.throws(() => onBehalfOf(request, ''));
  assert.throws(() => onBehalfOf(request, 'abc'));
  assert.throws(() => onBehalfOf(request, '400000000000000001, 400000000000000002'));
});
