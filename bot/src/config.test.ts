import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ConfigError,
  DEFAULT_BOT_EMAIL,
  TEST_PUBLISHABLE_KEY,
  TEST_SUPABASE_URL,
  isSecretSupabaseKey,
  loadBotConfig,
  loadRegisterConfig,
} from './config.js';

// Выдуманные значения: ни одно не является настоящим ключом или номером.
const FAKE_TOKEN = 'fake-token-DO-NOT-PRINT-1234567890';
const FAKE_PASSWORD = 'fake-password-DO-NOT-PRINT-42';
const valid = {
  DISCORD_BOT_TOKEN: FAKE_TOKEN,
  DISCORD_GUILD_ID: '100000000000000001',
  DISCORD_CATEGORY_ID: '200000000000000001',
  MOP_BOT_PASSWORD: FAKE_PASSWORD,
};

function problemsOf(fn: () => unknown): ConfigError {
  try {
    fn();
  } catch (error) {
    assert.ok(error instanceof ConfigError, 'expected ConfigError');
    return error;
  }
  assert.fail('expected an error');
}

test('valid settings load, with test project defaults', () => {
  const config = loadBotConfig(valid);
  assert.equal(config.discord.token, FAKE_TOKEN);
  assert.equal(config.discord.guildId, valid.DISCORD_GUILD_ID);
  assert.equal(config.discord.categoryId, valid.DISCORD_CATEGORY_ID);
  assert.equal(config.mop.supabaseUrl, TEST_SUPABASE_URL);
  assert.equal(config.mop.publishableKey, TEST_PUBLISHABLE_KEY);
  assert.equal(config.mop.botEmail, DEFAULT_BOT_EMAIL);
  assert.equal(config.mop.botPassword, FAKE_PASSWORD);
});

test('empty lines copied from .env.example fall back to defaults', () => {
  const config = loadBotConfig({ ...valid, SUPABASE_URL: '', SUPABASE_ANON_KEY: '  ', MOP_BOT_EMAIL: '' });
  assert.equal(config.mop.supabaseUrl, TEST_SUPABASE_URL);
  assert.equal(config.mop.publishableKey, TEST_PUBLISHABLE_KEY);
  assert.equal(config.mop.botEmail, DEFAULT_BOT_EMAIL);
});

test('values are trimmed and overrides are taken', () => {
  const config = loadBotConfig({
    ...valid,
    DISCORD_GUILD_ID: ' 100000000000000001 ',
    SUPABASE_URL: ` ${TEST_SUPABASE_URL} `,
    SUPABASE_ANON_KEY: 'sb_publishable_fake',
    MOP_BOT_EMAIL: 'other-bot@mop.example',
  });
  assert.equal(config.discord.guildId, '100000000000000001');
  assert.equal(config.mop.supabaseUrl, TEST_SUPABASE_URL);
  assert.equal(config.mop.publishableKey, 'sb_publishable_fake');
  assert.equal(config.mop.botEmail, 'other-bot@mop.example');
});

test('every missing required setting is named', () => {
  const error = problemsOf(() => loadBotConfig({}));
  for (const name of ['DISCORD_BOT_TOKEN', 'DISCORD_GUILD_ID', 'DISCORD_CATEGORY_ID', 'MOP_BOT_PASSWORD']) {
    assert.ok(error.message.includes(name), `${name} should be named`);
  }
});

test('ids must be Discord ids', () => {
  const error = problemsOf(() => loadBotConfig({ ...valid, DISCORD_CATEGORY_ID: 'my-category' }));
  assert.match(error.message, /DISCORD_CATEGORY_ID must be a Discord id/);
  assert.ok(!error.message.includes('my-category'));
});

test('a secret Supabase key is refused', () => {
  const secret = 'sb_secret_fake-DO-NOT-PRINT';
  const error = problemsOf(() => loadBotConfig({ ...valid, SUPABASE_ANON_KEY: secret }));
  assert.match(error.message, /SUPABASE_ANON_KEY holds a secret key/);
  assert.ok(!error.message.includes(secret));

  const payload = Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url');
  assert.equal(isSecretSupabaseKey(`eyJhbGciOiJIUzI1NiJ9.${payload}.fakesig`), true);
  const anon = Buffer.from(JSON.stringify({ role: 'anon' })).toString('base64url');
  assert.equal(isSecretSupabaseKey(`eyJhbGciOiJIUzI1NiJ9.${anon}.fakesig`), false);
  assert.equal(isSecretSupabaseKey(TEST_PUBLISHABLE_KEY), false);
});

test('only the test project address is accepted, and others are not echoed', () => {
  const others = [
    'http://fake-DO-NOT-PRINT.example.test',
    'https://fake-DO-NOT-PRINT.supabase.co',
    'http://bndgsvllvpelswvdrrma.supabase.co',
    `${TEST_SUPABASE_URL}/`,
    `${TEST_SUPABASE_URL}.fake-DO-NOT-PRINT.example.test`,
    'https://BNDGSVLLVPELSWVDRRMA.supabase.co',
    'not a url DO-NOT-PRINT',
  ];
  for (const address of others) {
    const error = problemsOf(() => loadBotConfig({ ...valid, SUPABASE_URL: address }));
    assert.match(error.message, /SUPABASE_URL must be empty or the address of the test project/);
    assert.ok(!error.message.includes(address), `${address} was echoed`);
    assert.ok(!error.message.includes('DO-NOT-PRINT'));
  }
});

test('error text never contains secret values', () => {
  // Остальные настройки неверны, а секреты заданы: в тексте ошибки их быть не должно.
  const error = problemsOf(() =>
    loadBotConfig({
      DISCORD_BOT_TOKEN: FAKE_TOKEN,
      MOP_BOT_PASSWORD: FAKE_PASSWORD,
      DISCORD_GUILD_ID: 'bad',
      MOP_BOT_EMAIL: 'not-an-email',
    }),
  );
  for (const secret of [FAKE_TOKEN, FAKE_PASSWORD, 'not-an-email']) {
    assert.ok(!error.message.includes(secret), 'secret value leaked into the error');
    assert.ok(!error.problems.some((p) => p.includes(secret)), 'secret value leaked into a problem');
  }
});

test('registration needs only the token and the server id', () => {
  assert.deepEqual(loadRegisterConfig({ DISCORD_BOT_TOKEN: FAKE_TOKEN, DISCORD_GUILD_ID: '100000000000000001' }), {
    token: FAKE_TOKEN,
    guildId: '100000000000000001',
  });
  const error = problemsOf(() => loadRegisterConfig({ DISCORD_BOT_TOKEN: FAKE_TOKEN }));
  assert.match(error.message, /DISCORD_GUILD_ID is not set/);
  assert.ok(!error.message.includes(FAKE_TOKEN));
});
