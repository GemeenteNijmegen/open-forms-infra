/**
 * Environment variables shared by all Open Forms services. Spread it in the environment of a service and override per key where needed.
 */
export const OpenFormsSharedEnvironmentConfiguration: Record<string, string> = {
  ENVIRONMENT: 'development',
  SHOW_ENVIRONMENT: 'True',
  // Test environment with test data only, so no authenticator app for the admin.
  DISABLE_2FA: 'True',
  // No mail service yet: mail only goes to the logs.
  MAILER_USE_BACKEND: 'django.core.mail.backends.console.EmailBackend',
  // No OpenTelemetry collector yet. The image does not turn it off, so without this every container tries to export.
  OTEL_SDK_DISABLED: 'true',
  CELERY_LOGLEVEL: 'INFO',
};
