// Configuración centralizada: todo valor sensible llega por variables de entorno (.env),
// nunca se escribe en el código ni se registra en los logs.

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Falta la variable de entorno obligatoria ${name}`);
  return value;
}

const list = (v) =>
  (v ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

export const config = Object.freeze({
  serviceName: 'espeflix-api',
  port: Number(process.env.PORT ?? 3000),
  baseUrl: process.env.APP_BASE_URL ?? 'http://localhost:3000',
  logLevel: process.env.LOG_LEVEL ?? 'info',
  lokiUrl: process.env.LOKI_URL ?? 'http://localhost:3100',
  db: {
    host: process.env.PGHOST ?? 'localhost',
    port: Number(process.env.PGPORT ?? process.env.POSTGRES_HOST_PORT ?? 5435),
    database: process.env.PGDATABASE ?? process.env.POSTGRES_DB ?? 'netflixdb',
    user: process.env.PGUSER ?? process.env.POSTGRES_USER ?? 'espeflix',
    password: process.env.PGPASSWORD ?? process.env.POSTGRES_PASSWORD,
  },
  session: {
    secret: required('SESSION_SECRET'),
    maxAgeMinutes: Number(process.env.SESSION_MAX_AGE_MINUTES ?? 120),
  },
  jwt: {
    secret: required('JWT_SECRET'),
    issuer: process.env.JWT_ISSUER ?? 'http://localhost:3000',
    audience: process.env.JWT_AUDIENCE ?? 'espeflix-api',
    ttlSeconds: Number(process.env.JWT_TTL_SECONDS ?? 900),
  },
  auth0: {
    domain: required('AUTH0_DOMAIN'),
    clientId: required('AUTH0_CLIENT_ID'),
    clientSecret: required('AUTH0_CLIENT_SECRET'),
  },
  adminEmails: list(process.env.ADMIN_EMAILS),
  faultInjection: process.env.ENABLE_FAULT_INJECTION === 'true',
});
