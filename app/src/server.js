import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import session from 'express-session';
import connectPg from 'connect-pg-simple';
import { buildContainer } from './container.js';
import { authRoutes } from './http/authRoutes.js';
import { apiRoutes } from './http/apiRoutes.js';
import { apiNotFound, errorHandler, requestLogging } from './http/middleware.js';
import { categoryLogger, logger } from './infrastructure/logger.js';

const log = categoryLogger('app');
const here = path.dirname(fileURLToPath(import.meta.url));
const container = buildContainer();
const { config, pool } = container;

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 'loopback');

// Cabeceras de seguridad básicas
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy':
      "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'",
  });
  next();
});

app.use(requestLogging);
app.use(express.json({ limit: '100kb' }));

const PgStore = connectPg(session);
app.use(
  session({
    name: 'espeflix.sid',
    store: new PgStore({ pool, tableName: 'app_session' }),
    secret: config.session.secret,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.baseUrl.startsWith('https://'),
      maxAge: config.session.maxAgeMinutes * 60_000,
    },
  }),
);

app.use('/auth', authRoutes(container));
app.use('/api', apiRoutes(container));
app.use('/api', apiNotFound);
app.use(express.static(path.join(here, '..', 'public'), { index: 'index.html', maxAge: 0 }));
app.use(errorHandler);

const server = app.listen(config.port, () => {
  log.info({ event: 'app.started', port: config.port, faultInjection: config.faultInjection }, `ESPEFlix escuchando en ${config.baseUrl}`);
});

// Errores fuera del ciclo de una solicitud
process.on('unhandledRejection', (err) => log.error({ event: 'process.unhandledRejection', err: err?.message, stack: err?.stack }, 'Promesa rechazada sin manejar'));

function shutdown(signal) {
  log.info({ event: 'app.stopping', signal }, 'Deteniendo ESPEFlix');
  server.close(async () => {
    await pool.end().catch(() => {});
    logger.flush?.();
    setTimeout(() => process.exit(0), 2500); // da tiempo a pino-loki para enviar el último lote
  });
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
