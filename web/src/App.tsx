import { useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { fetchWhoAmI, getSession, onAuthChange, signOut } from './api';
import { isArtistOnly } from './cards';
import { useAction, useHashPath, useLoad } from './hooks';
import { t, type MessageKey } from './i18n';
import { roleLabel } from './labels';
import { CardTypesScreen } from './screens/CardTypes';
import { CellsScreen } from './screens/Cells';
import { HistoryScreen } from './screens/History';
import { LoginScreen } from './screens/Login';
import { MeScreen } from './screens/Me';
import { PeopleScreen } from './screens/People';
import { PermissionsScreen } from './screens/Permissions';
import { PipelinesScreen } from './screens/Pipelines';
import { ProjectsScreen } from './screens/Projects';
import { StatusesScreen } from './screens/Statuses';
import { WorkScreen } from './screens/Work';
import type { StaffMe } from './types';
import { ErrorText, Loading, TestBanner } from './ui';

// undefined — ещё не знаем, null — не вошёл.
function useSession(): Session | null | undefined {
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    let active = true;
    getSession().then(
      (current) => {
        if (active) setSession((previous) => (previous === undefined ? current : previous));
      },
      () => {
        if (active) setSession((previous) => (previous === undefined ? null : previous));
      },
    );
    const unsubscribe = onAuthChange((_event, next) => {
      if (active) setSession(next);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return session;
}

export function App() {
  const session = useSession();
  let content: ReactNode;
  if (session === undefined) {
    content = (
      <main className="centered">
        <Loading />
      </main>
    );
  } else if (session === null) {
    content = <LoginScreen />;
  } else {
    content = <SignedIn key={session.user.id} email={session.user.email ?? ''} />;
  }
  return (
    <>
      <TestBanner />
      {content}
    </>
  );
}

function SignOutButton() {
  const action = useAction();
  return (
    <span className="sign-out">
      <button type="button" disabled={action.busy} onClick={() => void action.run(signOut)}>
        {t('auth.signOut')}
      </button>
      <ErrorText error={action.error} />
    </span>
  );
}

// Экран-заглушка вместо приложения: почему веб закрыт и кнопка «Sign out».
function Gate({ email, children }: { email: string; children: ReactNode }) {
  return (
    <main className="centered">
      <section className="panel gate-card">
        <div className="brand">{t('app.name')}</div>
        {children}
        {email && <p className="muted">{t('gate.signedInAs', { email })}</p>}
        <SignOutButton />
      </section>
    </main>
  );
}

function SignedIn({ email }: { email: string }) {
  const who = useLoad(fetchWhoAmI);

  if (who.data === undefined) {
    return (
      <Gate email={email}>
        {who.error ? (
          <>
            <ErrorText error={who.error} />
            <button type="button" onClick={who.reload}>
              {t('common.retry')}
            </button>
          </>
        ) : (
          <Loading />
        )}
      </Gate>
    );
  }

  const me = who.data;
  if (me === null) {
    return (
      <Gate email={email}>
        <p>{t('gate.notRecognized')}</p>
      </Gate>
    );
  }
  if (me.person === null) {
    return (
      <Gate email={email}>
        <p>{t('gate.notInMop')}</p>
      </Gate>
    );
  }
  if (!me.is_staff) {
    return (
      <Gate email={email}>
        <p>{t('gate.noRole')}</p>
      </Gate>
    );
  }
  if (!me.web_access) {
    return (
      <Gate email={email}>
        <p>{t('gate.noWeb')}</p>
      </Gate>
    );
  }

  return <Shell me={{ ...me, person: me.person }} refreshMe={who.reload} whoError={who.error} />;
}

type RouteKey =
  | 'me'
  | 'board'
  | 'tree'
  | 'people'
  | 'cells'
  | 'projects'
  | 'statuses'
  | 'card-types'
  | 'pipelines'
  | 'permissions'
  | 'history';

// founderOnly — пункт только для Founder; forArtist — пункт, который видит и художник (ему веб
// открыт только для его карточек). Доступ к данным всё равно решает база.
type NavItem = { key: RouteKey; label: MessageKey; founderOnly?: boolean; forArtist?: boolean };

const NAV: { group: MessageKey | null; items: NavItem[] }[] = [
  { group: null, items: [{ key: 'me', label: 'nav.me', forArtist: true }] },
  {
    group: 'nav.group.work',
    items: [
      { key: 'board', label: 'nav.board', forArtist: true },
      { key: 'tree', label: 'nav.tree', forArtist: true },
    ],
  },
  {
    group: 'nav.group.team',
    items: [
      { key: 'people', label: 'nav.people' },
      { key: 'cells', label: 'nav.cells' },
    ],
  },
  {
    group: 'nav.group.dictionaries',
    items: [
      { key: 'projects', label: 'nav.projects' },
      { key: 'statuses', label: 'nav.statuses' },
      { key: 'card-types', label: 'nav.cardTypes' },
      { key: 'pipelines', label: 'nav.pipelines' },
    ],
  },
  {
    group: 'nav.group.admin',
    items: [
      { key: 'permissions', label: 'nav.permissions' },
      // Журнал читает только Founder: так решила база, пункт лишь не показывается остальным.
      { key: 'history', label: 'nav.history', founderOnly: true },
    ],
  },
];

// Какое включённое действие из «кто я» открывает кнопки правки справочника. Это подсказка
// интерфейса: изменение всё равно проверяет база.
const DICTIONARY_PERMISSION: Partial<Record<RouteKey, string>> = {
  statuses: 'edit_dictionaries',
  'card-types': 'edit_dictionaries',
  pipelines: 'edit_dictionaries',
  projects: 'manage_projects',
};

// Старые адреса '#dictionaries' и '#dictionaries/<раздел>' ведут на новые экраны.
const LEGACY_DICTIONARY_SECTIONS: readonly string[] = ['statuses', 'card-types', 'pipelines', 'projects'];

function legacyTarget(path: string[]): string | null {
  if (path[0] !== 'dictionaries') return null;
  const section = path[1];
  return section && LEGACY_DICTIONARY_SECTIONS.includes(section) ? section : 'statuses';
}

function Shell({ me, refreshMe, whoError }: { me: StaffMe; refreshMe: () => void; whoError: string | null }) {
  const hashPath = useHashPath();
  const legacy = legacyTarget(hashPath);
  const path = legacy ? [legacy] : hashPath;
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (legacy) window.location.replace(`#${legacy}`);
  }, [legacy]);

  const artistOnly = isArtistOnly(me);
  const groups = NAV.map((group) => ({
    ...group,
    items: group.items.filter(
      (item) => (!item.founderOnly || me.is_founder) && (!artistOnly || item.forArtist === true),
    ),
  })).filter((group) => group.items.length > 0);
  const allowed = groups.flatMap((group) => group.items);
  const current = allowed.find((item) => item.key === path[0]) ?? allowed[0];
  const sub = path.slice(1);
  const permission = current ? DICTIONARY_PERMISSION[current.key] : undefined;
  const canEdit = permission ? me.permissions.includes(permission) : false;

  let screen: ReactNode;
  switch (current?.key) {
    case 'board':
      screen = <WorkScreen me={me} view="board" />;
      break;
    case 'tree':
      screen = <WorkScreen me={me} view="tree" />;
      break;
    case 'people':
      screen = <PeopleScreen me={me} refreshMe={refreshMe} selectedId={sub[0] ?? null} />;
      break;
    case 'cells':
      screen = <CellsScreen me={me} />;
      break;
    case 'projects':
      screen = <ProjectsScreen canEdit={canEdit} isFounder={me.is_founder} />;
      break;
    case 'statuses':
      screen = <StatusesScreen canEdit={canEdit} />;
      break;
    case 'card-types':
      screen = <CardTypesScreen canEdit={canEdit} />;
      break;
    case 'pipelines':
      screen = <PipelinesScreen canEdit={canEdit} />;
      break;
    case 'permissions':
      screen = <PermissionsScreen me={me} refreshMe={refreshMe} />;
      break;
    case 'history':
      screen = <HistoryScreen />;
      break;
    default:
      screen = <MeScreen me={me} />;
  }

  return (
    <div className={menuOpen ? 'shell menu-open' : 'shell'}>
      <aside className="sidebar">
        <div className="sidebar-top">
          <a className="brand" href="#me">
            {t('app.name')}
          </a>
          <button
            type="button"
            className="menu-toggle"
            aria-expanded={menuOpen}
            aria-controls="main-menu"
            onClick={() => setMenuOpen((open) => !open)}
          >
            {t('nav.menu')}
          </button>
        </div>
        <div className="sidebar-menu" id="main-menu">
          <nav className="nav" aria-label={t('nav.label')}>
            {groups.map((group) => (
              <div className="nav-section" key={group.group ?? 'top'}>
                {group.group && <div className="nav-group cap">{t(group.group)}</div>}
                {group.items.map((item) => (
                  <a
                    key={item.key}
                    href={`#${item.key}`}
                    className={item.key === current?.key ? 'active' : undefined}
                    aria-current={item.key === current?.key ? 'page' : undefined}
                    onClick={() => setMenuOpen(false)}
                  >
                    {t(item.label)}
                  </a>
                ))}
              </div>
            ))}
          </nav>
          <div className="user">
            <div className="user-name">{me.person.display_name}</div>
            {me.roles.map((role) => (
              <div className="cap" key={`${role.role_key}:${role.cell_id ?? ''}`}>
                {roleLabel(role.role_key, role.role_name)}
                {role.cell_name ? ` · ${role.cell_name}` : ''}
              </div>
            ))}
            <SignOutButton />
          </div>
        </div>
      </aside>
      <main className="main">
        <ErrorText error={whoError} />
        {screen}
      </main>
    </div>
  );
}
