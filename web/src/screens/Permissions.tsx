import { listPermissions, listRolePermissions, listRoles, setRolePermission } from '../api';
import { useAction, useLoad } from '../hooks';
import type { StaffMe } from '../types';
import { ErrorText, LoadState } from '../ui';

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
    <section>
      <h2>Права</h2>
      <p className="muted">
        {canEdit ? 'Отметьте, каким ролям какие действия доступны.' : 'Какие действия доступны ролям. Меняет Founder.'}
      </p>
      <ErrorText error={action.error} />
      <LoadState data={matrix.data} error={matrix.error}>
        {(data) => (
          <div className="table-scroll">
            <table className="table matrix">
              <thead>
                <tr>
                  <th>Действие</th>
                  {data.roles.map((role) => (
                    <th key={role.key} className="center">
                      {role.name_ru}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.permissions.map((permission) => (
                  <tr key={permission.key}>
                    <td>
                      <strong>{permission.name_ru}</strong>
                      <div className="muted">{permission.description_ru}</div>
                    </td>
                    {data.roles.map((role) => {
                      const cell = data.matrix.find(
                        (item) => item.role_key === role.key && item.permission_key === permission.key,
                      );
                      if (!cell) {
                        return (
                          <td key={role.key} className="center muted">
                            —
                          </td>
                        );
                      }
                      return (
                        <td key={role.key} className="center">
                          <input
                            type="checkbox"
                            checked={cell.enabled}
                            disabled={!canEdit || action.busy}
                            aria-label={`${permission.name_ru}: ${role.name_ru}`}
                            onChange={(event) => void toggle(role.key, permission.key, event.target.checked)}
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </LoadState>
      <p className="hint">
        Видимость данных, деньги и управление людьми и правами не настраиваются: их правила зашиты в базе.
      </p>
    </section>
  );
}
