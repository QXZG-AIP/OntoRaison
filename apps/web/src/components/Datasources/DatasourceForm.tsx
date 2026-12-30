import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { DATASOURCE_DB_TYPES, type DatasourceDbType } from '@ontology/shared';
import { ArrowLeft, Eye, EyeOff } from 'lucide-react';
import {
  Button,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  Spinner,
  useToastContext,
} from '@librechat/client';
import { useCreateDatasourceMutation, useTestDatasourceMutation, useUpdateDatasourceMutation } from '~/data-provider';
import { useLocalize } from '~/hooks';
import {
  describeConnectionFailure,
  type ConnectionFailureDescription,
  type ConnectionFailureInput,
} from './connectionDiagnostics';
import { cn } from '~/utils';

type TDatasourceType = DatasourceDbType;

const DatasourceTypeLabels: Record<TDatasourceType, string> = {
  mysql: 'MySQL',
  postgresql: 'PostgreSQL',
  sqlite: 'SQLite',
  clickhouse: 'ClickHouse',
  sqlserver: 'SQL Server',
  doris: 'Doris',
  hive: 'Hive',
  oracle: 'Oracle',
  mongodb: 'MongoDB',
};

const DatasourceDefaultPorts: Partial<Record<TDatasourceType, string>> = {
  mysql: '3306',
  postgresql: '5432',
  clickhouse: '8123',
  sqlserver: '1433',
  doris: '9030',
  hive: '10000',
  oracle: '1521',
  mongodb: '27017',
};

type TDatasource = {
  id: string;
  name: string;
  description?: string;
  dbtype: TDatasourceType;
  connection: {
    host?: string;
    port?: string;
    database?: string;
    authSource?: string;
    replicaSet?: string;
    tls?: boolean;
    uri?: string;
  };
};

type TDatasourceInput = {
  name: string;
  description?: string;
  dbtype: TDatasourceType;
  connection: {
    host?: string;
    port?: string;
    database?: string;
    username?: string;
    password?: string;
    authSource?: string;
    replicaSet?: string;
    tls?: boolean;
    uri?: string;
  };
};

const TYPE_OPTIONS = DATASOURCE_DB_TYPES.map((type) => ({
  value: type,
  label: DatasourceTypeLabels[type],
}));

type MongoMode = 'structured' | 'uri';

type ConnectionState = {
  host: string;
  port: string;
  database: string;
  username: string;
  password: string;
  authSource: string;
  replicaSet: string;
  tls: boolean;
  uri: string;
};

type FormState = {
  name: string;
  description: string;
  dbtype: TDatasourceType | '';
  mongoMode: MongoMode;
  connection: ConnectionState;
};

type FieldErrors = Partial<Record<'name' | 'dbtype' | 'host' | 'port' | 'database' | 'username' | 'password' | 'uri', string>>;

const emptyConnection = (port = ''): ConnectionState => ({
  host: '',
  port,
  database: '',
  username: '',
  password: '',
  authSource: '',
  replicaSet: '',
  tls: false,
  uri: '',
});

const emptyForm = (): FormState => ({
  name: '',
  description: '',
  dbtype: '',
  mongoMode: 'structured',
  connection: emptyConnection(),
});

type DatasourceFormProps = {
  initial?: TDatasource | null;
  onBack: () => void;
  onSaved: () => void;
};

function FieldLabel({ children, required }: { children: React.ReactNode; required?: boolean }) {
  return (
    <span className="flex items-center gap-1 text-sm font-medium text-text-primary">
      {children}
      {required ? <span className="text-morandi-rose-500" aria-hidden="true">*</span> : null}
    </span>
  );
}

function FieldError({ message }: { message?: string }) {
  if (!message) {
    return null;
  }
  return <span className="text-xs text-morandi-rose-500">{message}</span>;
}

/** Hostname, IPv4, or localhost */
const HOST_PATTERN =
  /^(localhost|((25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(25[0-5]|2[0-4]\d|[01]?\d\d?)|([a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}|[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)$/;

function isStandardSqlType(dbtype: TDatasourceType | ''): boolean {
  return Boolean(dbtype) && dbtype !== 'mongodb' && dbtype !== 'sqlite';
}

function formFromInitial(initial: TDatasource): FormState {
  const hasUri = Boolean(initial.connection.uri);
  return {
    name: initial.name,
    description: initial.description ?? '',
    dbtype: initial.dbtype,
    mongoMode: hasUri ? 'uri' : 'structured',
    connection: {
      host: initial.connection.host ?? '',
      port: initial.connection.port != null ? String(initial.connection.port) : '',
      database: initial.connection.database ?? '',
      /** Credentials are never returned by the API — leave blank to keep existing */
      username: '',
      password: '',
      authSource: initial.connection.authSource ?? '',
      replicaSet: initial.connection.replicaSet ?? '',
      tls: initial.connection.tls ?? false,
      uri: '',
    },
  };
}

function toInput(
  form: FormState,
  { includeSecret }: { includeSecret: boolean },
): TDatasourceInput {
  const dbtype = form.dbtype as TDatasourceType;
  if (dbtype === 'sqlite') {
    return {
      name: form.name.trim(),
      description: form.description.trim() || undefined,
      dbtype,
      connection: { database: form.connection.database.trim() },
    };
  }
  if (dbtype === 'mongodb' && form.mongoMode === 'uri') {
    return {
      name: form.name.trim(),
      description: form.description.trim() || undefined,
      dbtype,
      connection: {
        ...(includeSecret ? { uri: form.connection.uri.trim() } : {}),
      },
    };
  }

  const username = form.connection.username.trim();
  return {
    name: form.name.trim(),
    description: form.description.trim() || undefined,
    dbtype,
    connection: {
      host: form.connection.host.trim(),
      port: form.connection.port.trim(),
      database: form.connection.database.trim(),
      ...(username ? { username } : {}),
      /** Omit password when empty on edit → backend keeps the existing one */
      ...(includeSecret ? { password: form.connection.password } : {}),
      ...(dbtype === 'mongodb' && form.connection.authSource.trim()
        ? { authSource: form.connection.authSource.trim() }
        : {}),
      ...(dbtype === 'mongodb' && form.connection.replicaSet.trim()
        ? { replicaSet: form.connection.replicaSet.trim() }
        : {}),
      ...(dbtype === 'mongodb' ? { tls: form.connection.tls } : {}),
    },
  };
}

export default function DatasourceForm({ initial, onBack, onSaved }: DatasourceFormProps) {
  const localize = useLocalize();
  const headingId = useId();
  const sqlitePathId = useId();
  const { showToast } = useToastContext();
  const createMutation = useCreateDatasourceMutation();
  const updateMutation = useUpdateDatasourceMutation();
  const testMutation = useTestDatasourceMutation();
  /** Result of the visible "test connection" button, kept on screen until the next attempt. */
  const [testResult, setTestResult] = useState<
    { ok: true } | { ok: false; failure: ConnectionFailureDescription } | null
  >(null);
  const [form, setForm] = useState<FormState>(() =>
    initial ? formFromInitial(initial) : emptyForm(),
  );
  const [errors, setErrors] = useState<FieldErrors>({});
  const [showPassword, setShowPassword] = useState(false);
  const isEdit = !!initial;
  const hasExistingCredentials = isEdit && initial.dbtype !== 'sqlite';

  useEffect(() => {
    if (!initial) {
      setForm(emptyForm());
      setErrors({});
      return;
    }
    setForm(formFromInitial(initial));
    setErrors({});
    setShowPassword(false);
  }, [initial]);

  const setField = useCallback(<K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  }, []);

  const setConnectionField = useCallback(<K extends keyof ConnectionState>(key: K, value: ConnectionState[K]) => {
    setForm((prev) => ({
      ...prev,
      connection: { ...prev.connection, [key]: value },
    }));
    setErrors((prev) => {
      if (!(key in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[key as keyof FieldErrors];
      return next;
    });
  }, []);

  const handleDbtypeChange = useCallback((value: string) => {
    const dbtype = value as TDatasourceType;
    setForm((prev) => ({
      ...prev,
      dbtype,
      mongoMode: 'structured',
      connection: emptyConnection(DatasourceDefaultPorts[dbtype] ?? ''),
    }));
    setErrors((prev) => {
      const next = { ...prev };
      delete next.dbtype;
      delete next.host;
      delete next.port;
      delete next.database;
      delete next.username;
      delete next.password;
      delete next.uri;
      return next;
    });
  }, []);

  const handleMongoModeChange = useCallback((mode: MongoMode) => {
    setForm((prev) => ({
      ...prev,
      mongoMode: mode,
      connection:
        mode === 'uri'
          ? { ...emptyConnection(), uri: '' }
          : emptyConnection(DatasourceDefaultPorts.mongodb),
    }));
    setErrors({});
  }, []);

  const validate = useCallback((): boolean => {
    const next: FieldErrors = {};
    if (!form.name.trim()) {
      next.name = localize('com_ui_datasource_error_name_required');
    }
    if (!form.dbtype) {
      next.dbtype = localize('com_ui_datasource_error_type_required');
    }

    if (form.dbtype === 'sqlite') {
      if (!form.connection.database.trim()) {
        next.database = localize('com_ui_datasource_error_sqlite_path_required');
      }
    } else if (form.dbtype === 'mongodb' && form.mongoMode === 'uri') {
      if (!hasExistingCredentials && !form.connection.uri.trim()) {
        next.uri = localize('com_ui_datasource_error_uri_required');
      } else if (
        form.connection.uri.trim() &&
        !/^mongodb(\+srv)?:\/\//i.test(form.connection.uri.trim())
      ) {
        next.uri = localize('com_ui_datasource_error_uri_format');
      }
    } else if (form.dbtype) {
      if (!form.connection.host.trim()) {
        next.host = localize('com_ui_datasource_error_host_required');
      } else if (!HOST_PATTERN.test(form.connection.host.trim())) {
        next.host = localize('com_ui_datasource_error_host_format');
      }

      const port = Number(form.connection.port);
      if (!form.connection.port.trim()) {
        next.port = localize('com_ui_datasource_error_port_required');
      } else if (!Number.isFinite(port) || port < 1 || port > 65535) {
        next.port = localize('com_ui_datasource_error_port_range');
      }

      if (!form.connection.database.trim()) {
        next.database = localize('com_ui_datasource_error_database_required');
      }
      if (
        form.dbtype !== 'mongodb' &&
        !hasExistingCredentials &&
        !form.connection.username.trim()
      ) {
        next.username = localize('com_ui_datasource_error_username_required');
      }
      if (form.dbtype !== 'mongodb' && !hasExistingCredentials && !form.connection.password) {
        next.password = localize('com_ui_datasource_error_password_required');
      }
    }

    setErrors(next);
    return Object.keys(next).length === 0;
  }, [form, hasExistingCredentials, localize]);

  const saving = createMutation.isLoading || updateMutation.isLoading;

  /**
   * Tests the connection with what is currently in the form. The button is
   * visible on purpose: the documented flow is "fill in, test, then save",
   * and hiding it in an overflow menu means most readers never test at all.
   */
  const handleTestConnection = () => {
    if (!validate()) {
      setTestResult(null);
      return;
    }
    const includeSecret =
      !hasExistingCredentials ||
      (form.dbtype === 'mongodb' && form.mongoMode === 'uri'
        ? form.connection.uri.trim().length > 0
        : form.connection.password.length > 0);
    const payload = toInput(form, { includeSecret });
    testMutation.mutate(isEdit && initial ? { id: initial.id, ...payload } : payload, {
      onSuccess: (result: {
        ok?: boolean;
        message?: string;
        code?: string;
        hint?: string;
        detail?: string;
      }) => {
        if (result.ok) {
          setTestResult({ ok: true });
          showToast({ message: localize('com_ui_datasource_test_success'), status: 'success' });
          return;
        }
        const failure = describeConnectionFailure(result as ConnectionFailureInput, localize);
        setTestResult({ ok: false, failure });
        showToast({ message: failure.message, status: 'error' });
      },
      onError: (error: unknown) => {
        const failure = describeConnectionFailure(
          { message: error instanceof Error ? error.message : '' },
          localize,
        );
        setTestResult({ ok: false, failure });
        showToast({ message: failure.message, status: 'error' });
      },
    });
  };

  const handleSave = () => {
    if (!validate()) {
      if (form.dbtype === 'sqlite' && form.name.trim() && !form.connection.database.trim()) {
        document.getElementById(sqlitePathId)?.focus();
      }
      return;
    }
    const includeSecret =
      !hasExistingCredentials ||
      (form.dbtype === 'mongodb' && form.mongoMode === 'uri'
        ? form.connection.uri.trim().length > 0
        : form.connection.password.length > 0);
    const payload = toInput(form, { includeSecret });

    const onError = (error: unknown) => {
      const payload = error as { response?: { data?: { hint?: string; failureCode?: string } } };
      const hint = payload?.response?.data?.hint;
      showToast({
        message:
          hint ||
          (error instanceof Error ? error.message : '') ||
          localize('com_ui_datasource_save_error'),
        status: 'error',
      });
    };
    const onSuccess = () => {
      showToast({
        message: localize('com_ui_datasource_save_success'),
        status: 'success',
      });
      onSaved();
    };

    if (isEdit && initial) {
      updateMutation.mutate({ id: initial.id, ...payload }, { onSuccess, onError });
      return;
    }
    createMutation.mutate(payload, { onSuccess, onError });
  };

  const showStructuredConnection =
    isStandardSqlType(form.dbtype) || (form.dbtype === 'mongodb' && form.mongoMode === 'structured');
  const showUriConnection = form.dbtype === 'mongodb' && form.mongoMode === 'uri';

  const mongoModeOptions = useMemo(
    () => [
      { value: 'structured', label: localize('com_ui_datasource_mongo_mode_structured') },
      { value: 'uri', label: localize('com_ui_datasource_mongo_mode_uri') },
    ],
    [localize],
  );

  return (
    <form
      className="flex min-h-0 flex-1 flex-col gap-5"
      aria-labelledby={headingId}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!saving) handleSave();
      }}
    >
      <div className="flex shrink-0 items-start gap-2">
        <button
          type="button"
          className="mt-0.5 rounded-md p-1 text-text-secondary hover:bg-surface-hover"
          onClick={onBack}
          aria-label={localize('com_ui_back')}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
        </button>
        <div className="min-w-0">
          <h3 id={headingId} className="text-lg font-medium text-text-primary">
            {isEdit
              ? localize('com_ui_datasource_edit_title')
              : localize('com_ui_datasource_add_title')}
          </h3>
          <p className="mt-0.5 text-sm text-text-secondary">
            {localize('com_ui_datasource_form_subtitle')}
          </p>
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overflow-x-visible pr-1">
        <section className="space-y-3">
          <h4 className="text-sm font-medium text-text-primary">
            {localize('com_ui_datasource_basic')}
          </h4>
          <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5">
              <FieldLabel required>{localize('com_ui_datasource_alias')}</FieldLabel>
              <Input
                value={form.name}
                onChange={(e) => {
                  setField('name', e.target.value);
                  setErrors((prev) => ({ ...prev, name: undefined }));
                }}
                placeholder={localize('com_ui_datasource_alias_placeholder')}
              />
              <FieldError message={errors.name} />
            </label>

            <div className="flex flex-col gap-1.5">
              <FieldLabel required>{localize('com_ui_datasource_type')}</FieldLabel>
              <Select value={form.dbtype || undefined} onValueChange={handleDbtypeChange}>
                <SelectTrigger aria-label={localize('com_ui_datasource_type_placeholder')}>
                  <SelectValue placeholder={localize('com_ui_datasource_type_placeholder')} />
                </SelectTrigger>
                <SelectContent>
                  {TYPE_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldError message={errors.dbtype} />
              <span className="text-xs leading-5 text-text-secondary">
                {localize('com_ui_datasource_type_help')}
              </span>
            </div>
          </div>
        </section>

        {form.dbtype ? (
          <section className="space-y-3">
            <h4 className="text-sm font-medium text-text-primary">
              {localize('com_ui_datasource_connection')}
            </h4>

            {form.dbtype === 'mongodb' ? (
              <div className="flex flex-col gap-1.5">
                <FieldLabel required>{localize('com_ui_datasource_mongo_mode')}</FieldLabel>
                <div className="flex gap-2">
                  {mongoModeOptions.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      className={cn(
                        'rounded-md border px-3 py-1.5 text-sm',
                        form.mongoMode === option.value
                          ? 'border-border-heavy bg-surface-hover text-text-primary'
                          : 'border-border-light text-text-secondary hover:bg-surface-hover',
                      )}
                      onClick={() => handleMongoModeChange(option.value as MongoMode)}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {showUriConnection ? (
              <label className="flex flex-col gap-1.5">
                <FieldLabel required>{localize('com_ui_datasource_uri')}</FieldLabel>
                <Input
                  value={form.connection.uri}
                  onChange={(e) => setConnectionField('uri', e.target.value)}
                  placeholder={
                    hasExistingCredentials
                      ? localize('com_ui_datasource_uri_keep_placeholder')
                      : localize('com_ui_datasource_uri_placeholder')
                  }
                  autoComplete="off"
                />
                <span className="text-xs text-text-secondary">
                  {localize('com_ui_datasource_uri_help')}
                </span>
                <FieldError message={errors.uri} />
              </label>
            ) : null}

            {form.dbtype === 'sqlite' ? (
              <div className="flex flex-col gap-1.5">
                <label htmlFor={sqlitePathId}>
                  <FieldLabel required>{localize('com_ui_datasource_sqlite_path')}</FieldLabel>
                </label>
                <Input
                  id={sqlitePathId}
                  name="database"
                  value={form.connection.database}
                  onChange={(event) => setConnectionField('database', event.target.value)}
                  placeholder="example.sqlite"
                  required
                  autoCapitalize="none"
                  spellCheck={false}
                  aria-invalid={Boolean(errors.database)}
                  aria-describedby={errors.database ? sqlitePathId + '-help ' + sqlitePathId + '-error' : sqlitePathId + '-help'}
                />
                <span id={sqlitePathId + '-help'} className="text-xs text-text-secondary">
                  {localize('com_ui_datasource_sqlite_path_help')}
                </span>
                <span id={sqlitePathId + '-error'} className="text-xs text-morandi-rose-500" aria-live="polite">
                  {errors.database}
                </span>
              </div>
            ) : null}

            {showStructuredConnection ? (
              <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5">
                  <FieldLabel required>{localize('com_ui_datasource_host')}</FieldLabel>
                  <Input
                    value={form.connection.host}
                    onChange={(e) => setConnectionField('host', e.target.value)}
                    placeholder={localize('com_ui_datasource_host_placeholder')}
                  />
                  <FieldError message={errors.host} />
                </label>

                <label className="flex flex-col gap-1.5">
                  <FieldLabel required>{localize('com_ui_datasource_port')}</FieldLabel>
                  <Input
                    value={form.connection.port}
                    onChange={(e) => setConnectionField('port', e.target.value)}
                    placeholder={localize('com_ui_datasource_port_placeholder')}
                    inputMode="numeric"
                  />
                  <FieldError message={errors.port} />
                </label>

                <label className="flex flex-col gap-1.5">
                  <FieldLabel required>{localize('com_ui_datasource_database')}</FieldLabel>
                  <Input
                    value={form.connection.database}
                    onChange={(e) => setConnectionField('database', e.target.value)}
                    placeholder={localize('com_ui_datasource_database_placeholder')}
                  />
                  <FieldError message={errors.database} />
                </label>

                <label className="flex flex-col gap-1.5">
                  <FieldLabel required={!hasExistingCredentials}>{localize('com_ui_datasource_username')}</FieldLabel>
                  <Input
                    value={form.connection.username}
                    onChange={(e) => setConnectionField('username', e.target.value)}
                    placeholder={
                      hasExistingCredentials
                        ? localize('com_ui_datasource_username_keep_placeholder')
                        : localize('com_ui_datasource_username_placeholder')
                    }
                    autoComplete="off"
                  />
                  <FieldError message={errors.username} />
                </label>

                <label className="flex flex-col gap-1.5">
                  <FieldLabel required={!hasExistingCredentials}>{localize('com_ui_datasource_password')}</FieldLabel>
                  <div className="relative">
                    <Input
                      type={showPassword ? 'text' : 'password'}
                      value={form.connection.password}
                      onChange={(e) => setConnectionField('password', e.target.value)}
                      placeholder={
                        hasExistingCredentials
                          ? localize('com_ui_datasource_password_keep_placeholder')
                          : localize('com_ui_datasource_password_placeholder')
                      }
                      autoComplete="new-password"
                      className="pr-10"
                    />
                    <button
                      type="button"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-text-secondary"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={localize('com_ui_datasource_toggle_password')}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  <FieldError message={errors.password} />
                </label>

                {form.dbtype === 'mongodb' ? (
                  <>
                    <label className="flex flex-col gap-1.5">
                      <FieldLabel>{localize('com_ui_datasource_auth_source')}</FieldLabel>
                      <Input
                        value={form.connection.authSource}
                        onChange={(e) => setConnectionField('authSource', e.target.value)}
                        placeholder={localize('com_ui_datasource_auth_source_placeholder')}
                      />
                    </label>
                    <label className="flex flex-col gap-1.5">
                      <FieldLabel>{localize('com_ui_datasource_replica_set')}</FieldLabel>
                      <Input
                        value={form.connection.replicaSet}
                        onChange={(e) => setConnectionField('replicaSet', e.target.value)}
                        placeholder={localize('com_ui_datasource_replica_set_placeholder')}
                      />
                    </label>
                    <label className="flex items-center gap-2 pt-6 text-sm text-text-primary">
                      <input
                        type="checkbox"
                        checked={form.connection.tls}
                        onChange={(e) => setConnectionField('tls', e.target.checked)}
                        aria-label={localize('com_ui_datasource_tls')}
                        className="size-4 rounded border-border-light"
                      />
                      <span>{localize('com_ui_datasource_tls')}</span>
                    </label>
                  </>
                ) : null}
              </div>
            ) : null}
          </section>
        ) : null}

        <label className="flex flex-col gap-1.5">
          <FieldLabel>{localize('com_ui_datasource_remark')}</FieldLabel>
          <div className="relative">
            <Textarea
              value={form.description}
              onChange={(e) => setField('description', e.target.value.slice(0, 200))}
              placeholder={localize('com_ui_datasource_remark_placeholder')}
              rows={3}
              className="min-h-[80px] resize-y pb-6"
            />
            <span className="pointer-events-none absolute bottom-2 right-3 text-xs text-text-secondary">
              {form.description.length} / 200
            </span>
          </div>
        </label>
      </div>

      {testResult ? (
        <div
          className={cn(
            'flex shrink-0 flex-col gap-1 rounded-lg border px-3 py-2 text-sm',
            testResult.ok
              ? 'border-border-light bg-surface-secondary/60 text-text-primary'
              : 'border-morandi-rose-500/40 bg-morandi-rose-50/60 text-text-primary',
          )}
          role="status"
        >
          {testResult.ok ? (
            <p className="font-medium">{localize('com_ui_datasource_test_success')}</p>
          ) : (
            <>
              <p className="font-medium">{testResult.failure.message}</p>
              <p className="leading-6 text-text-secondary">{testResult.failure.action}</p>
              {testResult.failure.detail ? (
                <details className="text-xs text-text-secondary">
                  <summary className="cursor-pointer select-none">
                    {localize('com_ui_datasource_test_details')}
                  </summary>
                  <pre className="mt-1 max-w-full overflow-x-auto whitespace-pre-wrap break-all rounded bg-surface-primary px-2 py-1 font-mono">
                    {testResult.failure.detail}
                  </pre>
                </details>
              ) : null}
            </>
          )}
        </div>
      ) : null}

      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border-light pt-4">
        <Button
          type="button"
          variant="outline"
          onClick={handleTestConnection}
          disabled={saving || testMutation.isLoading}
        >
          {testMutation.isLoading ? <Spinner className="h-4 w-4" /> : null}
          {localize('com_ui_datasource_test')}
        </Button>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" onClick={onBack} disabled={saving}>
            {localize('com_ui_cancel')}
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? <Spinner className="h-4 w-4" /> : localize('com_ui_save')}
          </Button>
        </div>
      </div>
    </form>
  );
}
