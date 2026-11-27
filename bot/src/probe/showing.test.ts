import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  SHOWING_MAX_BYTES,
  checkShowingAttachment,
  downloadShowingImage,
  isDiscordCdnUrl,
  timeLeft,
} from './showing.js';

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

const CDN_URL = 'https://cdn.discordapp.com/ephemeral-attachments/1/2/a.png?ex=1';

// Тело, которое отдаёт куски по одному и считает, сколько у него взяли.
function streamOf(chunks: number, chunkBytes: number, claimed: number) {
  let pulled = 0;
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (pulled >= chunks) return controller.close();
      pulled += 1;
      controller.enqueue(new Uint8Array(chunkBytes));
    },
    cancel() {
      cancelled = true;
    },
  });
  const response = new Response(body, { status: 200, headers: { 'content-length': String(claimed) } });
  return { fetch: () => Promise.resolve(response), stats: () => ({ pulled, cancelled }) };
}

test('the download stops as soon as the cap is passed, whatever size the server claims', async () => {
  const chunk = 1024 * 1024;
  const s = streamOf(100, chunk, 1000);
  assert.equal(await downloadShowingImage(s.fetch, CDN_URL), 'too_large');
  const { pulled, cancelled } = s.stats();
  assert.ok(pulled <= SHOWING_MAX_BYTES / chunk + 2, `read ${pulled} MB of 100`);
  assert.equal(cancelled, true);
});

test('a claimed size over the cap is refused without reading the body', async () => {
  const s = streamOf(100, 1024, SHOWING_MAX_BYTES + 1);
  assert.equal(await downloadShowingImage(s.fetch, CDN_URL), 'too_large');
  assert.ok(s.stats().pulled <= 1);
});

test('a small image is read in full', async () => {
  const s = streamOf(3, 10, 30);
  const bytes = await downloadShowingImage(s.fetch, CDN_URL);
  assert.ok(Buffer.isBuffer(bytes));
  assert.equal(bytes.length, 30);
});

test('nothing is fetched from outside the Discord CDN', async () => {
  let fetched = 0;
  await assert.rejects(
    downloadShowingImage(() => {
      fetched += 1;
      return Promise.resolve(new Response('x'));
    }, 'https://example.test/a.png'),
  );
  assert.equal(fetched, 0);
});

test('time left is whole minutes and never negative', () => {
  const now = new Date('2026-11-27T10:00:00Z');
  assert.deepEqual(timeLeft(new Date('2026-11-28T11:30:00Z'), now), { h: 25, m: 30 });
  assert.deepEqual(timeLeft(new Date('2026-11-27T09:00:00Z'), now), { h: 0, m: 0 });
});
