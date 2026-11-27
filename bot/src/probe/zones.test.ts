import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createZoneCache } from './zones.js';

const ANNA = '400000000000000011';
const BORIS = '400000000000000012';

test('the time zone is asked once and kept for a few minutes', async () => {
  let clock = 0;
  let asked = 0;
  const cache = createZoneCache({ ttlMs: 1000, now: () => clock });
  const load = () => {
    asked += 1;
    return Promise.resolve('Europe/Berlin');
  };
  assert.equal(await cache.get(ANNA, load), 'Europe/Berlin');
  clock = 999;
  assert.equal(await cache.get(ANNA, load), 'Europe/Berlin');
  assert.equal(asked, 1);
  clock = 1000;
  assert.equal(await cache.get(ANNA, load), 'Europe/Berlin');
  assert.equal(asked, 2);
});

test('the cache is per person', async () => {
  const cache = createZoneCache();
  assert.equal(await cache.get(ANNA, () => Promise.resolve('Asia/Tokyo')), 'Asia/Tokyo');
  assert.equal(await cache.get(BORIS, () => Promise.resolve('Europe/London')), 'Europe/London');
  assert.equal(await cache.get(ANNA, () => Promise.resolve('wrong')), 'Asia/Tokyo');
});

test('a person MOP does not know is remembered as unknown', async () => {
  let asked = 0;
  const cache = createZoneCache();
  const load = () => {
    asked += 1;
    return Promise.resolve(null);
  };
  assert.equal(await cache.get(ANNA, load), null);
  assert.equal(await cache.get(ANNA, load), null);
  assert.equal(asked, 1);
});

test('while MOP is slow the answer is undefined, keystrokes share one request, and the late answer is kept', async () => {
  let asked = 0;
  let answer: (zone: string) => void = () => undefined;
  const cache = createZoneCache({ waitMs: 10 });
  const load = () => {
    asked += 1;
    return new Promise<string>((resolve) => {
      answer = resolve;
    });
  };
  assert.equal(await cache.get(ANNA, load), undefined);
  assert.equal(await cache.get(ANNA, load), undefined);
  assert.equal(asked, 1);
  answer('Europe/Berlin');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(await cache.get(ANNA, load), 'Europe/Berlin');
  assert.equal(asked, 1);
});

test('a failed request is not remembered', async () => {
  let asked = 0;
  const cache = createZoneCache();
  const failing = () => {
    asked += 1;
    return Promise.reject(new Error('down'));
  };
  assert.equal(await cache.get(ANNA, failing), undefined);
  assert.equal(await cache.get(ANNA, () => Promise.resolve('Europe/Berlin')), 'Europe/Berlin');
  assert.equal(asked, 1);
});

test('remember fills the cache without a request, and the cache size is bounded', async () => {
  const cache = createZoneCache({ maxPeople: 1 });
  cache.remember(ANNA, 'Asia/Tokyo');
  assert.equal(await cache.get(ANNA, () => Promise.reject(new Error('must not ask'))), 'Asia/Tokyo');
  cache.remember(BORIS, 'Europe/London');
  assert.equal(await cache.get(ANNA, () => Promise.resolve('Europe/Paris')), 'Europe/Paris');
});
