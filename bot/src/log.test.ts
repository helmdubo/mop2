import assert from 'node:assert/strict';
import { test } from 'node:test';
import { errorSummary } from './log.js';

test('error summary keeps only name and code', () => {
  const error = Object.assign(new Error('POST https://discord.example.test/interactions/123/fake-token/callback'), {
    code: 10062,
  });
  assert.equal(errorSummary(error), 'Error 10062');
});

test('error summary drops a code that looks like data', () => {
  const error = Object.assign(new TypeError('Invalid URL: https://cdn.example.test/a.png?ex=1'), {
    code: 'https://cdn.example.test/a.png?ex=1',
  });
  assert.equal(errorSummary(error), 'TypeError');
});

test('non-errors are not printed', () => {
  assert.equal(errorSummary('fake-token-DO-NOT-PRINT'), 'non-error value');
});
