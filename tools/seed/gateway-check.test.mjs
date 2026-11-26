import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  PUBLISHABLE_KEY,
  SUPABASE_URL,
  ARTIST_PERSON_ID,
  FOUNDER_PERSON_ID,
  CHECKS,
  safeCode,
  describeHttpFailure,
  verdictBotArtist,
  verdictBotNoHeader,
  verdictBotFounder,
  verdictWebIgnoresHeader,
  formatLine,
  summarize,
  NOT_PROVEN_LINE,
} from './gateway-check.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// Заведомо выдуманные значения: так не выглядит ни настоящий Discord, ни настоящий токен.
const FAKE_DISCORD_ID = '12345678901234567';
const FAKE_TOKEN = 'fake.token.for-tests-only';
const OTHER_PERSON_ID = '10000000-0000-4000-8000-000000000099';

const ok = (body) => ({ status: 200, body });
const person = (id) => ({ id, display_name: 'Тест', status: 'employee' });
const artistRole = { role_key: 'artist', cell_id: '20000000-0000-4000-8000-000000000001' };

test('публикуемый ключ и адрес совпадают с web/src/config.ts', () => {
  const config = readFileSync(path.join(root, 'web', 'src', 'config.ts'), 'utf8');
  assert.ok(config.includes(`publishableKey: '${PUBLISHABLE_KEY}'`), 'ключ в gateway-check.mjs отличается от web/src/config.ts');
  assert.ok(config.includes(`supabaseUrl: '${SUPABASE_URL}'`), 'адрес в gateway-check.mjs отличается от web/src/config.ts');
  assert.match(PUBLISHABLE_KEY, /^sb_publishable_/);
});

test('a: бот с заголовком художника — проходит', () => {
  const verdict = verdictBotArtist(ok({ via: 'bot', person: person(ARTIST_PERSON_ID), roles: [artistRole] }));
  assert.deepEqual(verdict, { ok: true });
});

test('a: заголовок не дошёл до базы — отдельное сообщение', () => {
  const verdict = verdictBotArtist(ok({ via: 'bot', person: null, roles: [] }));
  assert.equal(verdict.ok, false);
  assert.match(verdict.reason, /did not reach the database/);
});

test('a: бот не записан в bot_account — не путается с потерянным заголовком', () => {
  const verdict = verdictBotArtist(ok({ via: 'web', person: null, roles: [] }));
  assert.equal(verdict.ok, false);
  assert.match(verdict.reason, /bot_account/);
  assert.doesNotMatch(verdict.reason, /did not reach/);
});

test('a: не тот человек — не проходит', () => {
  assert.equal(verdictBotArtist(ok({ via: 'bot', person: person(OTHER_PERSON_ID), roles: [artistRole] })).ok, false);
});

test('a: художник без действующей роли — проходит: заголовок дошёл, роль к шлюзу не относится', () => {
  assert.deepEqual(verdictBotArtist(ok({ via: 'bot', person: person(ARTIST_PERSON_ID), roles: [] })), { ok: true });
});

test('a: ошибка HTTP и пустой ответ — не проходит и не падает', () => {
  const http = verdictBotArtist({ status: 401, body: { code: 'PGRST301', message: 'JWT expired' } });
  assert.equal(http.ok, false);
  assert.equal(http.reason, 'HTTP 401, code PGRST301');
  assert.equal(verdictBotArtist(ok(null)).ok, false);
  assert.equal(verdictBotArtist(undefined).ok, false);
});

test('b: бот без заголовка — проходит, только если человека и ролей нет', () => {
  assert.deepEqual(verdictBotNoHeader(ok({ via: 'bot', person: null, roles: [] })), { ok: true });
  assert.equal(verdictBotNoHeader(ok({ via: 'bot', person: person(ARTIST_PERSON_ID), roles: [] })).ok, false);
  assert.equal(verdictBotNoHeader(ok({ via: 'bot', person: null, roles: [artistRole] })).ok, false);
  assert.equal(verdictBotNoHeader(ok({ via: 'web', person: null, roles: [] })).ok, false);
});

test('c: бот с заголовком Founder — человек найден, прав нет', () => {
  const good = { via: 'bot', person: person(FOUNDER_PERSON_ID), roles: [], is_founder: false, is_staff: false };
  assert.deepEqual(verdictBotFounder(ok(good)), { ok: true });
  assert.equal(verdictBotFounder(ok({ ...good, roles: [{ role_key: 'founder' }] })).ok, false);
  assert.equal(verdictBotFounder(ok({ ...good, roles: [artistRole, { role_key: 'founder' }] })).ok, false);
  assert.equal(verdictBotFounder(ok({ ...good, is_founder: true })).ok, false);
  assert.equal(verdictBotFounder(ok({ ...good, person: person(OTHER_PERSON_ID) })).ok, false);
});

test('c: Founder, у которого есть ещё и роль художника, — проходит', () => {
  const both = { via: 'bot', person: person(FOUNDER_PERSON_ID), roles: [artistRole], is_founder: false, is_staff: true };
  assert.deepEqual(verdictBotFounder(ok(both)), { ok: true });
});

test('итог: шлюз отбросил заголовок, Discord художника и Founder пусты — не зелёный', () => {
  const skipped = { skip: true, reason: 'MOP_CHECK_ARTIST_DISCORD_ID is empty' };
  const summary = summarize({
    [CHECKS.botArtist]: skipped,
    [CHECKS.botNoHeader]: { ok: true },
    [CHECKS.botFounder]: { skip: true, reason: 'MOP_CHECK_FOUNDER_DISCORD_ID is empty' },
    [CHECKS.webIgnoresHeader]: { ok: true },
  });
  assert.equal(summary.exitCode, 1);
  assert.deepEqual(summary.lines, [NOT_PROVEN_LINE]);
  assert.match(NOT_PROVEN_LINE, /NOT proven/i);
  assert.doesNotMatch(NOT_PROVEN_LINE, /[0-9]{10,}/);
});

test('итог: зелёный, только если a или c прошла и ничего не упало', () => {
  const passed = { ok: true };
  const skipped = { skip: true, reason: 'empty' };
  const failed = { ok: false, reason: 'HTTP 500' };
  assert.deepEqual(summarize({ [CHECKS.botArtist]: passed, [CHECKS.botFounder]: skipped }), { exitCode: 0, lines: [] });
  assert.deepEqual(summarize({ [CHECKS.botArtist]: skipped, [CHECKS.botFounder]: passed }), { exitCode: 0, lines: [] });
  assert.equal(summarize({ [CHECKS.botArtist]: passed, [CHECKS.botNoHeader]: failed }).exitCode, 1);
  assert.equal(summarize({ [CHECKS.botArtist]: failed, [CHECKS.botFounder]: failed }).exitCode, 1);
  assert.deepEqual(summarize({}).lines, [NOT_PROVEN_LINE]);
});

test('c: без найденного человека не проходит — иначе прошла бы и без заголовка', () => {
  const verdict = verdictBotFounder(ok({ via: 'bot', person: null, roles: [], is_founder: false, is_staff: false }));
  assert.equal(verdict.ok, false);
  assert.match(verdict.reason, /did not reach the database/);
});

test('d: обычная учётная запись — заголовок игнорируется', () => {
  assert.deepEqual(verdictWebIgnoresHeader(ok({ via: 'web', person: person(ARTIST_PERSON_ID), roles: [] })), { ok: true });
  assert.equal(verdictWebIgnoresHeader(ok({ via: 'web', person: person(OTHER_PERSON_ID) })).ok, false);
  assert.equal(verdictWebIgnoresHeader(ok({ via: 'bot', person: person(ARTIST_PERSON_ID) })).ok, false);
  assert.equal(verdictWebIgnoresHeader(ok({ via: 'web', person: null })).ok, false);
});

test('код ошибки печатается, только если похож на код', () => {
  assert.equal(safeCode('invalid_credentials'), 'invalid_credentials');
  assert.equal(safeCode('Invalid login credentials'), null);
  assert.equal(safeCode(`user ${FAKE_DISCORD_ID} not found`), null);
  assert.equal(describeHttpFailure({ status: 400, body: { error_code: 'invalid_credentials', msg: 'Invalid login' } }),
    'HTTP 400, code invalid_credentials');
  assert.equal(describeHttpFailure({ status: 500, body: { message: `boom ${FAKE_TOKEN}` } }), 'HTTP 500');
  assert.equal(describeHttpFailure(null), 'HTTP none');
});

test('строки итога не содержат Discord, токен и тело ответа', () => {
  const secrets = [FAKE_DISCORD_ID, FAKE_TOKEN];
  const responses = [
    ok({ via: 'bot', person: person(ARTIST_PERSON_ID), roles: [artistRole], discord: FAKE_DISCORD_ID }),
    ok({ via: 'bot', person: null, roles: [], token: FAKE_TOKEN }),
    ok({ via: 'web', person: { id: FAKE_DISCORD_ID }, roles: [] }),
    { status: 400, body: { code: FAKE_DISCORD_ID, message: FAKE_TOKEN } },
    { status: 403, body: { error: `${FAKE_TOKEN} ${FAKE_DISCORD_ID}` } },
  ];
  const verdicts = [verdictBotArtist, verdictBotNoHeader, verdictBotFounder, verdictWebIgnoresHeader];
  const lines = [];
  for (const response of responses) {
    for (const verdict of verdicts) {
      lines.push(formatLine(CHECKS.botArtist, verdict(response)));
      lines.push(formatLine(CHECKS.botArtist, verdict(response), secrets));
    }
  }
  // Последняя защита: даже если значение попало в причину, formatLine его вырезает.
  lines.push(formatLine(CHECKS.webIgnoresHeader, { ok: false, reason: `leak ${FAKE_DISCORD_ID} ${FAKE_TOKEN}` }, secrets));
  for (const line of lines) {
    assert.ok(!line.includes(FAKE_DISCORD_ID), `в строке есть Discord: ${line.replace(FAKE_DISCORD_ID, '<id>')}`);
    assert.ok(!line.includes(FAKE_TOKEN), 'в строке есть токен');
    assert.match(line, /^(PASS|FAIL|SKIP) [a-z-]+(: .+)?$/);
  }
});

test('формат строк итога', () => {
  assert.equal(formatLine('x', { ok: true }), 'PASS x');
  assert.equal(formatLine('x', { ok: false, reason: 'HTTP 500' }), 'FAIL x: HTTP 500');
  assert.equal(formatLine('x', { skip: true, reason: 'MOP_CHECK_ARTIST_DISCORD_ID is empty' }),
    'SKIP x: MOP_CHECK_ARTIST_DISCORD_ID is empty');
});
