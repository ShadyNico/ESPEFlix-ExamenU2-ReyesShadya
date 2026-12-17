import { AuthenticationError } from '../domain/errors.js';

/**
 * Casos de uso de autenticación (independientes de Express):
 *   - completar el inicio de sesión federado (aprovisionar el usuario y su rol)
 *   - emitir el JWT de la API para el usuario de la sesión
 *   - resolver el usuario a partir de un JWT de la API (rol y permisos vigentes en BD)
 */
export class AuthService {
  constructor({ users, tokens, adminEmails }) {
    this.users = users;
    this.tokens = tokens;
    this.adminEmails = adminEmails;
  }

  static providerOf(sub) {
    return String(sub).split('|')[0] || 'auth0';
  }

  async completeLogin(claims) {
    const email = claims.email ? String(claims.email).toLowerCase() : null;
    const initialRole = email && this.adminEmails.includes(email) ? 'ADMIN' : 'VIEWER';
    const user = await this.users.upsertFromLogin({
      sub: claims.sub,
      email,
      name: claims.name ?? claims.nickname ?? email ?? claims.sub,
      picture: claims.picture ?? null,
      provider: AuthService.providerOf(claims.sub),
      initialRole,
    });
    if (!user.active) throw new AuthenticationError('Usuario deshabilitado', 'user_disabled');
    return user;
  }

  async issueApiToken(sub, ttlSeconds) {
    const user = await this.users.findBySub(sub);
    if (!user || !user.active) throw new AuthenticationError('La sesión ya no es válida', 'session_invalid');
    return { ...(await this.tokens.issue(user, ttlSeconds)), user: this.publicProfile(user) };
  }

  /** Verifica el JWT y carga los permisos ACTUALES (un cambio de rol se aplica de inmediato). */
  async principalFromToken(token) {
    const claims = await this.tokens.verify(token);
    const user = await this.users.findBySub(claims.sub);
    if (!user || !user.active) throw new AuthenticationError('Usuario inexistente o deshabilitado', 'user_disabled');
    return {
      sub: user.auth_sub,
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role_code,
      permissions: user.permissions,
      jti: claims.jti,
    };
  }

  async profile(sub) {
    const user = await this.users.findBySub(sub);
    return user ? this.publicProfile(user) : null;
  }

  publicProfile(u) {
    return {
      id: u.id,
      sub: u.auth_sub,
      email: u.email,
      name: u.name,
      picture: u.picture,
      provider: u.provider,
      role: u.role_code,
      permissions: u.permissions,
    };
  }
}
