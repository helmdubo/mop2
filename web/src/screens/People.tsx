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
import { ASSIGNMENT_STATE_LABEL, PERSON_STATUS_LABEL, formatDate, todayIn } from '../labels';
import type { Person, PersonStatus, RoleAssignment, StaffMe } from '../types';
import { ErrorText, LoadState, Loading } from '../ui';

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
  return { persons, contacts, assignments, cells, roles, countries, timezones };
}

type PeopleData = Awaited<ReturnType<typeof loadPeople>>;

function roleName(data: PeopleData, key: string): string {
  return data.roles.find((role) => role.key === key)?.name_ru ?? key;
}

function cellName(data: PeopleData, id: string | null): string {
  if (!id) return '';
  return data.cells.find((cell) => cell.id === id)?.name ?? '';
}

function countryName(data: PeopleData, code: string): string {
  return data.countries.find((country) => country.code === code)?.name_ru ?? code;
}

function zonesOf(data: PeopleData, code: string): string[] {
  return data.timezones.filter((zone) => zone.country_code === code).map((zone) => zone.timezone);
}

function describeRole(data: PeopleData, assignment: RoleAssignment): string {
  const cell = cellName(data, assignment.cell_id);
  return cell ? `${roleName(data, assignment.role_key)} (${cell})` : roleName(data, assignment.role_key);
}

function emptyToNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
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
  // Предупреждение, которое нужно показать в карточке человека (например, контакты не сохранились).
  const [notice, setNotice] = useState<{ personId: string; text: string } | null>(null);
  // Только что добавленный человек: пока список не перечитан, его карточка показывает «Загрузка…».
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
            <>
              {notice?.personId === person.id && <ErrorText error={notice.text} />}
              <PersonCard key={person.id} me={me} data={data} person={person} reload={reload} />
            </>
          ) : selectedId === createdId ? (
            <Loading />
          ) : (
            <section>
              <p>
                <a href="#people">← Все люди</a>
              </p>
              <p>Человек не найден.</p>
            </section>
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
  const [adding, setAdding] = useState(false);
  const persons = data.persons.filter((person) => showFormer || person.status !== 'former');

  return (
    <section>
      <div className="section-head">
        <h2>Люди</h2>
        <label className="checkbox">
          <input type="checkbox" checked={showFormer} onChange={(event) => setShowFormer(event.target.checked)} />
          Показывать бывших
        </label>
        {me.is_founder && !adding && (
          <button type="button" onClick={() => setAdding(true)}>
            Добавить человека
          </button>
        )}
      </div>

      {adding && (
        <AddPersonForm
          data={data}
          onCancel={() => setAdding(false)}
          onDone={(personId, warning) => {
            setAdding(false);
            reload();
            onCreated(personId, warning);
          }}
        />
      )}

      <table className="table">
        <thead>
          <tr>
            <th>Имя</th>
            <th>Ячейка и роли</th>
            <th>Статус</th>
            <th>Страна и пояс</th>
          </tr>
        </thead>
        <tbody>
          {persons.map((person) => {
            const active = data.assignments.filter((item) => item.person_id === person.id && item.state === 'active');
            return (
              <tr key={person.id}>
                <td>
                  <a href={`#people/${encodeURIComponent(person.id)}`}>{person.display_name}</a>
                </td>
                <td>{active.length ? active.map((item) => describeRole(data, item)).join(', ') : '—'}</td>
                <td>{PERSON_STATUS_LABEL[person.status]}</td>
                <td>
                  {countryName(data, person.country_code)}
                  <span className="muted"> · {person.timezone}</span>
                </td>
              </tr>
            );
          })}
          {persons.length === 0 && (
            <tr>
              <td colSpan={4} className="muted">
                Никого нет.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </section>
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
        Страна
        <select
          required
          value={country}
          onChange={(event) => {
            const code = event.target.value;
            const next = zonesOf(data, code);
            onChange(code, next.length === 1 ? (next[0] ?? '') : '');
          }}
        >
          <option value="">Выберите страну</option>
          {data.countries.map((item) => (
            <option key={item.code} value={item.code}>
              {item.name_ru}
            </option>
          ))}
        </select>
      </label>
      <label>
        Часовой пояс
        <select
          required
          value={timezone}
          disabled={!country}
          onChange={(event) => onChange(country, event.target.value)}
        >
          <option value="">Выберите пояс</option>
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

const DISCORD_HINT = 'Только цифры, от 17 до 20 знаков: в Discord «Копировать ID пользователя».';
const EMAIL_HINT = 'Почта Google, с которой человек будет входить в веб.';

function AddPersonForm({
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
          result.warning = `Человек добавлен, но почта и Discord не сохранены. ${errorText(error)}`;
        }
      }
    });
    if (ok && result.id) onDone(result.id, result.warning);
  }

  return (
    <form className="card form-grid" onSubmit={submit}>
      <h3>Новый человек</h3>
      <label>
        Имя
        <input required maxLength={200} value={name} onChange={(event) => setName(event.target.value)} />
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
        Почта Google (необязательно)
        <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} />
        <span className="hint">{EMAIL_HINT}</span>
      </label>
      <label>
        Discord ID (необязательно)
        <input inputMode="numeric" value={discord} onChange={(event) => setDiscord(event.target.value)} />
        <span className="hint">{DISCORD_HINT}</span>
      </label>
      <div className="form-actions">
        <button type="submit" disabled={action.busy}>
          Добавить
        </button>
        <button type="button" className="secondary" disabled={action.busy} onClick={onCancel}>
          Отмена
        </button>
      </div>
      <ErrorText error={action.error} />
    </form>
  );
}

function PersonCard({
  me,
  data,
  person,
  reload,
}: {
  me: StaffMe;
  data: PeopleData;
  person: Person;
  reload: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [editingContacts, setEditingContacts] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const contact = data.contacts.find((item) => item.person_id === person.id);
  const assignments = data.assignments.filter((item) => item.person_id === person.id);

  return (
    <section>
      <p>
        <a href="#people">← Все люди</a>
      </p>
      <div className="section-head">
        <h2>{person.display_name}</h2>
        <span className={person.status === 'former' ? 'badge muted-badge' : 'badge'}>
          {PERSON_STATUS_LABEL[person.status]}
        </span>
        {me.is_founder && !editing && (
          <button type="button" className="secondary" onClick={() => setEditing(true)}>
            Изменить
          </button>
        )}
      </div>

      {editing ? (
        <EditPersonForm
          data={data}
          person={person}
          onCancel={() => setEditing(false)}
          onDone={() => {
            setEditing(false);
            reload();
          }}
        />
      ) : (
        <dl className="facts">
          <dt>Страна</dt>
          <dd>{countryName(data, person.country_code)}</dd>
          <dt>Часовой пояс</dt>
          <dd>{person.timezone}</dd>
        </dl>
      )}

      <h3>Контакты</h3>
      {editingContacts ? (
        <ContactForm
          personId={person.id}
          exists={contact !== undefined}
          email={contact?.email ?? ''}
          discord={contact?.discord_user_id ?? ''}
          onCancel={() => setEditingContacts(false)}
          onDone={() => {
            setEditingContacts(false);
            reload();
          }}
        />
      ) : (
        <>
          {contact ? (
            <dl className="facts">
              <dt>Почта Google</dt>
              <dd>{contact.email ?? <span className="muted">не указана</span>}</dd>
              <dt>Discord ID</dt>
              <dd>{contact.discord_user_id ?? <span className="muted">не указан</span>}</dd>
              <dt>Вход в веб</dt>
              <dd>{contact.user_id ? 'привязан' : <span className="muted">не привязан</span>}</dd>
            </dl>
          ) : (
            <p className="muted">
              {me.is_founder ? 'Почта и Discord не указаны.' : 'Почту и Discord видят только Founder и сам человек.'}
            </p>
          )}
          {me.is_founder && (
            <button type="button" className="secondary" onClick={() => setEditingContacts(true)}>
              Изменить почту и Discord
            </button>
          )}
        </>
      )}

      <div className="section-head">
        <h3>Роли</h3>
        {me.is_founder && !assigning && (
          <button type="button" onClick={() => setAssigning(true)}>
            Назначить роль
          </button>
        )}
      </div>
      {assigning && (
        <AssignRoleForm
          data={data}
          personId={person.id}
          onCancel={() => setAssigning(false)}
          onDone={() => {
            setAssigning(false);
            reload();
          }}
        />
      )}
      <AssignmentsTable me={me} data={data} assignments={assignments} reload={reload} />
    </section>
  );
}

function EditPersonForm({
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
    <form className="card form-grid" onSubmit={submit}>
      <label>
        Имя
        <input required maxLength={200} value={name} onChange={(event) => setName(event.target.value)} />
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
        Статус
        <select value={status} onChange={(event) => setStatus(event.target.value as PersonStatus)}>
          <option value="employee">{PERSON_STATUS_LABEL.employee}</option>
          <option value="former">{PERSON_STATUS_LABEL.former}</option>
        </select>
      </label>
      <div className="form-actions">
        <button type="submit" disabled={action.busy}>
          Сохранить
        </button>
        <button type="button" className="secondary" disabled={action.busy} onClick={onCancel}>
          Отмена
        </button>
      </div>
      <ErrorText error={action.error} />
    </form>
  );
}

function ContactForm({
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
    <form className="card form-grid" onSubmit={submit}>
      <label>
        Почта Google
        <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} />
        <span className="hint">
          {EMAIL_HINT} Если почту сменить, прежний вход отвяжется: человек войдёт заново через Google с новой почтой.
        </span>
      </label>
      <label>
        Discord ID
        <input inputMode="numeric" value={discord} onChange={(event) => setDiscord(event.target.value)} />
        <span className="hint">{DISCORD_HINT}</span>
      </label>
      <div className="form-actions">
        <button type="submit" disabled={action.busy}>
          Сохранить
        </button>
        <button type="button" className="secondary" disabled={action.busy} onClick={onCancel}>
          Отмена
        </button>
      </div>
      <ErrorText error={action.error} />
    </form>
  );
}

function AssignRoleForm({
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
    <form className="card form-grid" onSubmit={submit}>
      <label>
        Роль
        <select
          required
          value={roleKey}
          onChange={(event) => {
            const next = data.roles.find((item) => item.key === event.target.value);
            setRoleKey(event.target.value);
            if (!next?.is_cell_role) setCellId('');
          }}
        >
          <option value="">Выберите роль</option>
          {data.roles.map((item) => (
            <option key={item.key} value={item.key}>
              {item.name_ru}
            </option>
          ))}
        </select>
      </label>
      {needsCell && (
        <label>
          Ячейка
          <select required value={cellId} onChange={(event) => setCellId(event.target.value)}>
            <option value="">Выберите ячейку</option>
            {cells.map((cell) => (
              <option key={cell.id} value={cell.id}>
                {cell.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        Начало
        <input type="date" required value={validFrom} onChange={(event) => setValidFrom(event.target.value)} />
      </label>
      <label>
        Последний день (необязательно)
        <input type="date" value={validTo} onChange={(event) => setValidTo(event.target.value)} />
        <span className="hint">Роль действует по этот день включительно. Пусто — бессрочно.</span>
      </label>
      <label className="wide-field">
        Примечание (необязательно)
        <input maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />
      </label>
      <div className="form-actions">
        <button type="submit" disabled={action.busy}>
          Назначить
        </button>
        <button type="button" className="secondary" disabled={action.busy} onClick={onCancel}>
          Отмена
        </button>
      </div>
      <ErrorText error={action.error} />
    </form>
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
  const [closing, setClosing] = useState<{ id: string; date: string } | null>(null);

  if (assignments.length === 0) return <p className="muted">Ролей нет.</p>;

  async function saveEnd(event: FormEvent) {
    event.preventDefault();
    if (!closing) return;
    const { id, date } = closing;
    if (await action.run(() => setAssignmentEnd(id, date))) {
      setClosing(null);
      reload();
    }
  }

  async function remove(assignment: RoleAssignment) {
    const label = describeRole(data, assignment);
    if (!window.confirm(`Удалить роль «${label}», которая ещё не началась?`)) return;
    if (await action.run(() => deleteAssignment(assignment.id))) reload();
  }

  return (
    <>
      <ErrorText error={action.error} />
      <table className="table">
        <thead>
          <tr>
            <th>Роль</th>
            <th>Ячейка</th>
            <th>Начало</th>
            <th>Последний день</th>
            <th>Состояние</th>
            <th>Примечание</th>
            {me.is_founder && <th />}
          </tr>
        </thead>
        <tbody>
          {assignments.map((assignment) => (
            <tr key={assignment.id} className={assignment.state === 'ended' ? 'dimmed' : undefined}>
              <td>{roleName(data, assignment.role_key)}</td>
              <td>{cellName(data, assignment.cell_id) || '—'}</td>
              <td>{formatDate(assignment.valid_from)}</td>
              <td>{assignment.valid_to ? formatDate(assignment.valid_to) : 'бессрочно'}</td>
              <td>
                <span className={`badge state-${assignment.state}`}>{ASSIGNMENT_STATE_LABEL[assignment.state]}</span>
              </td>
              <td>{assignment.note ?? ''}</td>
              {me.is_founder && (
                <td className="actions">
                  {closing?.id === assignment.id ? (
                    <form className="inline-form" onSubmit={saveEnd}>
                      <label className="inline-label">
                        Последний день
                        <input
                          type="date"
                          required
                          value={closing.date}
                          onChange={(event) => setClosing({ id: assignment.id, date: event.target.value })}
                        />
                      </label>
                      <button type="submit" disabled={action.busy}>
                        Сохранить
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        disabled={action.busy}
                        onClick={() => setClosing(null)}
                      >
                        Отмена
                      </button>
                    </form>
                  ) : (
                    <>
                      {assignment.state === 'active' && (
                        <button
                          type="button"
                          className="secondary small"
                          disabled={action.busy}
                          onClick={() => {
                            action.clear();
                            setClosing({
                              id: assignment.id,
                              date: todayIn(data.persons.find((item) => item.id === assignment.person_id)?.timezone),
                            });
                          }}
                        >
                          Закрыть роль
                        </button>
                      )}
                      {assignment.state === 'future' && (
                        <button
                          type="button"
                          className="danger small"
                          disabled={action.busy}
                          onClick={() => void remove(assignment)}
                        >
                          Удалить
                        </button>
                      )}
                    </>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
