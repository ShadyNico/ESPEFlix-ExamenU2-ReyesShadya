import crypto from 'node:crypto';
import { requestContext } from '../infrastructure/requestContext.js';
import { categoryLogger } from '../infrastructure/logger.js';
import { AppError, AuthenticationError } from '../domain/errors.js';

const httpLog = categoryLogger('http');
const secLog = categoryLogger('security');
const errLog = categoryLogger('error');

const REQUEST_ID = /^[A-Za-z0-9._-]{8,64}$/;

/**
 * 1) Correlación y registro de solicitudes.
 * Asigna un requestId (o reutiliza X-Request-Id), lo devuelve en la respuesta y registra
 * "request.received" al llegar y "request.completed" al terminar con código y duración.
 */
export function requestLogging(req, res, next) {
  const incoming = req.get('x-request-id');
  const requestId = incoming && REQUEST_ID.test(incoming) ? incoming : crypto.randomUUID();
  const started = performance.now();
  res.set('X-Request-Id', requestId);

  const ctx = { requestId };
  requestContext.run(ctx, () => {
    const quiet = !req.path.startsWith('/api') && !req.path.startsWith('/auth');
    if (!quiet) {
      httpLog.info(
        { event: 'request.received', method: req.method, path: req.path, ip: req.ip, userAgent: req.get('user-agent') },
        `${req.method} ${req.path}`,
      );
    }
    res.on('finish', () => requestContext.run(ctx, () => {
      if (quiet && res.statusCode < 400) return;
      const statusCode = res.statusCode;
      const durationMs = Math.round((performance.now() - started) * 10) / 10;
      const prefix = req.originalUrl.startsWith('/api') ? '/api' : req.originalUrl.startsWith('/auth') ? '/auth' : '';
      const operation = `${req.method} ${req.route?.path ? prefix + req.route.path : req.path}`;
      const result = statusCode >= 500 ? 'SERVER_ERROR' : statusCode >= 400 ? 'CLIENT_ERROR' : 'OK';
      const level = statusCode >= 500 ? 'error' : statusCode >= 400 ? 'warn' : 'info';
      httpLog[level](
        { event: 'request.completed', operation, method: req.method, path: req.path, statusCode, durationMs, result },
        `${operation} -> ${statusCode} (${durationMs} ms)`,
      );
    }));
    next();
  });
}

/**
 * 2) Autenticación de la API con JWT Bearer.
 * 401 si falta el token, está mal formado, tiene firma inválida o está caducado.
 * La AUTORIZACIÓN (403) la realiza el SecuredServiceProxy.
 */
export function authenticate(authService) {
  return async (req, res, next) => {
    const header = req.get('authorization') ?? '';
    const [scheme, token] = header.split(' ');
    try {
      if (!header) throw new AuthenticationError('No se enviaron credenciales (Authorization: Bearer <token>)', 'missing_token');
      if (scheme !== 'Bearer' || !token) throw new AuthenticationError('Formato de Authorization inválido', 'malformed_header');
      const principal = await authService.principalFromToken(token);
      requestContext.setUser(principal);
      req.user = principal;
      next();
    } catch (err) {
      next(err);
    }
  };
}

/** 404 para rutas de API inexistentes. */
export function apiNotFound(req, res, next) {
  next(new AppError(`Ruta no encontrada: ${req.method} ${req.path}`, { status: 404, code: 'ROUTE_NOT_FOUND' }));
}

/**
 * 3) Manejador global de errores.
 * - Errores de dominio (AppError): se responde con su código HTTP y un mensaje controlado.
 * - Cualquier otro error: 500 genérico. El detalle (mensaje, stack, código pg) solo va al
 *   log; el cliente recibe el requestId para correlacionar, nunca datos internos.
 */
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  const requestId = requestContext.get()?.requestId ?? res.get('X-Request-Id');

  // JSON mal formado en el cuerpo
  if (err?.type === 'entity.parse.failed') {
    err = new AppError('El cuerpo de la solicitud no es un JSON válido', { status: 400, code: 'INVALID_JSON' });
  } else if (err?.type === 'entity.too.large') {
    err = new AppError('El cuerpo de la solicitud es demasiado grande', { status: 413, code: 'PAYLOAD_TOO_LARGE' });
  }

  const known = err instanceof AppError && err.status < 500;
  const status = known ? err.status : err instanceof AppError ? err.status : 500;
  const operation = `${req.method} ${req.originalUrl.split('?')[0]}`;

  if (status === 401) {
    res.set('WWW-Authenticate', `Bearer realm="espeflix-api", error="invalid_token", error_description="${err.reason}"`);
    secLog.warn({ event: 'auth.unauthenticated', operation, reason: err.reason, statusCode: 401, result: 'DENIED' }, err.message);
  } else if (status === 403) {
    res.set('WWW-Authenticate', `Bearer realm="espeflix-api", error="insufficient_scope"`);
  } else if (known) {
    errLog.warn({ event: 'error.handled', operation, errorCode: err.code, statusCode: status, details: err.details }, err.message);
  } else {
    errLog.error(
      {
        event: 'error.unhandled',
        operation,
        statusCode: status,
        errorCode: err.code ?? 'INTERNAL_ERROR',
        errorName: err.name,
        errorMessage: err.message,
        stack: err.stack,
      },
      `Excepción no controlada en ${operation}`,
    );
  }

  if (res.headersSent) return;
  const body = known
    ? { error: { status, code: err.code, message: err.message, details: err.details, requestId } }
    : {
        error: {
          status,
          code: err instanceof AppError ? err.code : 'INTERNAL_ERROR',
          message: 'Ocurrió un error interno. Reporte el requestId al administrador.',
          requestId,
        },
      };
  res.status(status).json(body);
}
