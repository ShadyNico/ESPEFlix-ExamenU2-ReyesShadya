import crypto from 'node:crypto';
import { SignJWT, jwtVerify, errors } from 'jose';
import { AuthenticationError } from '../domain/errors.js';

/**
 * Emite y valida los JWT de acceso de la API ESPEFlix (HS256).
 * Claims: iss, aud, sub (id de Auth0), email, name, role, permissions, iat, exp, jti.
 * Validación: firma HMAC-SHA256, algoritmo permitido, iss, aud, exp/nbf y claims requeridos.
 */
export class TokenService {
  #key;

  constructor({ secret, issuer, audience, ttlSeconds }) {
    this.#key = new TextEncoder().encode(secret);
    this.issuer = issuer;
    this.audience = audience;
    this.ttlSeconds = ttlSeconds;
  }

  async issue(user, ttlSeconds = this.ttlSeconds) {
    const ttl = Math.max(5, Math.min(this.ttlSeconds, Number(ttlSeconds) || this.ttlSeconds));
    const token = await new SignJWT({
      email: user.email,
      name: user.name,
      role: user.role_code,
      permissions: user.permissions,
      provider: user.provider,
    })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(user.auth_sub)
      .setIssuer(this.issuer)
      .setAudience(this.audience)
      .setIssuedAt()
      .setExpirationTime(`${ttl}s`)
      .setJti(crypto.randomUUID())
      .sign(this.#key);
    return { access_token: token, token_type: 'Bearer', expires_in: ttl };
  }

  async verify(token) {
    try {
      const { payload } = await jwtVerify(token, this.#key, {
        algorithms: ['HS256'],
        issuer: this.issuer,
        audience: this.audience,
        requiredClaims: ['sub', 'exp', 'iat', 'role'],
        clockTolerance: 5,
      });
      return payload;
    } catch (err) {
      throw TokenService.explain(err);
    }
  }

  /** Traduce los errores de jose a una causa entendible (sin revelar el secreto). */
  static explain(err) {
    if (err instanceof errors.JWTExpired) return new AuthenticationError('El token ha caducado', 'token_expired');
    if (err instanceof errors.JWSSignatureVerificationFailed)
      return new AuthenticationError('La firma del token no es válida', 'invalid_signature');
    if (err instanceof errors.JWTClaimValidationFailed)
      return new AuthenticationError(`Claim inválido: ${err.claim}`, 'invalid_claims');
    if (err instanceof errors.JOSEAlgNotAllowed) return new AuthenticationError('Algoritmo no permitido', 'invalid_algorithm');
    return new AuthenticationError('Token mal formado', 'malformed_token');
  }
}
