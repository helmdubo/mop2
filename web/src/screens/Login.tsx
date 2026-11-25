import { useState, type FormEvent } from 'react';
import { signInWithGoogle, signInWithPassword } from '../api';
import { environment } from '../config';
import { useAction } from '../hooks';
import { ErrorText } from '../ui';

// Ошибка, с которой Google или Supabase вернули человека на сайт после входа.
function readReturnError(): string | null {
  const query = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const description = query.get('error_description') ?? hash.get('error_description');
  const code = query.get('error') ?? hash.get('error');
  if (!description && !code) return null;
  return `Вход через Google не удался: ${description ?? code}`;
}

export function LoginScreen() {
  const google = useAction();
  const password = useAction();
  const [returnError] = useState(readReturnError);
  const [email, setEmail] = useState('');
  const [secret, setSecret] = useState('');

  function submitPassword(event: FormEvent) {
    event.preventDefault();
    void password.run(() => signInWithPassword(email.trim(), secret));
  }

  return (
    <main className="centered">
      <section className="card login-card">
        <h1>MOP</h1>
        <p className="muted">Вход для лидов, PM и Founder</p>
        <button
          type="button"
          className="primary wide"
          disabled={google.busy}
          onClick={() => void google.run(signInWithGoogle)}
        >
          Войти через Google
        </button>
        <ErrorText error={google.error ?? returnError} />

        {environment.allowPasswordLogin && (
          <details className="test-accounts">
            <summary>Тестовые учётные записи</summary>
            <form className="stack" onSubmit={submitPassword}>
              <label>
                Почта
                <input
                  type="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
              </label>
              <label>
                Пароль
                <input
                  type="password"
                  autoComplete="current-password"
                  required
                  value={secret}
                  onChange={(event) => setSecret(event.target.value)}
                />
              </label>
              <button type="submit" disabled={password.busy}>
                Войти
              </button>
              <p className="hint">
                founder@mop.example, pm@mop.example, teamlead@mop.example, celllead@mop.example,
                artist@mop.example; пароль знает Founder
              </p>
            </form>
            <ErrorText error={password.error} />
          </details>
        )}
      </section>
    </main>
  );
}
