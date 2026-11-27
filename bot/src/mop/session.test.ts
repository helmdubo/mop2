import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MopError, callWithSession, withTimeout, type RpcResult } from './session.js';

const ok: RpcResult = { data: { ok: true }, error: null, status: 200 };
const expired: RpcResult = { data: null, error: { code: 'PGRST303' }, status: 401 };

test('a good answer comes back without signing in again', async () => {
  let signIns = 0;
  const result = await callWithSession(
    () => Promise.resolve(ok),
    async () => {
      signIns += 1;
    },
  );
  assert.deepEqual(result, ok);
  assert.equal(signIns, 0);
});

test('an expired session signs in once and repeats the request', async () => {
  const answers = [expired, ok];
  let calls = 0;
  let signIns = 0;
  const result = await callWithSession(
    () => Promise.resolve(answers[calls++] as RpcResult),
    async () => {
      signIns += 1;
    },
  );
  assert.deepEqual(result, ok);
  assert.equal(calls, 2);
  assert.equal(signIns, 1);
});

test('a second 401 is not retried again', async () => {
  let calls = 0;
  let signIns = 0;
  const result = await callWithSession(
    () => {
      calls += 1;
      return Promise.resolve(expired);
    },
    async () => {
      signIns += 1;
    },
  );
  assert.equal(result.status, 401);
  assert.equal(calls, 2);
  assert.equal(signIns, 1);
});

test('other errors are not retried', async () => {
  let calls = 0;
  const forbidden: RpcResult = { data: null, error: { code: '42501' }, status: 403 };
  const result = await callWithSession(
    () => {
      calls += 1;
      return Promise.resolve(forbidden);
    },
    () => Promise.reject(new Error('must not sign in')),
  );
  assert.equal(result.status, 403);
  assert.equal(calls, 1);
});

test('a request that does not answer in time ends in a timeout error', async () => {
  // Таймер AbortSignal.timeout не держит процесс; в боте его держит связь с Discord, здесь — этот.
  const keepAlive = setTimeout(() => {}, 5000);
  try {
    await assert.rejects(
      callWithSession(
        (signal) =>
          new Promise<RpcResult>((_, reject) => {
            signal.addEventListener('abort', () => reject(new Error('aborted')));
          }),
        () => Promise.resolve(),
        30,
      ),
      (error: unknown) => error instanceof MopError && error.code === 'timeout',
    );
  } finally {
    clearTimeout(keepAlive);
  }
});

test('a call that hangs before any request (token lookup) still ends in a timeout error', async () => {
  // Ни сигнал, ни ответ: так выглядит зависшее получение ключа сессии внутри supabase-js.
  await assert.rejects(
    callWithSession(() => new Promise<RpcResult>(() => {}), () => Promise.resolve(), 30),
    (error: unknown) => error instanceof MopError && error.code === 'timeout',
  );
});

test('signing in that hangs ends in a timeout error', async () => {
  await assert.rejects(
    withTimeout(new Promise<void>(() => {}), 30),
    (error: unknown) => error instanceof MopError && error.code === 'timeout',
  );
  assert.equal(await withTimeout(Promise.resolve(7), 1000), 7);
});
