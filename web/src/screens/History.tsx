import { useEffect, useState, type ReactNode } from 'react';
import {
  listCardTypes,
  listCells,
  listChangeLog,
  listCountries,
  listPermissions,
  listPersons,
  listPipelines,
  listProjects,
  listRoles,
} from '../api';
import { errorText } from '../errors';
import { useAction, useLoad } from '../hooks';
import { t } from '../i18n';
import {
  LOGGED_TABLES,
  cardKindLabel,
  changeActionLabel,
  countryLabel,
  fieldLabel,
  formatDate,
  formatDateTime,
  permissionLabel,
  personStatusLabel,
  projectKindLabel,
  roleLabel,
  roleRowLabel,
  statusCategoryLabel,
  tableLabel,
  viaLabel,
  workClassLabel,
} from '../labels';
import type { ChangeLogEntry } from '../types';
import { ErrorText, Loading, Page } from '../ui';

const PAGE_SIZE = 100;

// Справочники, чтобы показать в журнале названия вместо кодов.
async function loadLookups() {
  const [persons, cells, roles, permissions, cardTypes, pipelines, projects, countries] = await Promise.all([
    listPersons(),
    listCells(),
    listRoles(),
    listPermissions(),
    listCardTypes(),
    listPipelines(),
    listProjects(),
    listCountries(),
  ]);
  const map = <T,>(items: T[], key: (item: T) => string, label: (item: T) => string) =>
    new Map(items.map((item) => [key(item), label(item)]));
  return {
    person: map(persons, (item) => item.id, (item) => item.display_name),
    cell: map(cells, (item) => item.id, (item) => item.name),
    role: map(roles, (item) => item.key, (item) => roleRowLabel(item)),
    permission: map(permissions, (item) => item.key, (item) => permissionLabel(item.key, item)),
    cardType: map(cardTypes, (item) => item.id, (item) => item.name),
    pipeline: map(pipelines, (item) => item.id, (item) => item.name),
    project: map(projects, (item) => item.id, (item) => item.name),
    country: map(countries, (item) => item.code, (item) => countryLabel(item.code, item)),
  };
}

type Lookups = Awaited<ReturnType<typeof loadLookups>>;
type Row = Record<string, unknown>;

function text(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

function lookup(map: Map<string, string> | undefined, value: unknown): string {
  const raw = text(value);
  return map?.get(raw) ?? raw;
}

function formatValue(table: string, field: string, value: unknown, lookups: Lookups | undefined): string {
  if (value === null || value === undefined || value === '') return t('history.emptyValue');
  if (typeof value === 'boolean') return value ? t('common.yes') : t('common.no');
  const raw = text(value);
  switch (field) {
    case 'person_id':
    case 'actor_person_id':
      return lookup(lookups?.person, value);
    case 'cell_id':
      return lookup(lookups?.cell, value);
    case 'role_key':
      return lookups?.role.get(raw) ?? roleLabel(raw);
    case 'permission_key':
      return lookups?.permission.get(raw) ?? permissionLabel(raw);
    case 'country_code':
      return lookups?.country.get(raw) ?? countryLabel(raw);
    case 'card_type_id':
    case 'object_card_type_id':
      return lookup(lookups?.cardType, value);
    case 'pipeline_id':
      return lookup(lookups?.pipeline, value);
    case 'project_id':
      return lookup(lookups?.project, value);
    case 'valid_from':
    case 'valid_to':
      return formatDate(raw);
    case 'created_at':
      return formatDateTime(raw);
    case 'status':
      return table === 'person' ? personStatusLabel(raw) : raw;
    case 'category':
      return statusCategoryLabel(raw);
    case 'work_class':
      return workClassLabel(raw);
    case 'kind':
      if (table === 'card_type') return cardKindLabel(raw);
      if (table === 'project') return projectKindLabel(raw);
      return raw;
    default:
      return raw;
  }
}

// Название записи: name или display_name, а для строк без названия — из чего она состоит.
function recordTitle(entry: ChangeLogEntry, lookups: Lookups | undefined): string {
  const row: Row = entry.new_data ?? entry.old_data ?? entry.row_key;
  const value = (field: string) => formatValue(entry.table_name, field, row[field], lookups);
  if (typeof row.name === 'string') return row.name;
  if (typeof row.display_name === 'string') return row.display_name;
  switch (entry.table_name) {
    case 'role_assignment': {
      const cell = row.cell_id ? ` (${value('cell_id')})` : '';
      return `${value('person_id')} — ${value('role_key')}${cell}`;
    }
    case 'person_contact':
      return value('person_id');
    case 'role_permission':
      return `${value('role_key')} — ${value('permission_key')}`;
    case 'pipeline_stage':
      return `${value('pipeline_id')} — ${value('card_type_id')}`;
    default:
      return text(entry.row_key);
  }
}

function changedFields(oldData: Row, newData: Row): string[] {
  const keys = new Set([...Object.keys(oldData), ...Object.keys(newData)]);
  return [...keys].filter((key) => JSON.stringify(oldData[key]) !== JSON.stringify(newData[key]));
}

function Details({ entry, lookups }: { entry: ChangeLogEntry; lookups: Lookups | undefined }): ReactNode {
  const title = recordTitle(entry, lookups);
  if (entry.action !== 'update' || !entry.old_data || !entry.new_data) return title;
  const oldData = entry.old_data;
  const newData = entry.new_data;
  return (
    <>
      <div className="muted">{title}</div>
      <ul className="diff">
        {changedFields(oldData, newData).map((field) => (
          <li key={field}>
            {fieldLabel(field)}: {formatValue(entry.table_name, field, oldData[field], lookups)} →{' '}
            {formatValue(entry.table_name, field, newData[field], lookups)}
          </li>
        ))}
      </ul>
    </>
  );
}

type LogPage = { table: string; version: number; entries: ChangeLogEntry[]; hasMore: boolean };

export function HistoryScreen() {
  const lookups = useLoad(loadLookups);
  const more = useAction();
  const [table, setTable] = useState('');
  const [version, setVersion] = useState(0);
  const [page, setPage] = useState<LogPage | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    listChangeLog({ table: table || null, beforeId: null, limit: PAGE_SIZE }).then(
      (entries) => {
        if (!active) return;
        setPage({ table, version, entries, hasMore: entries.length === PAGE_SIZE });
        setError(null);
      },
      (caught: unknown) => {
        if (active) setError(errorText(caught));
      },
    );
    return () => {
      active = false;
    };
  }, [table, version]);

  const current = page && page.table === table && page.version === version ? page : null;

  async function loadMore() {
    if (!current) return;
    const last = current.entries[current.entries.length - 1];
    if (!last) return;
    await more.run(async () => {
      const entries = await listChangeLog({ table: table || null, beforeId: last.id, limit: PAGE_SIZE });
      setPage((previous) =>
        previous === current
          ? { ...previous, entries: [...previous.entries, ...entries], hasMore: entries.length === PAGE_SIZE }
          : previous,
      );
    });
  }

  function personName(id: string | null): string {
    if (!id) return t('history.system');
    return lookups.data?.person.get(id) ?? id;
  }

  return (
    <Page crumbs={[{ label: t('nav.group.admin') }, { label: t('nav.history') }]} title={t('nav.history')}>
      <div className="toolbar">
        <label className="inline-label">
          <span className="cap">{t('history.filter')}</span>
          <select value={table} onChange={(event) => setTable(event.target.value)}>
            <option value="">{t('history.all')}</option>
            {LOGGED_TABLES.map((key) => (
              <option key={key} value={key}>
                {tableLabel(key)}
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={() => setVersion((v) => v + 1)}>
          {t('history.refresh')}
        </button>
      </div>
      <ErrorText error={lookups.error} />
      <ErrorText error={error} />
      {!current ? (
        error ? null : <Loading />
      ) : (
        <>
          <div className="table-scroll">
            <table className="table history">
              <thead>
                <tr>
                  <th>{t('history.col.when')}</th>
                  <th>{t('history.col.who')}</th>
                  <th>{t('history.col.via')}</th>
                  <th>{t('history.col.what')}</th>
                  <th>{t('history.col.action')}</th>
                  <th>{t('history.col.details')}</th>
                </tr>
              </thead>
              <tbody>
                {current.entries.map((entry) => (
                  <tr key={entry.id}>
                    <td className="nowrap">{formatDateTime(entry.at)}</td>
                    <td>{personName(entry.actor_person_id)}</td>
                    <td>{viaLabel(entry.via)}</td>
                    <td>{tableLabel(entry.table_name)}</td>
                    <td>{changeActionLabel(entry.action)}</td>
                    <td>
                      <Details entry={entry} lookups={lookups.data} />
                    </td>
                  </tr>
                ))}
                {current.entries.length === 0 && (
                  <tr>
                    <td colSpan={6} className="muted">
                      {t('history.empty')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <ErrorText error={more.error} />
          {current.hasMore && (
            <button type="button" disabled={more.busy} onClick={() => void loadMore()}>
              {t('history.more')}
            </button>
          )}
        </>
      )}
    </Page>
  );
}
