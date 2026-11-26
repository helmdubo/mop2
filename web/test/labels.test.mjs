// Подписи значений из базы (web/src/labels.ts). Запуск: npm test
import { en, i18n, labels, plainSpaces } from './load.mjs';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

const { t } = i18n;

describe('labels: roles, permissions, countries', () => {
  test('a known role is labelled from the dictionary, not by its database name', () => {
    assert.equal(labels.roleLabel('pm', 'Invented database name'), en['role.pm']);
    assert.equal(
      labels.roleRowLabel({ key: 'cell_lead', name: 'Invented database name', position: 1 }),
      en['role.cell_lead'],
    );
  });

  test('a role the Founder added himself shows its database name, or the key when there is none', () => {
    assert.equal(labels.roleLabel('invented_role', 'Invented Role'), 'Invented Role');
    assert.equal(labels.roleLabel('invented_role'), 'invented_role');
    assert.equal(labels.roleLabel('invented_role', ''), 'invented_role');
    assert.equal(labels.roleRowLabel({ key: 'invented_role', name: 'Invented Role', position: 1 }), 'Invented Role');
  });

  test('a known permission is labelled and described from the dictionary', () => {
    const row = { key: 'manage_projects', name: 'Database name', description: 'Database description', position: 1 };
    assert.equal(labels.permissionLabel('manage_projects', row), en['permission.manage_projects.name']);
    assert.equal(labels.permissionDescription('manage_projects', row), en['permission.manage_projects.description']);
  });

  test('an unknown permission falls back to its database name and description, then to the key and nothing', () => {
    const row = { key: 'invented_action', name: 'Invented action', description: 'Invented description', position: 1 };
    assert.equal(labels.permissionLabel('invented_action', row), 'Invented action');
    assert.equal(labels.permissionDescription('invented_action', row), 'Invented description');
    assert.equal(labels.permissionLabel('invented_action'), 'invented_action');
    assert.equal(labels.permissionDescription('invented_action'), '');
  });

  test('databaseName and databaseDescription handle a missing row or empty values', () => {
    assert.equal(labels.databaseName(undefined, 'key'), 'key');
    assert.equal(labels.databaseName({ name: null }, 'key'), 'key');
    assert.equal(labels.databaseName({ name: 'Name' }, 'key'), 'Name');
    assert.equal(labels.databaseDescription(undefined), '');
    assert.equal(labels.databaseDescription({ description: null }), '');
  });

  test('a country is named by the browser from its code; an unknown code uses the database name', () => {
    assert.equal(labels.countryLabel('DE', { code: 'DE', name: 'Database Germany' }), 'Germany');
    assert.equal(labels.countryLabel('QZ', { code: 'QZ', name: 'Invented Land' }), 'Invented Land');
    assert.equal(labels.countryLabel('not-a-code', { code: 'not-a-code', name: 'Invented Land' }), 'Invented Land');
    assert.equal(labels.countryLabel('QZ'), 'QZ');
  });

  test('countries are sorted by the shown name and the original list is kept', () => {
    const list = [
      { code: 'DE', name: 'A database name' },
      { code: 'QZ', name: 'Brave Invented Land' },
      { code: 'AT', name: 'Z database name' },
    ];
    const sorted = labels.sortCountries(list);
    assert.deepEqual(
      sorted.map((country) => country.code),
      ['AT', 'QZ', 'DE'],
    );
    assert.deepEqual(
      list.map((country) => country.code),
      ['DE', 'QZ', 'AT'],
    );
  });
});

describe('labels: system values', () => {
  const lists = [
    ['status categories', labels.STATUS_CATEGORIES, labels.statusCategoryLabel, 'statusCategory'],
    ['card kinds', labels.CARD_KINDS, labels.cardKindLabel, 'cardKind'],
    ['work classes', labels.WORK_CLASSES, labels.workClassLabel, 'workClass'],
    ['project kinds', labels.PROJECT_KINDS, labels.projectKindLabel, 'projectKind'],
    ['logged tables (History filter)', labels.LOGGED_TABLES, labels.tableLabel, 'table'],
  ];
  for (const [name, values, label, prefix] of lists) {
    test(`every value in ${name} has a dictionary label (no database code on screen)`, () => {
      assert.ok(values.length > 0);
      for (const value of values) {
        assert.equal(label(value), en[`${prefix}.${value}`], `${prefix}.${value} is missing in en.ts`);
      }
    });
  }

  test('value labels come from the dictionary by key', () => {
    assert.equal(labels.personStatusLabel('former'), en['personStatus.former']);
    assert.equal(labels.assignmentStateLabel('future'), en['assignmentState.future']);
    assert.equal(labels.viaLabel('bot'), en['via.bot']);
    assert.equal(labels.changeActionLabel('update'), en['changeAction.update']);
  });

  test('a value the dictionary does not know is shown as is', () => {
    for (const label of [
      labels.personStatusLabel,
      labels.assignmentStateLabel,
      labels.statusCategoryLabel,
      labels.cardKindLabel,
      labels.workClassLabel,
      labels.projectKindLabel,
      labels.viaLabel,
      labels.changeActionLabel,
      labels.tableLabel,
      labels.fieldLabel,
    ]) {
      assert.equal(label('invented_value'), 'invented_value');
    }
  });

  test('a key that only looks like a dictionary method is not taken from the object prototype', () => {
    assert.equal(labels.tableLabel('constructor'), 'constructor');
    assert.equal(labels.roleLabel('toString', 'Fallback'), 'Fallback');
  });
});

describe('labels: dates', () => {
  // 2026-03-01 05:30 UTC: на Гавайях (пояс тестов) ещё 28 февраля, в Токио уже 1 марта.
  const NOW = Date.UTC(2026, 2, 1, 5, 30);

  test("today in a person's time zone is the date there, not in the browser", (context) => {
    context.mock.timers.enable({ apis: ['Date'], now: NOW });
    assert.equal(labels.todayIn('Asia/Tokyo'), '2026-03-01');
    assert.equal(labels.todayIn('Pacific/Honolulu'), '2026-02-28');
    assert.equal(labels.todayIn('UTC'), '2026-03-01');
  });

  test('without a time zone today is the browser date (local, not UTC)', (context) => {
    context.mock.timers.enable({ apis: ['Date'], now: NOW });
    assert.equal(labels.browserToday(), '2026-02-28');
    assert.equal(labels.todayIn(undefined), '2026-02-28');
    assert.equal(labels.todayIn(''), '2026-02-28');
  });

  test('a role period shows both dates, or that it is open-ended', () => {
    assert.equal(
      plainSpaces(labels.formatPeriod('2026-01-05', '2026-12-31')),
      t('period.closed', { from: 'Jan 5, 2026', to: 'Dec 31, 2026' }),
    );
    assert.equal(plainSpaces(labels.formatPeriod('2026-01-05', null)), t('period.open', { from: 'Jan 5, 2026' }));
  });

  test('screens importing dates from labels get the same formatting as everywhere else', () => {
    assert.equal(labels.formatDate, i18n.formatDate);
    assert.equal(labels.formatDateTime, i18n.formatDateTime);
  });
});

