// Договор между базой и вебом об ошибках: база выбрасывает машинный код (миграции), код описан
// в глоссарии («Коды ошибок базы»), у кода есть текст в словаре веба (errors.ts → en.ts).
// Миграции и глоссарий читаются как текст. Запуск: npm test
import { errors, i18n, labels, ROOT } from './load.mjs';
import { MACHINE_CODE, parseMigration, readMigrations } from './migrations.mjs';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

const { databaseErrorText } = errors;
const { t } = i18n;

const MIGRATIONS = path.join(ROOT, 'supabase', 'migrations');
const GLOSSARY = path.join(ROOT, 'docs', 'glossary.md');

const migrations = readMigrations(MIGRATIONS);

// Код → SQLSTATE по действующим (последним) определениям функций.
const migrationCodes = new Map();
for (const [name, fn] of migrations.functions) {
  for (const raised of fn.raises) {
    if (raised.message === null || !MACHINE_CODE.test(raised.message)) continue;
    const known = migrationCodes.get(raised.message);
    if (known && known.errcode !== raised.errcode) {
      throw new Error(`Code ${raised.message} is raised with two SQLSTATEs: ${known.errcode}, ${raised.errcode}`);
    }
    migrationCodes.set(raised.message, { errcode: raised.errcode, hintKeys: raised.hintKeys, where: `${name} (${fn.file})` });
  }
}

// ---------------------------------------------------------------------------------------------
// Разбор глоссария
// ---------------------------------------------------------------------------------------------

function readGlossaryCodes() {
  const text = readFileSync(GLOSSARY, 'utf8').replace(/\r\n/g, '\n');
  const start = text.indexOf('\n## Коды ошибок базы');
  assert.notEqual(start, -1, 'docs/glossary.md has no section «Коды ошибок базы»');
  const next = text.indexOf('\n## ', start + 1);
  const section = text.slice(start, next === -1 ? text.length : next);
  const codes = new Map();
  for (const line of section.split('\n')) {
    const row = /^\|\s*`([a-z][a-z0-9_]*)`\s*\|\s*`(\w+)`\s*\|[^|]*\|([^|]*)\|\s*$/.exec(line);
    if (!row) continue;
    const hintKeys = [...row[3].matchAll(/"(\w+)"\s*:/g)].map((m) => m[1]);
    codes.set(row[1], { errcode: row[2], hintKeys });
  }
  return codes;
}

const glossaryCodes = readGlossaryCodes();

// Выдуманные значения для подстановки из hint: категория должна быть из списка базы.
function inventedHintValue(key) {
  return key === 'category' ? 'review' : 'Invented/Zone_Nine';
}

function inventedHint(keys) {
  return JSON.stringify(Object.fromEntries(keys.map((key) => [key, inventedHintValue(key)])));
}

const UNKNOWN_TEXTS = new Set([t('error.unknownNoCode'), t('error.network'), t('error.noRights')]);

function assertHasDictionaryText(code, errcode, hint) {
  const raw = {
    code: errcode ?? undefined,
    message: code,
    details: 'Raw database detail that must stay in the logs',
    detail: 'Raw database detail that must stay in the logs',
    hint: hint ?? null,
  };
  const text = databaseErrorText(raw);
  // Без SQLSTATE: иначе код без своей ветки в errors.ts тихо получит текст ошибки Postgres
  // с тем же SQLSTATE (например, «This name is already taken» у 23505).
  const byCodeOnly = databaseErrorText({ ...raw, code: undefined });
  assert.equal(byCodeOnly, text, `${code}: the text comes from the SQLSTATE, not from the code`);
  assert.notEqual(text, t('error.unknown', { code }), `${code}: the user would see "Something went wrong (${code})"`);
  assert.ok(!UNKNOWN_TEXTS.has(text), `${code}: the user would see a generic text: ${text}`);
  assert.ok(!text.includes('Raw database detail'), `${code}: raw database detail shown to the user`);
  assert.ok(!/\{\w+\}/.test(text), `${code}: unfilled placeholder in "${text}"`);
  return text;
}

// ---------------------------------------------------------------------------------------------
// Тесты
// ---------------------------------------------------------------------------------------------

describe('error contract: migrations → glossary → web dictionary', () => {
  test('migrations were found and parsed (otherwise the contract checks would pass on nothing)', () => {
    assert.ok(migrations.files.length > 0, 'no files in supabase/migrations');
    assert.ok(migrationCodes.size > 0, 'no machine codes found in migrations: the parser is broken');
    assert.ok(glossaryCodes.size > 0, 'no codes found in the glossary table: the parser is broken');
  });

  test('every error a database function raises is a machine code, not a sentence the web cannot translate', () => {
    const freeText = [];
    for (const [name, fn] of migrations.functions) {
      for (const raised of fn.raises) {
        if (raised.message === null || !MACHINE_CODE.test(raised.message)) {
          freeText.push(`${name} (${fn.file}): ${raised.statement.split('\n')[0]}`);
        }
      }
    }
    assert.deepEqual(freeText, [], 'functions in effect raise free text instead of a code');
  });

  test('every database error code has its own dictionary text (users never see "Something went wrong")', () => {
    for (const [code, { errcode }] of migrationCodes) {
      const hintKeys = glossaryCodes.get(code)?.hintKeys ?? [];
      assertHasDictionaryText(code, errcode, hintKeys.length > 0 ? inventedHint(hintKeys) : null);
      assertHasDictionaryText(code, errcode, null);
    }
  });

  test('every code in the glossary has a dictionary text, so the bot and web can rely on the list', () => {
    for (const [code, { errcode, hintKeys }] of glossaryCodes) {
      assertHasDictionaryText(code, errcode, hintKeys.length > 0 ? inventedHint(hintKeys) : null);
    }
  });

  test('the glossary lists exactly the codes the database raises (no undocumented or stale codes)', () => {
    assert.deepEqual([...glossaryCodes.keys()].sort(), [...migrationCodes.keys()].sort());
  });

  test('the glossary SQLSTATE of each code matches the migration (clients that check SQLSTATE stay right)', () => {
    for (const [code, { errcode }] of glossaryCodes) {
      const migration = migrationCodes.get(code);
      if (!migration) continue;
      assert.equal(migration.errcode, errcode, `${code}: glossary ${errcode}, migration ${migration.errcode}`);
    }
  });

  test('values from hint are shown to the user where the glossary says the code carries them', () => {
    for (const [code, { errcode, hintKeys }] of glossaryCodes) {
      if (hintKeys.length === 0) continue;
      const withHint = assertHasDictionaryText(code, errcode, inventedHint(hintKeys));
      const bare = assertHasDictionaryText(code, errcode, null);
      assert.notEqual(withHint, bare, `${code}: the hint values are not used`);
      for (const key of hintKeys) {
        const value = inventedHintValue(key);
        const shown = key === 'category' ? labels.statusCategoryLabel(value) : value;
        assert.ok(withHint.includes(shown), `${code}: "${shown}" missing in "${withHint}"`);
      }
    }
  });

  test('every raise in the migrations was attributed to a function or a do block (none slipped past the parser)', () => {
    assert.equal(migrations.attributedRaises, migrations.allRaises);
  });

  test('the hint keys a migration sends are the ones the glossary documents (otherwise the value is lost)', () => {
    for (const [code, { hintKeys }] of migrationCodes) {
      const documented = glossaryCodes.get(code)?.hintKeys;
      if (!documented) continue;
      assert.deepEqual([...hintKeys].sort(), [...documented].sort(), code);
    }
  });

  test('errors from checks inside a migration (do blocks) stop the migration and are not in the contract', () => {
    const selfChecks = migrations.doBlocks.flatMap((block) => block.raises.map((r) => r.message));
    for (const code of selfChecks) {
      assert.ok(!migrationCodes.has(code), `${code} is both a migration self-check and a user-facing code`);
    }
  });
});

describe('migration parser on invented SQL (so the contract test does not pass on nothing)', () => {
  const sql = `
-- raise exception 'commented_out_code';
create or replace function private.invented_check()
returns trigger language plpgsql as $$
begin
  raise notice 'just a notice';
  raise exception 'invented_code' using errcode = '22023',
    detail = 'Text; with a semicolon', hint = jsonb_build_object('alpha', 1, 'beta', new.beta)::text;
  raise 'default_level_code' using errcode = 'P0001';
  raise exception using message = 'using_message_code', errcode = '23514';
  raise exception 'Свободный текст %', new.id;
  raise;
end
$$;
do $body$
begin
  raise exception 'invented_self_check';
end
$body$;
`;
  const parsed = parseMigration(sql);

  test('raises inside a function are found with message, SQLSTATE and hint keys; comments and notices are not', () => {
    assert.equal(parsed.functions.length, 1);
    assert.equal(parsed.functions[0].name, 'private.invented_check');
    assert.deepEqual(
      parsed.functions[0].raises.map(({ message, errcode, hintKeys }) => [message, errcode, hintKeys]),
      [
        ['invented_code', '22023', ['alpha', 'beta']],
        ['default_level_code', 'P0001', []],
        ['using_message_code', '23514', []],
        ['Свободный текст %', null, []],
      ],
    );
  });

  test('a raise in a do block is a migration self-check, kept apart from function errors', () => {
    assert.deepEqual(
      parsed.doBlocks.flatMap((block) => block.raises.map((raised) => raised.message)),
      ['invented_self_check'],
    );
    assert.equal(parsed.allRaises.length, 5);
  });
});

describe('errors.ts: database errors with a machine code', () => {
  test('an invented code the web does not know falls back to the generic text with the code', () => {
    const text = databaseErrorText({ code: 'P0001', message: 'invented_code_never_raised', detail: 'Raw detail' });
    assert.equal(text, t('error.unknown', { code: 'invented_code_never_raised' }));
  });

  test('the time zone from hint is shown in the time zone error', () => {
    const text = databaseErrorText({ code: '22023', message: 'timezone_unknown', hint: '{"timezone":"Mars/Olympus"}' });
    assert.equal(text, t('error.db.timezone_unknown', { timezone: 'Mars/Olympus' }));
  });

  test('the status category from hint is shown by its label, not by the database code', () => {
    const text = databaseErrorText({ code: '23514', message: 'last_status_in_category', hint: '{"category":"done"}' });
    assert.equal(text, t('error.db.last_status_in_category', { category: labels.statusCategoryLabel('done') }));
  });

  test('a broken hint (not JSON, an array, empty, an empty value) gives the text without the value', () => {
    for (const hint of ['not json', '["done"]', '', 'null', '{"category":""}', '{"other":"x"}', undefined]) {
      assert.equal(
        databaseErrorText({ code: '23514', message: 'last_status_in_category', hint }),
        t('error.db.last_status_in_category.bare'),
        `hint ${JSON.stringify(hint)}`,
      );
      assert.equal(
        databaseErrorText({ code: '22023', message: 'timezone_unknown', hint }),
        t('error.db.timezone_unknown.bare'),
        `hint ${JSON.stringify(hint)}`,
      );
    }
  });

  test('a number in hint is shown as text', () => {
    const text = databaseErrorText({ code: '22023', message: 'timezone_unknown', hint: '{"timezone":7}' });
    assert.equal(text, t('error.db.timezone_unknown', { timezone: '7' }));
  });
});

describe('errors.ts: raw database text is never shown', () => {
  test('a Postgres error with a sentence in message shows only the SQLSTATE', () => {
    const text = databaseErrorText({ code: 'XX000', message: 'Internal raw sentence about table secrets', detail: 'more' });
    assert.equal(text, t('error.unknown', { code: 'XX000' }));
  });

  test('an error with neither code nor machine code shows the generic text', () => {
    assert.equal(databaseErrorText({ message: 'Some raw sentence' }), t('error.unknownNoCode'));
    assert.equal(databaseErrorText({}), t('error.unknownNoCode'));
  });

  test('a free-text message in Russian is not shown (old migrations raised such texts)', () => {
    const text = databaseErrorText({ code: '22023', message: 'Выдуманный текст ошибки базы' });
    assert.equal(text, t('error.unknown', { code: '22023' }));
  });
});

describe('errors.ts: network failures', () => {
  for (const message of [
    'Failed to fetch',
    'TypeError: Failed to fetch',
    'NetworkError when attempting to fetch resource.',
    'Load failed',
    'Network request failed',
  ]) {
    test(`"${message}" tells the user to check the connection`, () => {
      assert.equal(databaseErrorText({ message }), t('error.network'));
      assert.equal(databaseErrorText({ code: '', message }), t('error.network'));
    });
  }
});

describe('errors.ts: Postgres errors recognised by SQLSTATE and constraint name', () => {
  const cases = [
    ['no rights (42501)', { code: '42501', message: 'permission denied for table person' }, 'error.noRights'],
    [
      'row-level security without a code',
      { message: 'new row violates row-level security policy for table "cell"' },
      'error.noRights',
    ],
    [
      'duplicate email',
      { code: '23505', message: 'duplicate key value violates unique constraint "person_contact_email_key"' },
      'error.duplicateEmail',
    ],
    [
      'duplicate Discord',
      { code: '23505', message: 'duplicate key value violates unique constraint "person_contact_discord_key"' },
      'error.duplicateDiscord',
    ],
    [
      'other duplicate',
      { code: '23505', message: 'duplicate key value violates unique constraint "cell_name_key"' },
      'error.duplicateName',
    ],
    ['overlapping periods', { code: '23P01', message: 'conflicting key value violates exclusion constraint' }, 'error.overlap'],
    [
      'card type used in a pipeline',
      {
        code: '23503',
        message:
          'update or delete on table "card_type" violates foreign key constraint "pipeline_stage_card_type_fkey" on table "pipeline_stage"',
      },
      'error.cardTypeInPipeline',
    ],
    [
      'other missing reference',
      { code: '23503', message: 'insert or update on table "lane" violates foreign key constraint "lane_project_id_fkey"' },
      'error.missingReference',
    ],
    [
      'Discord ID format',
      { code: '23514', message: 'new row violates check constraint "person_contact_discord_user_id_check"' },
      'error.discordFormat',
    ],
    ['other check constraint', { code: '23514', message: 'new row violates check constraint "cell_name_check"' }, 'error.invalidValue'],
  ];
  for (const [name, error, key] of cases) {
    test(`${name} gets its own text`, () => {
      assert.equal(databaseErrorText(error), t(key));
    });
  }

  test('a 23514 without a check constraint in the text shows the generic text with the SQLSTATE', () => {
    assert.equal(databaseErrorText({ code: '23514', message: 'Some raw sentence' }), t('error.unknown', { code: '23514' }));
  });
});

describe('errors.ts: sign-in and other errors', () => {
  test('wrong password gets the wrong-credentials text', () => {
    assert.equal(errors.authErrorText({ message: 'Invalid login credentials' }), t('error.auth.invalidCredentials'));
  });

  test('unconfirmed email gets its own text', () => {
    assert.equal(errors.authErrorText({ message: 'Email not confirmed' }), t('error.auth.emailNotConfirmed'));
  });

  test('another sign-in error shows the code, then the HTTP status, never the raw message', () => {
    assert.equal(
      errors.authErrorText({ code: 'over_request_rate_limit', message: 'Raw auth text', status: 429 }),
      t('error.auth.failed', { code: 'over_request_rate_limit' }),
    );
    assert.equal(errors.authErrorText({ message: 'Raw auth text', status: 500 }), t('error.auth.failed', { code: '500' }));
    assert.equal(errors.authErrorText({ message: 'Raw auth text' }), t('error.auth.failedNoCode'));
  });

  test('a MopError keeps its ready text; other errors show only their type', () => {
    assert.equal(errors.errorText(new errors.MopError('Ready text')), 'Ready text');
    assert.equal(errors.errorText(new TypeError('raw')), t('error.unknown', { code: 'TypeError' }));
    assert.equal(errors.errorText(new Error('raw')), t('error.unknownNoCode'));
    assert.equal(errors.errorText('raw string'), t('error.unknownNoCode'));
    assert.equal(errors.errorText(null), t('error.unknownNoCode'));
  });

  test('the shared no-rights text is the dictionary one, not a hard-coded phrase', () => {
    assert.equal(errors.NO_RIGHTS, t('error.noRights'));
  });
});
