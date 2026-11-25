import { listCountries, listPermissions } from '../api';
import { useLoad } from '../hooks';
import { formatDate, formatPeriod } from '../labels';
import type { StaffMe } from '../types';
import { ErrorText } from '../ui';

async function loadLookups() {
  const [permissions, countries] = await Promise.all([listPermissions(), listCountries()]);
  return { permissions, countries };
}

export function MeScreen({ me }: { me: StaffMe }) {
  const lookups = useLoad(loadLookups);
  const person = me.person;
  const countryName =
    lookups.data?.countries.find((country) => country.code === person.country_code)?.name_ru ?? person.country_code;

  return (
    <section>
      <h2>Кто я</h2>
      <ErrorText error={lookups.error} />
      <dl className="facts">
        <dt>Имя</dt>
        <dd>{person.display_name}</dd>
        <dt>Страна</dt>
        <dd>{countryName}</dd>
        <dt>Часовой пояс</dt>
        <dd>{person.timezone}</dd>
        <dt>Сегодня</dt>
        <dd>{formatDate(person.today)}</dd>
      </dl>

      <h3>Действующие роли</h3>
      {me.roles.length === 0 ? (
        <p className="muted">Нет действующих ролей.</p>
      ) : (
        <ul className="plain-list">
          {me.roles.map((role) => (
            <li key={`${role.role_key}:${role.cell_id ?? ''}:${role.valid_from}`}>
              <strong>{role.role_name}</strong>
              {role.cell_name ? ` — ячейка «${role.cell_name}»` : ''}
              <span className="muted"> ({formatPeriod(role.valid_from, role.valid_to)})</span>
            </li>
          ))}
        </ul>
      )}

      <h3>Мне доступны действия</h3>
      {me.permissions.length === 0 ? (
        <p className="muted">Нет включённых действий.</p>
      ) : (
        <ul className="plain-list">
          {me.permissions.map((key) => {
            const permission = lookups.data?.permissions.find((item) => item.key === key);
            return (
              <li key={key}>
                <strong>{permission?.name_ru ?? key}</strong>
                {permission?.description_ru ? <span className="muted"> — {permission.description_ru}</span> : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
