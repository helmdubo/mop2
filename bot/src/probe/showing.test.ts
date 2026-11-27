import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SHOWING_MAX_BYTES, checkShowingAttachment, isDiscordCdnUrl, timeLeft } from './showing.js';

test('only common image types up to the size cap are accepted, under a fixed file name', () => {
  assert.deepEqual(checkShowingAttachment({ contentType: 'image/png', size: 10 }), { ok: true, fileName: 'showing.png' });
  assert.deepEqual(checkShowingAttachment({ contentType: 'IMAGE/JPEG; charset=x', size: 10 }), {
    ok: true,
    fileName: 'showing.jpg',
  });
  assert.deepEqual(checkShowingAttachment({ contentType: 'image/webp', size: SHOWING_MAX_BYTES }), {
    ok: true,
    fileName: 'showing.webp',
  });
  for (const contentType of [null, '', 'image/svg+xml', 'video/mp4', 'application/pdf', 'text/html']) {
    assert.deepEqual(checkShowingAttachment({ contentType, size: 10 }), { ok: false, reason: 'not_image' }, String(contentType));
  }
  for (const size of [0, -1, SHOWING_MAX_BYTES + 1, Number.NaN]) {
    assert.deepEqual(checkShowingAttachment({ contentType: 'image/png', size }), { ok: false, reason: 'too_large' });
  }
});

test('images are downloaded only from the Discord CDN over https', () => {
  assert.equal(isDiscordCdnUrl('https://cdn.discordapp.com/attachments/1/2/a.png?ex=1'), true);
  assert.equal(isDiscordCdnUrl('https://media.discordapp.net/attachments/1/2/a.png'), true);
  assert.equal(isDiscordCdnUrl('http://cdn.discordapp.com/attachments/1/2/a.png'), false);
  assert.equal(isDiscordCdnUrl('https://cdn.discordapp.com.example.test/a.png'), false);
  assert.equal(isDiscordCdnUrl('https://example.test/a.png'), false);
  assert.equal(isDiscordCdnUrl('not a url'), false);
});

test('time left is whole minutes and never negative', () => {
  const now = new Date('2026-11-27T10:00:00Z');
  assert.deepEqual(timeLeft(new Date('2026-11-28T11:30:00Z'), now), { h: 25, m: 30 });
  assert.deepEqual(timeLeft(new Date('2026-11-27T09:00:00Z'), now), { h: 0, m: 0 });
});
