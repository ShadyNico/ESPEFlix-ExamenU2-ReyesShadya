import pino from 'pino';
import { config } from '../config.js';
import { requestContext } from './requestContext.js';

/**
 * Logger estructurado (JSON) con dos destinos:
 *   1) stdout  -> visible con `docker logs espeflix-app`
 *   2) Loki    -> enviado por HTTP (push API) en lotes mediante pino-loki
 *
 * Etiquetas Loki (baja cardinalidad): service, level, category.
 * El resto de campos (event, operation, requestId, statusCode, durationMs, ...)
 * viaja dentro de la línea JSON y se extrae en Grafana con `| json`.
 */
const transport = pino.transport({
  targets: [
    { target: 'pino/file', level: config.logLevel, options: { destination: 1 } },
    {
      target: 'pino-loki',
      level: config.logLevel,
      options: {
        host: config.lokiUrl,
        batching: true,
        interval: 2,
        labels: { service: config.serviceName, app: 'espeflix' },
        propsToLabels: ['category'],
        silenceErrors: false,
      },
    },
  ],
});

export const logger = pino(
  {
    level: config.logLevel,
    base: { service: config.serviceName },
    // "time" queda en epoch ms (lo requiere pino-loki); "timestamp" la expone en ISO-8601
    // Agrega requestId y usuario a TODOS los registros emitidos durante una solicitud
    // (el nivel numérico se conserva para los transports; "severity" lo muestra en texto)
    mixin(_obj, level) {
      const severity = pino.levels.labels[level];
      const timestamp = new Date().toISOString();
      const ctx = requestContext.get();
      if (!ctx) return { timestamp, severity };
      return { timestamp, severity, requestId: ctx.requestId, userId: ctx.user?.sub, userRole: ctx.user?.role };
    },
    // Nunca registrar credenciales, tokens, cookies ni contraseñas
    redact: {
      paths: [
        'authorization',
        'cookie',
        'token',
        'accessToken',
        'idToken',
        'password',
        'secret',
        'clientSecret',
        '*.authorization',
        '*.cookie',
        '*.token',
        '*.password',
        '*.secret',
        'headers.authorization',
        'headers.cookie',
      ],
      censor: '[REDACTED]',
    },
  },
  transport,
);

/** Logger hijo por categoría (http, auth, crud, tx, security, error, app). */
export const categoryLogger = (category) => logger.child({ category });
