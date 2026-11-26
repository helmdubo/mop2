// Договор между базой и вебом об ошибках: база выбрасывает машинный код (миграции), код описан
// в глоссарии («Коды ошибок базы»), у кода есть текст в словаре веба (errors.ts → en.ts).
// Миграции и глоссарий читаются как текст. Запуск: npm test
import { errors, i18n, labels, ROOT } from './load.mjs';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

const { databaseErrorText } = errors;
const { t } = i18n;

const MACHINE_CODE = /^[a-z][a-z0-9_]*$/;
const MIGRATIONS = path.join(ROOT, 'supabase', 'migrations');
const GLOSSARY = path.join(ROOT, 'docs', 'glossary.md');

// ---------------------------------------------------------------------------------------------
// Разбор миграций
// ---------------------------------------------------------------------------------------------

// Убирает комментарии `--` до конца строки, не трогая строки в одинарных кавычках.
function stripComments(sql) {
  let out = '';
  let inString = false;
  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    if (inString) {
      out += ch;
      if (ch === "'") inString = false;
      continue;
    }
    if (ch === "'") {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === '-' && sql[i + 1] === '-') {
      while (i < sql.length && sql[i] !== '\n') i += 1;
      out += '\n';
      continue;
    }
    out += ch;
  }
  return out;
}

// Конец оператора: первая `;` вне одинарных кавычек.
function statementEnd(text, from) {
  let inString = false;
  for (let i = from; i < text.length; i += 1) {
    if (text[i] === "'") inString = !inString;
    else if (text[i] === ';' && !inString) return i;
  }
  return text.length;
}

function unquote(literal) {
  return literal.slice(1, -1).replace(/''/g, "'");
}

const RAISE_LEVELS = new Set(['debug', 'log', 'info', 'notice', 'warning', 'exception']);

// Ошибки (уровень exception), которые выбрасывает тело функции или блока do.
// Сообщение — первая строка после raise или `message = '...'` в using; без сообщения (повторный
// `raise;`) пропускается. Сообщение со склейкой или format() вернётся как null: такое тоже ошибка.
function raisedErrors(body) {
  const found = [];
  const raise = /\braise\b/gi;
  for (let match = raise.exec(body); match; match = raise.exec(body)) {
    const end = statementEnd(body, match.index);
    const statement = body.slice(match.index + match[0].length, end).trim();
    raise.lastIndex = end;
    const firstWord = /^([a-z_]+)/i.exec(statement)?.[1]?.toLowerCase();
    const level = firstWord && RAISE_LEVELS.has(firstWord) ? firstWord : 'exception';
    if (level !== 'exception') continue;
    const rest = firstWord === 'exception' ? statement.slice(firstWord.length).trim() : statement;
    if (rest === '') continue;
    const literal = /^'(?:[^']|'')*'/.exec(rest)?.[0];
    const usingMessage = /\bmessage\s*=\s*('(?:[^']|'')*')/i.exec(rest)?.[1];
    const message = literal ? unquote(literal) : usingMessage ? unquote(usingMessage) : null;
    const errcode = /\berrcode\s*=\s*'(\w+)'/i.exec(rest)?.[1] ?? null;
    found.push({ message, errcode, statement: `raise ${statement}` });
  }
  return found;
}

// Тела в долларовых кавычках: функции (последнее определение по имени побеждает, как в базе)
// и блоки do. Блок do — проверка внутри самой миграции: его ошибка останавливает миграцию
// и до человека не доходит.
function readMigrations() {
  const files = readdirSync(MIGRATIONS)
    .filter((name) => name.endsWith('.sql'))
    .sort();
  const functions = new Map();
  const doBlocks = [];
  for (const file of files) {
    const sql = stripComments(readFileSync(path.join(MIGRATIONS, file), 'utf8'));
    const dollar = /\$(\w*)\$([\s\S]*?)\$\1\$/g;
    let previousEnd = 0;
    for (let match = dollar.exec(sql); match; match = dollar.exec(sql)) {
      const before = sql.slice(previousEnd, match.index);
      const head = before.slice(before.lastIndexOf(';') + 1);
      previousEnd = match.index + match[0].length;
      const fn = /\bcreate\s+(?:or\s+replace\s+)?function\s+([\w."]+)/i.exec(head);
      if (fn) {
        functions.set(fn[1].replace(/"/g, '').toLowerCase(), { file, raises: raisedErrors(match[2]) });
      } else if (/\bdo\s*$/i.test(head)) {
        doBlocks.push({ file, raises: raisedErrors(match[2]) });
      }
    }
  }
  return { files, functions, doBlocks };
}

const migrations = readMigrations();

// Код → SQLSTATE по действующим (последним) определениям функций.
const migrationCodes = new Map();
for (const [name, fn] of migrations.functions) {
  for (const raised of fn.raises) {
    if (raised.message === null || !MACHINE_CODE.test(raised.message)) continue;
    const known = migrationCodes.get(raised.message);
    if (known && known.errcode !== raised.errcode) {
      throw new Error(`Code ${raised.message} is raised with two SQLSTATEs: ${known.errcode}, ${raised.errcode}`);
    }
    migrationCodes.set(raised.message, { errcode: raised.errcode, where: `${name} (${fn.file})` });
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

  test('errors from checks inside a migration (do blocks) stop the migration and are not in the contract', () => {
    const selfChecks = migrations.doBlocks.flatMap((block) => block.raises.map((r) => r.message));
    for (const code of selfChecks) {
      assert.ok(!migrationCodes.has(code), `${code} is both a migration self-check and a user-facing code`);
    }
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

  test('NO_RIGHTS is the no-rights dictionary text', () => {
    assert.equal(errors.NO_RIGHTS, t('error.noRights'));
  });
});
