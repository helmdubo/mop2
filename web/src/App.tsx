import { useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { fetchWhoAmI, getSession, onAuthChange, signOut } from './api';
import { useAction, useHashPath, useLoad } from './hooks';
import { CellsScreen } from './screens/Cells';
import { DictionariesScreen } from './screens/Dictionaries';
import { HistoryScreen } from './screens/History';
import { LoginScreen } from './screens/Login';
import { MeScreen } from './screens/Me';
import { PeopleScreen } from './screens/People';
import { PermissionsScreen } from './screens/Permissions';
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
      <button type="button" className="secondary" disabled={action.busy} onClick={() => void action.run(signOut)}>
        Выйти
      </button>
      <ErrorText error={action.error} />
    </span>
  );
}

// Экран-заглушка вместо приложения: почему веб закрыт и кнопка «Выйти».
function Gate({ email, children }: { email: string; children: ReactNode }) {
  return (
    <main className="centered">
      <section className="card gate-card">
        {children}
        {email && <p className="muted">Вы вошли как {email}</p>}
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
              Повторить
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
        <p>База не узнала вход. Выйдите и войдите заново.</p>
      </Gate>
    );
  }
  if (me.person === null) {
    return (
      <Gate email={email}>
        <p>Вашей учётной записи нет в MOP. Обратитесь к Founder.</p>
      </Gate>
    );
  }
  if (!me.is_staff) {
    return (
      <Gate email={email}>
        <p>У вас нет действующей роли в MOP. Обратитесь к Founder.</p>
      </Gate>
    );
  }
  if (!me.web_access) {
    return (
      <Gate email={email}>
        <p>Работа художника идёт в Discord. Веб MOP для художников закрыт.</p>
      </Gate>
    );
  }

  return <Shell me={{ ...me, person: me.person }} refreshMe={who.reload} whoError={who.error} />;
}

type TabKey = 'me' | 'people' | 'cells' | 'permissions' | 'dictionaries' | 'history';

const TABS: { key: TabKey; label: string; founderOnly?: boolean }[] = [
  { key: 'me', label: 'Кто я' },
  { key: 'people', label: 'Люди' },
  { key: 'cells', label: 'Ячейки' },
  { key: 'permissions', label: 'Права' },
  { key: 'dictionaries', label: 'Справочники' },
  // Журнал читает только Founder: так решила база, вкладка лишь не показывается остальным.
  { key: 'history', label: 'История', founderOnly: true },
];

function Shell({ me, refreshMe, whoError }: { me: StaffMe; refreshMe: () => void; whoError: string | null }) {
  const path = useHashPath();
  const tabs = TABS.filter((tab) => !tab.founderOnly || me.is_founder);
  const current = tabs.find((tab) => tab.key === path[0]) ?? tabs[0];
  const sub = path.slice(1);

  let screen: ReactNode;
  switch (current?.key) {
    case 'people':
      screen = <PeopleScreen me={me} refreshMe={refreshMe} selectedId={sub[0] ?? null} />;
      break;
    case 'cells':
      screen = <CellsScreen me={me} />;
      break;
    case 'permissions':
      screen = <PermissionsScreen me={me} refreshMe={refreshMe} />;
      break;
    case 'dictionaries':
      screen = <DictionariesScreen me={me} section={sub[0] ?? null} />;
      break;
    case 'history':
      screen = <HistoryScreen />;
      break;
    default:
      screen = <MeScreen me={me} />;
  }

  return (
    <div className="app">
      <header className="app-header">
        <span className="brand">MOP</span>
        <span className="who">
          <strong>{me.person.display_name}</strong>
          {me.roles.map((role) => (
            <span className="badge" key={`${role.role_key}:${role.cell_id ?? ''}`}>
              {role.role_name}
              {role.cell_name ? ` · ${role.cell_name}` : ''}
            </span>
          ))}
        </span>
        <SignOutButton />
      </header>
      <nav className="tabs" aria-label="Разделы">
        {tabs.map((tab) => (
          <a key={tab.key} href={`#${tab.key}`} className={tab.key === current?.key ? 'active' : undefined}>
            {tab.label}
          </a>
        ))}
      </nav>
      <main className="content">
        <ErrorText error={whoError} />
        {screen}
      </main>
    </div>
  );
}
