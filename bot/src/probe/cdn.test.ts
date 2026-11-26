import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isImageAttachment, parseCdnExpiry } from './cdn.js';

// Выдуманная ссылка того же вида, что у вложений Discord.
const fakeUrl = (query: string) => `https://cdn.example.test/attachments/1/2/shot.png?${query}`;

test('reads the ex expiry as hex seconds', () => {
  // 0x6936a2c0 = 1765188288 с = 2025-12-08T10:04:48Z
  assert.equal(parseCdnExpiry(fakeUrl('ex=6936a2c0&is=6935512c&hm=abc&'))?.toISOString(), '2025-12-08T10:04:48.000Z');
  assert.equal(parseCdnExpiry(fakeUrl('ex=6936A2C0'))?.toISOString(), '2025-12-08T10:04:48.000Z');
});

test('no or broken ex gives no date', () => {
  assert.equal(parseCdnExpiry(fakeUrl('is=6935512c')), null);
  assert.equal(parseCdnExpiry(fakeUrl('ex=')), null);
  assert.equal(parseCdnExpiry(fakeUrl('ex=zz12')), null);
  assert.equal(parseCdnExpiry(fakeUrl('ex=0')), null);
  assert.equal(parseCdnExpiry(fakeUrl('ex=1234567890abcdef')), null);
  assert.equal(parseCdnExpiry('not a url'), null);
});

test('image attachments are recognised by type, then by size', () => {
  assert.equal(isImageAttachment({ contentType: 'image/png', width: 100 }), true);
  assert.equal(isImageAttachment({ contentType: 'IMAGE/JPEG', width: null }), true);
  assert.equal(isImageAttachment({ contentType: 'application/pdf', width: null }), false);
  assert.equal(isImageAttachment({ contentType: 'video/mp4', width: 640 }), false);
  assert.equal(isImageAttachment({ contentType: null, width: 640 }), true);
  assert.equal(isImageAttachment({ contentType: null, width: null }), false);
});
