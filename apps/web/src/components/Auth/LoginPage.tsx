import { useState } from 'react';
import type { FormEvent } from 'react';
import { useAuthContext, useLocalize } from '~/hooks';

export default function LoginPage() {
  const localize = useLocalize();
  const { login } = useAuthContext();
  const hostAppUrl = import.meta.env.VITE_HOST_APP_URL?.trim() || '';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email.trim(), password);
    } catch (err: unknown) {
      const message =
        err && typeof err === 'object' && 'response' in err
          ? ((err as { response?: { data?: { message?: string; code?: string } } }).response?.data
              ?.message ?? null)
          : null;
      const code =
        err && typeof err === 'object' && 'response' in err
          ? ((err as { response?: { data?: { code?: string } } }).response?.data?.code ?? null)
          : null;

      if (code === 'FORBIDDEN') {
        setError(localize('com_auth_error_admin_required'));
      } else if (code === 'EMAIL_NOT_VERIFIED') {
        setError(localize('com_auth_error_email_not_verified'));
      } else {
        setError(message || localize('com_auth_error_login'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex h-full flex-col items-center justify-center gap-6 p-6">
      <div className="w-full max-w-sm space-y-1 text-center">
        <h1 className="text-xl font-semibold text-text-primary">
          {localize('com_auth_ontology_title')}
        </h1>
        <p className="text-sm text-text-secondary">{localize('com_auth_ontology_subtitle')}</p>
      </div>

      <form
        className="flex w-full max-w-sm flex-col gap-3 rounded-xl border border-border-light bg-surface-primary p-5 shadow-sm"
        onSubmit={(event) => void onSubmit(event)}
        noValidate
      >
        <label className="flex flex-col gap-1 text-left text-sm">
          <span className="text-text-secondary">{localize('com_auth_email')}</span>
          <input
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="rounded-lg border border-border-medium bg-surface-secondary px-3 py-2 text-text-primary outline-none focus:border-border-xheavy"
            placeholder={localize('com_auth_email_placeholder')}
          />
        </label>

        <label className="flex flex-col gap-1 text-left text-sm">
          <span className="text-text-secondary">{localize('com_auth_password')}</span>
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="rounded-lg border border-border-medium bg-surface-secondary px-3 py-2 text-text-primary outline-none focus:border-border-xheavy"
            placeholder={localize('com_auth_password_placeholder')}
          />
        </label>

        {error ? (
          <p className="text-left text-sm text-morandi-rose-500 dark:text-morandi-rose-200" role="alert">
            {error}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={submitting || !email.trim() || !password}
          className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:cursor-not-allowed disabled:opacity-60"
        >
          {submitting ? localize('com_ui_loading') : localize('com_auth_sign_in')}
        </button>
      </form>

      {hostAppUrl ? (
        <p className="max-w-sm text-center text-xs text-text-tertiary">
          {localize('com_auth_or_from_host')}{' '}
          <a className="underline underline-offset-2 hover:text-text-secondary" href={hostAppUrl}>
            {localize('com_auth_open_host_app')}
          </a>
        </p>
      ) : null}
    </div>
  );
}
