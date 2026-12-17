import { Router } from 'express';
import { AuthenticationError, ValidationError } from '../domain/errors.js';
import { categoryLogger } from '../infrastructure/logger.js';
import { requestContext } from '../infrastructure/requestContext.js';

const log = categoryLogger('auth');
const CONNECTIONS = new Set(['google-oauth2']);

const regenerate = (req) => new Promise((ok, ko) => req.session.regenerate((e) => (e ? ko(e) : ok())));
const save = (req) => new Promise((ok, ko) => req.session.save((e) => (e ? ko(e) : ok())));
const destroy = (req) => new Promise((ok) => req.session.destroy(() => ok()));

/**
 * Rutas de autenticación:
 *   GET  /auth/login?connection=google-oauth2  -> redirección a Auth0 (OAuth 2.0 + OIDC)
 *   GET  /auth/auth0/callback                          -> redirect URI registrada en Auth0
 *   GET  /auth/me                                      -> perfil de la sesión
 *   POST /auth/token                                   -> JWT de la API (Bearer) para la sesión
 *   GET  /auth/logout                                  -> cierra sesión local y en Auth0
 */
export function authRoutes({ auth0, authService, baseUrl }) {
  const r = Router();

  r.get('/login', async (req, res) => {
    const connection = CONNECTIONS.has(req.query.connection) ? req.query.connection : undefined;
    const pending = auth0.newPendingAuth(connection);
    req.session.pendingAuth = pending;
    await save(req);
    log.info({ event: 'auth.login.redirect', operation: 'auth.login', connection: connection ?? 'universal-login' }, 'Redirigiendo a Auth0');
    res.redirect(await auth0.authorizationUrl(pending));
  });

  r.get('/auth0/callback', async (req, res) => {
    const pending = req.session.pendingAuth;
    delete req.session.pendingAuth; // un solo uso: un callback repetido no encuentra nada
    try {
      if (req.query.error) {
        throw new AuthenticationError(`Auth0 devolvió ${req.query.error}: ${req.query.error_description ?? ''}`, 'idp_error');
      }
      if (!pending) throw new AuthenticationError('No hay un inicio de sesión pendiente', 'no_pending_auth');
      if (!req.query.state || req.query.state !== pending.state) {
        throw new AuthenticationError('El parámetro state no coincide (posible CSRF)', 'state_mismatch');
      }
      if (Date.now() - pending.createdAt > 10 * 60_000) throw new AuthenticationError('El inicio de sesión expiró', 'login_expired');

      const { claims } = await auth0.exchangeCode(String(req.query.code ?? ''), pending);
      const user = await authService.completeLogin(claims);

      await regenerate(req); // evita fijación de sesión
      req.session.user = { sub: user.auth_sub };
      await save(req);
      requestContext.setUser({ sub: user.auth_sub, role: user.role_code });
      log.info(
        {
          event: 'auth.login.success',
          operation: 'auth.login',
          provider: user.provider,
          role: user.role_code,
          result: 'OK',
          statusCode: 302,
        },
        `Inicio de sesión exitoso (${user.provider})`,
      );
      res.redirect('/');
    } catch (err) {
      log.warn(
        { event: 'auth.login.failure', operation: 'auth.login', reason: err.reason ?? err.message, result: 'REJECTED', statusCode: 401 },
        `Inicio de sesión rechazado: ${err.message}`,
      );
      res.redirect(`/?login_error=${encodeURIComponent(err.reason ?? 'login_failed')}`);
    }
  });

  r.get('/me', async (req, res) => {
    const sub = req.session.user?.sub;
    if (!sub) throw new AuthenticationError('No hay sesión iniciada', 'no_session');
    const profile = await authService.profile(sub);
    if (!profile) throw new AuthenticationError('La sesión ya no es válida', 'session_invalid');
    res.json(profile);
  });

  /** Emite el JWT de acceso. Con { ttlSeconds } se puede pedir uno más corto (pruebas de caducidad). */
  r.post('/token', async (req, res) => {
    const sub = req.session.user?.sub;
    if (!sub) throw new AuthenticationError('No hay sesión iniciada', 'no_session');
    const ttl = req.body?.ttlSeconds;
    if (ttl !== undefined && (!Number.isInteger(ttl) || ttl < 5)) throw new ValidationError('ttlSeconds debe ser un entero >= 5');
    const token = await authService.issueApiToken(sub, ttl);
    log.info({ event: 'auth.token.issued', operation: 'auth.token', expiresIn: token.expires_in, result: 'OK' }, 'JWT emitido');
    res.set('Cache-Control', 'no-store').json(token);
  });

  r.get('/logout', async (req, res) => {
    const sub = req.session.user?.sub;
    await destroy(req);
    res.clearCookie('espeflix.sid');
    log.info({ event: 'auth.logout', operation: 'auth.logout', userId: sub, result: 'OK' }, 'Cierre de sesión');
    res.redirect(auth0.logoutUrl(baseUrl));
  });

  return r;
}
