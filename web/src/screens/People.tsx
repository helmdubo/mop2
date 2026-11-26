import { useState, type FormEvent } from 'react';
import {
  createAssignment,
  createContact,
  createPerson,
  deleteAssignment,
  listAssignments,
  listCells,
  listContacts,
  listCountries,
  listCountryTimezones,
  listPersons,
  listRoles,
  setAssignmentEnd,
  updateContact,
  updatePerson,
  type PersonPatch,
} from '../api';
import { errorText } from '../errors';
import { navigate, useAction, useLoad } from '../hooks';
import { t, tPlural } from '../i18n';
import {
  assignmentStateLabel,
  countryLabel,
  databaseName,
  formatDate,
  personStatusLabel,
  roleLabel,
  roleRowLabel,
  sortCountries,
  todayIn,
} from '../labels';
import type { AssignmentState, Person, PersonStatus, RoleAssignment, StaffMe } from '../types';
import { Block, DrawerForm, ErrorText, LoadState, Loading, Page, Tag, optional, type Crumb } from '../ui';

async function loadPeople() {
  const [persons, contacts, assignments, cells, roles, countries, timezones] = await Promise.all([
    listPersons(),
    listContacts(),
    listAssignments(),
    listCells(),
    listRoles(),
    listCountries(),
    listCountryTimezones(),
  ]);
  return { persons, contacts, assignments, cells, roles, countries: sortCountries(countries), timezones };
}

type PeopleData = Awaited<ReturnType<typeof loadPeople>>;

const PEOPLE_CRUMBS: Crumb[] = [{ label: t('nav.group.team') }, { label: t('nav.people'), href: '#people' }];

function roleName(data: PeopleData, key: string): string {
  const role = data.roles.find((item) => item.key === key);
  return roleLabel(key, role ? databaseName(role, key) : undefined);
}

function cellName(data: PeopleData, id: string | null): string {
  if (!id) return '';
  return data.cells.find((cell) => cell.id === id)?.name ?? '';
}

function countryName(data: PeopleData, code: string): string {
  return countryLabel(
    code,
    data.countries.find((country) => country.code === code),
  );
}

function zonesOf(data: PeopleData, code: string): string[] {
  return data.timezones.filter((zone) => zone.country_code === code).map((zone) => zone.timezone);
}

function describeRole(data: PeopleData, assignment: RoleAssignment): string {
  const cell = cellName(data, assignment.cell_id);
  return cell ? `${roleName(data, assignment.role_key)} · ${cell}` : roleName(data, assignment.role_key);
}

function emptyToNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

const STATE_TONE: Record<AssignmentState, 'ok' | 'warn' | 'neutral'> = {
  active: 'ok',
  future: 'warn',
  ended: 'neutral',
};

function StatusTag({ status }: { status: PersonStatus }) {
  return <Tag tone={status === 'former' ? 'neutral' : 'ok'}>{personStatusLabel(status)}</Tag>;
}

export function PeopleScreen({
  me,
  refreshMe,
  selectedId,
}: {
  me: StaffMe;
  refreshMe: () => void;
  selectedId: string | null;
}) {
  const people = useLoad(loadPeople);
  // Предупреждение, которое нужно показать на странице человека (например, контакты не сохранились).
  const [notice, setNotice] = useState<{ personId: string; text: string } | null>(null);
  // Только что добавленный человек: пока список не перечитан, его страница показывает «Loading…».
  const [createdId, setCreatedId] = useState<string | null>(null);

  // После изменений людей и ролей «кто я» тоже может измениться: перечитываем и его.
  function reload() {
    people.reload();
    refreshMe();
  }

  return (
    <LoadState data={people.data} error={people.error}>
      {(data) => {
        if (selectedId) {
          const person = data.persons.find((item) => item.id === selectedId);
          return person ? (
            <PersonPage
              key={person.id}
              me={me}
              data={data}
              person={person}
              reload={reload}
              notice={notice?.personId === person.id ? notice.text : null}
            />
          ) : selectedId === createdId ? (
            <Loading />
          ) : (
            <Page crumbs={PEOPLE_CRUMBS} title={t('nav.people')}>
              <p>{t('people.notFound')}</p>
              <p>
                <a href="#people">← {t('nav.people')}</a>
              </p>
            </Page>
          );
        }
        return (
          <PeopleList
            me={me}
            data={data}
            reload={reload}
            onCreated={(personId, warning) => {
              setCreatedId(personId);
              setNotice(warning ? { personId, text: warning } : null);
              navigate('people', personId);
            }}
          />
        );
      }}
    </LoadState>
  );
}

function PeopleList({
  me,
  data,
  reload,
  onCreated,
}: {
  me: StaffMe;
  data: PeopleData;
  reload: () => void;
  onCreated: (personId: string, warning: string | null) => void;
}) {
  const [showFormer, setShowFormer] = useState(false);
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const needle = query.trim().toLocaleLowerCase();
  const persons = data.persons.filter(
    (person) =>
      (showFormer || person.status !== 'former') &&
      (needle === '' || person.display_name.toLocaleLowerCase().includes(needle)),
  );

  return (
    <Page
      crumbs={[{ label: t('nav.group.team') }, { label: t('nav.people') }]}
      title={t('nav.people')}
      action={
        me.is_founder && (
          <button type="button" className="primary" onClick={() => setAdding(true)}>
            {t('people.add')}
          </button>
        )
      }
    >
      {adding && (
        <AddPersonDrawer
          data={data}
          onCancel={() => setAdding(false)}
          onDone={(personId, warning) => {
            setAdding(false);
            reload();
            onCreated(personId, warning);
          }}
        />
      )}

      <div className="toolbar">
        <input
          type="search"
          placeholder={t('people.search')}
          aria-label={t('people.search')}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <label className="checkbox">
          <input type="checkbox" checked={showFormer} onChange={(event) => setShowFormer(event.target.checked)} />
          {t('people.showFormer')}
        </label>
        <span className="fill" />
        <span className="cap">{tPlural('common.records', persons.length)}</span>
      </div>

      <div className="table-scroll">
        <table className="table">
          <thead>
            <tr>
              <th>{t('people.col.name')}</th>
              <th>{t('people.col.roles')}</th>
              <th>{t('people.col.country')}</th>
              <th>{t('people.col.status')}</th>
            </tr>
          </thead>
          <tbody>
            {persons.map((person) => {
              const active = data.assignments.filter((item) => item.person_id === person.id && item.state === 'active');
              return (
                <tr
                  key={person.id}
                  className={person.status === 'former' ? 'clickable dimmed' : 'clickable'}
                  onClick={(event) => {
                    // Щелчок по самой ссылке (в том числе с Ctrl — «в новой вкладке») делает браузер.
                    if ((event.target as HTMLElement).closest('a')) return;
                    navigate('people', person.id);
                  }}
                >
                  <td>
                    <a href={`#people/${encodeURIComponent(person.id)}`}>{person.display_name}</a>
                  </td>
                  <td>
                    {active.length ? (
                      active.map((item) => describeRole(data, item)).join(', ')
                    ) : (
                      <span className="muted">{t('people.noRole')}</span>
                    )}
                  </td>
                  <td>
                    {countryName(data, person.country_code)}
                    <span className="muted"> · {person.timezone}</span>
                  </td>
                  <td>
                    <StatusTag status={person.status} />
                  </td>
                </tr>
              );
            })}
            {persons.length === 0 && (
              <tr>
                <td colSpan={4} className="muted">
                  {t('people.empty')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Page>
  );
}

// Страна и часовой пояс: пояса — только выбранной страны; если пояс один, он выбирается сразу.
function CountryTimezoneFields({
  data,
  country,
  timezone,
  onChange,
}: {
  data: PeopleData;
  country: string;
  timezone: string;
  onChange: (country: string, timezone: string) => void;
}) {
  const zones = country ? zonesOf(data, country) : [];
  return (
    <>
      <label>
        <span>{t('person.country')}</span>
        <select
          required
          value={country}
          onChange={(event) => {
            const code = event.target.value;
            const next = zonesOf(data, code);
            onChange(code, next.length === 1 ? (next[0] ?? '') : '');
          }}
        >
          <option value="">{t('person.chooseCountry')}</option>
          {data.countries.map((item) => (
            <option key={item.code} value={item.code}>
              {countryLabel(item.code, item)}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span>{t('person.timezone')}</span>
        <select
          required
          value={timezone}
          disabled={!country}
          onChange={(event) => onChange(country, event.target.value)}
        >
          <option value="">{t('person.chooseTimezone')}</option>
          {zones.map((zone) => (
            <option key={zone} value={zone}>
              {zone}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}

function AddPersonDrawer({
  data,
  onCancel,
  onDone,
}: {
  data: PeopleData;
  onCancel: () => void;
  onDone: (personId: string, warning: string | null) => void;
}) {
  const action = useAction();
  const [name, setName] = useState('');
  const [country, setCountry] = useState('');
  const [timezone, setTimezone] = useState('');
  const [email, setEmail] = useState('');
  const [discord, setDiscord] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    const result: { id: string | null; warning: string | null } = { id: null, warning: null };
    const ok = await action.run(async () => {
      const person = await createPerson({ display_name: name.trim(), country_code: country, timezone });
      result.id = person.id;
      const contact = { email: emptyToNull(email), discord_user_id: emptyToNull(discord) };
      if (contact.email !== null || contact.discord_user_id !== null) {
        try {
          await createContact(person.id, contact);
        } catch (error) {
          result.warning = t('person.contactWarning', { error: errorText(error) });
        }
      }
    });
    if (ok && result.id) onDone(result.id, result.warning);
  }

  return (
    <DrawerForm
      title={t('person.newTitle')}
      submitLabel={t('common.add')}
      busy={action.busy}
      error={action.error}
      onSubmit={submit}
      onCancel={onCancel}
    >
      <label>
        <span>{t('person.name')}</span>
        <input required autoFocus maxLength={200} value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      <CountryTimezoneFields
        data={data}
        country={country}
        timezone={timezone}
        onChange={(nextCountry, nextZone) => {
          setCountry(nextCountry);
          setTimezone(nextZone);
        }}
      />
      <label>
        <span>{optional(t('person.email'))}</span>
        <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} />
        <span className="hint">{t('person.emailHint')}</span>
      </label>
      <label>
        <span>{optional(t('person.discord'))}</span>
        <input inputMode="numeric" value={discord} onChange={(event) => setDiscord(event.target.value)} />
        <span className="hint">{t('person.discordHint')}</span>
      </label>
    </DrawerForm>
  );
}

type PersonDrawer = 'edit' | 'contacts' | 'assign' | null;

function PersonPage({
  me,
  data,
  person,
  reload,
  notice,
}: {
  me: StaffMe;
  data: PeopleData;
  person: Person;
  reload: () => void;
  notice: string | null;
}) {
  const [drawer, setDrawer] = useState<PersonDrawer>(null);
  const contact = data.contacts.find((item) => item.person_id === person.id);
  const assignments = data.assignments.filter((item) => item.person_id === person.id);

  function done() {
    setDrawer(null);
    reload();
  }

  return (
    <Page
      crumbs={[...PEOPLE_CRUMBS, { label: person.display_name }]}
      title={person.display_name}
      tag={<StatusTag status={person.status} />}
      action={
        me.is_founder && (
          <button type="button" onClick={() => setDrawer('edit')}>
            {t('person.edit')}
          </button>
        )
      }
    >
      <ErrorText error={notice} />

      <Block title={t('person.details')}>
        <dl className="facts">
          <dt>{t('person.country')}</dt>
          <dd>{countryName(data, person.country_code)}</dd>
          <dt>{t('person.timezone')}</dt>
          <dd>{person.timezone}</dd>
        </dl>
      </Block>

      <Block
        title={t('person.contacts')}
        actions={
          me.is_founder && (
            <button type="button" className="small" onClick={() => setDrawer('contacts')}>
              {t('person.editContacts')}
            </button>
          )
        }
      >
        {contact ? (
          <dl className="facts">
            <dt>{t('person.email')}</dt>
            <dd>{contact.email ?? <span className="muted">{t('person.notSet')}</span>}</dd>
            <dt>{t('person.discord')}</dt>
            <dd>{contact.discord_user_id ?? <span className="muted">{t('person.notSet')}</span>}</dd>
            <dt>{t('person.login')}</dt>
            <dd>
              {contact.user_id ? t('person.loginLinked') : <span className="muted">{t('person.loginNotLinked')}</span>}
            </dd>
          </dl>
        ) : (
          <p className="muted">{me.is_founder ? t('person.contactsEmpty') : t('person.contactsHidden')}</p>
        )}
      </Block>

      <Block
        title={t('roles.title')}
        actions={
          me.is_founder && (
            <button type="button" className="small" onClick={() => setDrawer('assign')}>
              {t('roles.assign')}
            </button>
          )
        }
      >
        <AssignmentsTable me={me} data={data} assignments={assignments} reload={reload} />
      </Block>

      {drawer === 'edit' && (
        <EditPersonDrawer data={data} person={person} onCancel={() => setDrawer(null)} onDone={done} />
      )}
      {drawer === 'contacts' && (
        <ContactDrawer
          personId={person.id}
          exists={contact !== undefined}
          email={contact?.email ?? ''}
          discord={contact?.discord_user_id ?? ''}
          onCancel={() => setDrawer(null)}
          onDone={done}
        />
      )}
      {drawer === 'assign' && (
        <AssignRoleDrawer data={data} personId={person.id} onCancel={() => setDrawer(null)} onDone={done} />
      )}
    </Page>
  );
}

function EditPersonDrawer({
  data,
  person,
  onCancel,
  onDone,
}: {
  data: PeopleData;
  person: Person;
  onCancel: () => void;
  onDone: () => void;
}) {
  const action = useAction();
  const [name, setName] = useState(person.display_name);
  const [country, setCountry] = useState(person.country_code);
  const [timezone, setTimezone] = useState(person.timezone);
  const [status, setStatus] = useState<PersonStatus>(person.status);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const patch: PersonPatch = {};
    if (name.trim() !== person.display_name) patch.display_name = name.trim();
    if (country !== person.country_code) patch.country_code = country;
    if (timezone !== person.timezone) patch.timezone = timezone;
    if (status !== person.status) patch.status = status;
    if (Object.keys(patch).length === 0) {
      onCancel();
      return;
    }
    if (await action.run(() => updatePerson(person.id, patch))) onDone();
  }

  return (
    <DrawerForm
      title={t('person.editTitle')}
      submitLabel={t('common.save')}
      busy={action.busy}
      error={action.error}
      onSubmit={submit}
      onCancel={onCancel}
    >
      <label>
        <span>{t('person.name')}</span>
        <input required autoFocus maxLength={200} value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      <CountryTimezoneFields
        data={data}
        country={country}
        timezone={timezone}
        onChange={(nextCountry, nextZone) => {
          setCountry(nextCountry);
          setTimezone(nextZone);
        }}
      />
      <label>
        <span>{t('person.status')}</span>
        <select value={status} onChange={(event) => setStatus(event.target.value as PersonStatus)}>
          <option value="employee">{personStatusLabel('employee')}</option>
          <option value="former">{personStatusLabel('former')}</option>
        </select>
      </label>
    </DrawerForm>
  );
}

function ContactDrawer({
  personId,
  exists,
  email: initialEmail,
  discord: initialDiscord,
  onCancel,
  onDone,
}: {
  personId: string;
  exists: boolean;
  email: string;
  discord: string;
  onCancel: () => void;
  onDone: () => void;
}) {
  const action = useAction();
  const [email, setEmail] = useState(initialEmail);
  const [discord, setDiscord] = useState(initialDiscord);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const input = { email: emptyToNull(email), discord_user_id: emptyToNull(discord) };
    const ok = await action.run(() => (exists ? updateContact(personId, input) : createContact(personId, input)));
    if (ok) onDone();
  }

  return (
    <DrawerForm
      title={t('person.contactsTitle')}
      submitLabel={t('common.save')}
      busy={action.busy}
      error={action.error}
      onSubmit={submit}
      onCancel={onCancel}
    >
      <label>
        <span>{t('person.email')}</span>
        <input type="email" autoFocus value={email} onChange={(event) => setEmail(event.target.value)} />
        <span className="hint">
          {t('person.emailHint')} {t('person.emailChangeHint')}
        </span>
      </label>
      <label>
        <span>{t('person.discord')}</span>
        <input inputMode="numeric" value={discord} onChange={(event) => setDiscord(event.target.value)} />
        <span className="hint">{t('person.discordHint')}</span>
      </label>
    </DrawerForm>
  );
}

function AssignRoleDrawer({
  data,
  personId,
  onCancel,
  onDone,
}: {
  data: PeopleData;
  personId: string;
  onCancel: () => void;
  onDone: () => void;
}) {
  const action = useAction();
  const [roleKey, setRoleKey] = useState('');
  const [cellId, setCellId] = useState('');
  const [validFrom, setValidFrom] = useState(() =>
    todayIn(data.persons.find((item) => item.id === personId)?.timezone),
  );
  const [validTo, setValidTo] = useState('');
  const [note, setNote] = useState('');
  const role = data.roles.find((item) => item.key === roleKey);
  const needsCell = role?.is_cell_role ?? false;
  const cells = data.cells.filter((cell) => !cell.is_archived);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const ok = await action.run(() =>
      createAssignment({
        person_id: personId,
        role_key: roleKey,
        cell_id: needsCell ? emptyToNull(cellId) : null,
        valid_from: validFrom,
        valid_to: emptyToNull(validTo),
        note: emptyToNull(note),
      }),
    );
    if (ok) onDone();
  }

  return (
    <DrawerForm
      title={t('roles.assign')}
      submitLabel={t('roles.assign')}
      busy={action.busy}
      error={action.error}
      onSubmit={submit}
      onCancel={onCancel}
    >
      <label>
        <span>{t('roles.role')}</span>
        <select
          required
          autoFocus
          value={roleKey}
          onChange={(event) => {
            const next = data.roles.find((item) => item.key === event.target.value);
            setRoleKey(event.target.value);
            if (!next?.is_cell_role) setCellId('');
          }}
        >
          <option value="">{t('roles.chooseRole')}</option>
          {data.roles.map((item) => (
            <option key={item.key} value={item.key}>
              {roleRowLabel(item)}
            </option>
          ))}
        </select>
      </label>
      {needsCell && (
        <label>
          <span>{t('roles.cell')}</span>
          <select required value={cellId} onChange={(event) => setCellId(event.target.value)}>
            <option value="">{t('roles.chooseCell')}</option>
            {cells.map((cell) => (
              <option key={cell.id} value={cell.id}>
                {cell.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        <span>{t('roles.from')}</span>
        <input type="date" required value={validFrom} onChange={(event) => setValidFrom(event.target.value)} />
      </label>
      <label>
        <span>{optional(t('roles.to'))}</span>
        <input type="date" value={validTo} onChange={(event) => setValidTo(event.target.value)} />
        <span className="hint">{t('roles.toHint')}</span>
      </label>
      <label>
        <span>{optional(t('roles.note'))}</span>
        <input maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />
      </label>
    </DrawerForm>
  );
}

function CloseRoleDrawer({
  label,
  assignmentId,
  initialDate,
  onCancel,
  onDone,
}: {
  label: string;
  assignmentId: string;
  initialDate: string;
  onCancel: () => void;
  onDone: () => void;
}) {
  const action = useAction();
  const [date, setDate] = useState(initialDate);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (await action.run(() => setAssignmentEnd(assignmentId, date))) onDone();
  }

  return (
    <DrawerForm
      title={t('roles.close')}
      submitLabel={t('common.save')}
      busy={action.busy}
      error={action.error}
      onSubmit={submit}
      onCancel={onCancel}
    >
      <p>{label}</p>
      <label>
        <span>{t('roles.to')}</span>
        <input type="date" required autoFocus value={date} onChange={(event) => setDate(event.target.value)} />
        <span className="hint">{t('roles.closeHint')}</span>
      </label>
    </DrawerForm>
  );
}

function AssignmentsTable({
  me,
  data,
  assignments,
  reload,
}: {
  me: StaffMe;
  data: PeopleData;
  assignments: RoleAssignment[];
  reload: () => void;
}) {
  const action = useAction();
  const [closing, setClosing] = useState<RoleAssignment | null>(null);

  if (assignments.length === 0) return <p className="muted">{t('roles.empty')}</p>;

  async function remove(assignment: RoleAssignment) {
    const label = describeRole(data, assignment);
    if (!window.confirm(t('roles.deleteConfirm', { role: label }))) return;
    if (await action.run(() => deleteAssignment(assignment.id))) reload();
  }

  return (
    <>
      <ErrorText error={action.error} />
      <div className="table-scroll">
        <table className="table">
          <thead>
            <tr>
              <th>{t('roles.role')}</th>
              <th>{t('roles.cell')}</th>
              <th>{t('roles.from')}</th>
              <th>{t('roles.to')}</th>
              <th>{t('roles.state')}</th>
              <th>{t('roles.note')}</th>
              {me.is_founder && <th />}
            </tr>
          </thead>
          <tbody>
            {assignments.map((assignment) => (
              <tr key={assignment.id} className={assignment.state === 'ended' ? 'dimmed' : undefined}>
                <td>{roleName(data, assignment.role_key)}</td>
                <td>{cellName(data, assignment.cell_id) || t('common.dash')}</td>
                <td className="nowrap">{formatDate(assignment.valid_from)}</td>
                <td className="nowrap">
                  {assignment.valid_to ? formatDate(assignment.valid_to) : t('roles.openEnded')}
                </td>
                <td>
                  <Tag tone={STATE_TONE[assignment.state]}>{assignmentStateLabel(assignment.state)}</Tag>
                </td>
                <td>{assignment.note ?? ''}</td>
                {me.is_founder && (
                  <td className="actions">
                    {assignment.state === 'active' && (
                      <button
                        type="button"
                        className="small"
                        disabled={action.busy}
                        onClick={() => {
                          action.clear();
                          setClosing(assignment);
                        }}
                      >
                        {t('roles.close')}
                      </button>
                    )}
                    {assignment.state === 'future' && (
                      <button
                        type="button"
                        className="danger small"
                        disabled={action.busy}
                        onClick={() => void remove(assignment)}
                      >
                        {t('roles.delete')}
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {closing && (
        <CloseRoleDrawer
          key={closing.id}
          label={describeRole(data, closing)}
          assignmentId={closing.id}
          initialDate={todayIn(data.persons.find((item) => item.id === closing.person_id)?.timezone)}
          onCancel={() => setClosing(null)}
          onDone={() => {
            setClosing(null);
            reload();
          }}
        />
      )}
    </>
  );
}
