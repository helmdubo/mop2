// Тесты выгрузки из Kaiten: без сети, на выдуманных данных. Запуск: npm test
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { baseUrl, createClient, loadFrom, parseArgs, reconcile, saveTo, spaceIdOf } from './export.mjs';

const temps = [];
after(() => {
  for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

function tempDir() {
  const dir = mkdtempSync(path.join(tmpdir(), 'mop-kaiten-'));
  temps.push(dir);
  return dir;
}

// Подставной Kaiten: страницы берутся из функции, вызовы запоминаются.
function fakeFetch(respond) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: new URL(url), options });
    const { status = 200, body = [] } = respond(new URL(url), calls.length);
    return { status, text: async () => JSON.stringify(body) };
  };
  return { fetchImpl, calls };
}

describe('baseUrl', () => {
  test('accepts a bare name', () => {
    assert.equal(baseUrl('example-studio'), 'https://example-studio.kaiten.ru/api/latest');
  });

  test('accepts a full address with protocol and trailing path', () => {
    assert.equal(baseUrl('https://example-studio.kaiten.ru/space/1'), 'https://example-studio.kaiten.ru/api/latest');
    assert.equal(baseUrl('example-studio.kaiten.ru'), 'https://example-studio.kaiten.ru/api/latest');
  });

  test('rejects an empty or malformed value', () => {
    assert.throws(() => baseUrl(''));
    assert.throws(() => baseUrl('two words'));
  });
});

describe('spaceIdOf', () => {
  test('accepts a number or a link to the space', () => {
    assert.equal(spaceIdOf('12345'), '12345');
    assert.equal(spaceIdOf(' https://example-studio.kaiten.ru/space/12345/boards '), '12345');
  });

  test('rejects anything else without echoing the value', () => {
    assert.throws(() => spaceIdOf(''), /KAITEN_SPACE_ID/);
    assert.throws(() => spaceIdOf('https://example-studio.kaiten.ru/dashboard'), (error) => !error.message.includes('example-studio'));
  });
});

describe('parseArgs', () => {
  test('defaults to data/kaiten and resolves --dir', () => {
    assert.equal(parseArgs(['summary']).dir, path.resolve('data', 'kaiten'));
    assert.equal(parseArgs(['dump', '--dir', 'data/kaiten-2026-01-01']).dir, path.resolve('data/kaiten-2026-01-01'));
  });

  test('rejects an unknown parameter', () => {
    assert.throws(() => parseArgs(['dump', '--force']));
  });
});

describe('client', () => {
  test('sends only GET requests with the token', async () => {
    const { fetchImpl, calls } = fakeFetch(() => ({ body: [] }));
    const client = createClient({ domain: 'example-studio', token: 'test-token', fetchImpl, pause: 0 });
    await client.getAll('/cards');
    assert.ok(calls.length > 0);
    for (const call of calls) {
      assert.equal(call.options.method, 'GET');
      assert.equal(call.options.headers.Authorization, 'Bearer test-token');
    }
  });

  test('getAll walks pages by offset until a short page', async () => {
    const { fetchImpl, calls } = fakeFetch((url) => {
      const offset = Number(url.searchParams.get('offset'));
      const size = offset < 4 ? 2 : 1;
      return { body: Array.from({ length: size }, (_, i) => ({ id: offset + i })) };
    });
    const client = createClient({ domain: 'example-studio', token: 't', fetchImpl, pause: 0 });
    const rows = await client.getAll('/cards', {}, { pageSize: 2 });
    assert.deepEqual(rows.map((row) => row.id), [0, 1, 2, 3, 4]);
    assert.deepEqual(calls.map((call) => call.url.searchParams.get('offset')), ['0', '2', '4']);
  });

  test('getAll fails loudly when a later page is refused', async () => {
    const { fetchImpl } = fakeFetch((url) => (Number(url.searchParams.get('offset')) === 0
      ? { body: [{ id: 1 }, { id: 2 }] }
      : { status: 403, body: { message: 'no' } }));
    const client = createClient({ domain: 'example-studio', token: 't', fetchImpl, pause: 0 });
    await assert.rejects(client.getAll('/cards', {}, { pageSize: 2 }), /403/);
  });

  test('getAll fails when the offset is ignored and pages repeat', async () => {
    const { fetchImpl } = fakeFetch(() => ({ body: [{ id: 1 }, { id: 2 }] }));
    const client = createClient({ domain: 'example-studio', token: 't', fetchImpl, pause: 0 });
    await assert.rejects(client.getAll('/time-logs', {}, { pageSize: 2 }), /повторяются/);
  });

  test('a network error never exposes the address', async () => {
    const fetchImpl = async () => {
      throw new Error('getaddrinfo ENOTFOUND example-studio.kaiten.ru');
    };
    const client = createClient({ domain: 'example-studio', token: 't', fetchImpl, pause: 0 });
    const result = await client.get('/cards');
    assert.deepEqual(result, { status: 0, body: null });
    await assert.rejects(client.getAll('/cards'), (error) => !error.message.includes('example-studio'));
  });
});

describe('saveTo', () => {
  test('writes a file and refuses to overwrite it', () => {
    const dir = tempDir();
    saveTo(dir, 'cards', [{ id: 1 }]);
    assert.deepEqual(loadFrom(dir, 'cards'), [{ id: 1 }]);
    assert.throws(() => saveTo(dir, 'cards', []), /не перезаписываются/);
    assert.deepEqual(loadFrom(dir, 'cards'), [{ id: 1 }]);
  });

  test('loadFrom returns null for a missing file', () => {
    assert.equal(loadFrom(tempDir(), 'time_logs'), null);
  });
});

describe('reconcile', () => {
  test('compares the sum of time logs with the card counter', () => {
    const cards = [
      { id: 1, time_spent_sum: 90, children_count: 0 },
      { id: 2, time_spent_sum: 60, children_count: 0 },
      { id: 3, time_spent_sum: 30, children_count: 2 },
      { id: 4, time_spent_sum: 0, children_count: 0 },
    ];
    const logs = [
      { card_id: 1, time_spent: 60 },
      { card_id: 1, time_spent: 30 },
      { card_id: 2, time_spent: 45 },
      { card_id: 3, time_spent: 30 },
      { card_id: 99, time_spent: 10 },
    ];
    assert.deepEqual(reconcile(cards, logs), {
      leafMatched: 1, leafMismatched: 1, parentMatched: 1, parentMismatched: 0, logsOutsideDump: 1,
    });
  });
});
