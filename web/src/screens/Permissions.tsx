import { listPermissions, listRolePermissions, listRoles, setRolePermission } from '../api';
import { useAction, useLoad } from '../hooks';
import { t } from '../i18n';
import { permissionDescription, permissionLabel, roleRowLabel } from '../labels';
import type { StaffMe } from '../types';
import { ErrorText, LoadState, Page } from '../ui';

async function loadMatrix() {
  const [roles, permissions, matrix] = await Promise.all([listRoles(), listPermissions(), listRolePermissions()]);
  return { roles, permissions, matrix };
}

export function PermissionsScreen({ me, refreshMe }: { me: StaffMe; refreshMe: () => void }) {
  const matrix = useLoad(loadMatrix);
  const action = useAction();
  const canEdit = me.is_founder;

  async function toggle(roleKey: string, permissionKey: string, enabled: boolean) {
    if (await action.run(() => setRolePermission(roleKey, permissionKey, enabled))) {
      matrix.reload();
      // Галочка могла поменять действия самого Founder.
      refreshMe();
    }
  }

  return (
    <Page crumbs={[{ label: t('nav.group.admin') }, { label: t('nav.permissions') }]} title={t('nav.permissions')}>
      <p className="muted">{canEdit ? t('permissions.founderHint') : t('permissions.readHint')}</p>
      <ErrorText error={action.error} />
      <LoadState data={matrix.data} error={matrix.error}>
        {(data) => (
          <div className="table-scroll">
            <table className="table matrix">
              <thead>
                <tr>
                  <th>{t('permissions.col.action')}</th>
                  {data.roles.map((role) => (
                    <th key={role.key} className="center">
                      {roleRowLabel(role)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.permissions.map((permission) => {
                  const name = permissionLabel(permission.key, permission);
                  return (
                    <tr key={permission.key}>
                      <td>
                        <strong>{name}</strong>
                        <div className="muted">{permissionDescription(permission.key, permission)}</div>
                      </td>
                      {data.roles.map((role) => {
                        const cell = data.matrix.find(
                          (item) => item.role_key === role.key && item.permission_key === permission.key,
                        );
                        if (!cell) {
                          return (
                            <td key={role.key} className="center muted">
                              {t('common.dash')}
                            </td>
                          );
                        }
                        return (
                          <td key={role.key} className="center">
                            <input
                              type="checkbox"
                              checked={cell.enabled}
                              disabled={!canEdit || action.busy}
                              aria-label={t('permissions.toggle', { permission: name, role: roleRowLabel(role) })}
                              onChange={(event) => void toggle(role.key, permission.key, event.target.checked)}
                            />
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </LoadState>
      <p className="hint">{t('permissions.fixedHint')}</p>
    </Page>
  );
}
