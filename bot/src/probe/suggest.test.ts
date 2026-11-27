import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHOICE, clip, matchesTyped, oneLine } from './suggest.js';

test('Discord limits for suggestions', () => {
  assert.deepEqual(CHOICE, { count: 25, name: 100, value: 100 });
});

test('every typed word must start some word of the suggestion', () => {
  assert.equal(matchesTyped('Thu 26 Nov 2026-11-26', ''), true);
  assert.equal(matchesTyped('Thu 26 Nov 2026-11-26', '26'), true);
  assert.equal(matchesTyped('Thu 26 Nov 2026-11-26', '2'), true);
  assert.equal(matchesTyped('Thu 26 Nov 2026-11-26', 'NOV'), true);
  assert.equal(matchesTyped('Thu 26 Nov 2026-11-26', 'nov thu'), true);
  assert.equal(matchesTyped('Thu 26 Nov 2026-11-26', 'fri'), false);
  assert.equal(matchesTyped('Thu 26 Nov 2026-11-26', '6'), false);
  assert.equal(matchesTyped('Yesterday · Thu 26 Nov', 'yest'), true);
  assert.equal(matchesTyped('fixed the lod00 on the crate', 'lod crate'), true);
  assert.equal(matchesTyped('fixed the lod00 on the crate', 'rate'), false);
  assert.equal(matchesTyped('ретопология ящика', 'ящ'), true);
});

test('oneLine collapses spaces and line breaks', () => {
  assert.equal(oneLine('  a \n\n b\tc  '), 'a b c');
});

test('clip keeps short text and cuts long text at a word with an ellipsis', () => {
  assert.equal(clip('short text', 20), 'short text');
  assert.equal(clip('one two three four', 12), 'one two…');
  assert.ok(clip('x'.repeat(300), 100).length <= 100);
  assert.equal(clip('', 10), '');
});

test('clip never splits an emoji and fits in UTF-16 units too', () => {
  const text = '😀'.repeat(80);
  const cut = clip(text, 100);
  assert.ok(cut.length <= 100, `${cut.length}`);
  assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(cut), 'a lone surrogate');
});
