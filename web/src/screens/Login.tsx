import { useState, type FormEvent } from 'react';
import { signInWithGoogle, signInWithPassword } from '../api';
import { environment } from '../config';
import { useAction } from '../hooks';
import { t } from '../i18n';
import { ErrorText } from '../ui';

// Ошибка, с которой Google или Supabase вернули человека на сайт после входа.
function readReturnError(): string | null {
  const query = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const description = query.get('error_description') ?? hash.get('error_description');
  const code = query.get('error') ?? hash.get('error');
  if (!description && !code) return null;
  return t('login.googleFailed', { reason: description ?? code ?? '' });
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
      <section className="panel login-card">
        <h1 className="brand">{t('app.name')}</h1>
        <p className="muted">{t('login.subtitle')}</p>
        <button
          type="button"
          className="primary wide"
          disabled={google.busy}
          onClick={() => void google.run(signInWithGoogle)}
        >
          {t('login.google')}
        </button>
        <ErrorText error={google.error ?? returnError} />

        {environment.allowPasswordLogin && (
          <details className="test-accounts">
            <summary>{t('login.testAccounts')}</summary>
            <form className="stack" onSubmit={submitPassword}>
              <label>
                <span className="field-label">{t('login.email')}</span>
                <input
                  type="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
              </label>
              <label>
                <span className="field-label">{t('login.password')}</span>
                <input
                  type="password"
                  autoComplete="current-password"
                  required
                  value={secret}
                  onChange={(event) => setSecret(event.target.value)}
                />
              </label>
              <button type="submit" disabled={password.busy}>
                {t('login.submit')}
              </button>
              <p className="hint">{t('login.testHint')}</p>
            </form>
            <ErrorText error={password.error} />
          </details>
        )}
      </section>
    </main>
  );
}
