import { listCountries, listPermissions } from '../api';
import { useLoad } from '../hooks';
import { t } from '../i18n';
import { countryLabel, formatDate, formatPeriod, permissionDescription, permissionLabel, roleLabel } from '../labels';
import type { StaffMe } from '../types';
import { Block, ErrorText, Page } from '../ui';

async function loadLookups() {
  const [permissions, countries] = await Promise.all([listPermissions(), listCountries()]);
  return { permissions, countries };
}

export function MeScreen({ me }: { me: StaffMe }) {
  const lookups = useLoad(loadLookups);
  const person = me.person;
  const countryName = countryLabel(
    person.country_code,
    lookups.data?.countries.find((country) => country.code === person.country_code),
  );

  return (
    <Page crumbs={[{ label: t('nav.home') }, { label: t('nav.me') }]} title={t('nav.me')}>
      <ErrorText error={lookups.error} />
      <Block title={t('me.details')}>
        <dl className="facts">
          <dt>{t('me.name')}</dt>
          <dd>{person.display_name}</dd>
          <dt>{t('me.country')}</dt>
          <dd>{countryName}</dd>
          <dt>{t('me.timezone')}</dt>
          <dd>{person.timezone}</dd>
          <dt>{t('me.today')}</dt>
          <dd>{formatDate(person.today)}</dd>
        </dl>
      </Block>

      <Block title={t('me.roles')}>
        {me.roles.length === 0 ? (
          <p className="muted">{t('me.noRoles')}</p>
        ) : (
          <ul className="plain-list">
            {me.roles.map((role) => (
              <li key={`${role.role_key}:${role.cell_id ?? ''}:${role.valid_from}`}>
                <strong>{roleLabel(role.role_key, role.role_name)}</strong>
                {role.cell_name ? `, ${t('me.cell', { cell: role.cell_name })}` : ''}
                <span className="muted"> ({formatPeriod(role.valid_from, role.valid_to)})</span>
              </li>
            ))}
          </ul>
        )}
      </Block>

      <Block title={t('me.permissions')}>
        {me.permissions.length === 0 ? (
          <p className="muted">{t('me.noPermissions')}</p>
        ) : (
          <ul className="plain-list">
            {me.permissions.map((key) => {
              const permission = lookups.data?.permissions.find((item) => item.key === key);
              const description = permissionDescription(key, permission);
              return (
                <li key={key}>
                  <strong>{permissionLabel(key, permission)}</strong>
                  {description ? <span className="muted"> — {description}</span> : null}
                </li>
              );
            })}
          </ul>
        )}
      </Block>
    </Page>
  );
}
