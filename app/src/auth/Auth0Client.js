import crypto from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { AuthenticationError } from '../domain/errors.js';

const b64url = (buf) => buf.toString('base64url');
const random = (n = 32) => b64url(crypto.randomBytes(n));

/**
 * Cliente OpenID Connect para Auth0 (la aplicación es el "Relying Party").
 *
 * Flujo OAuth 2.0 Authorization Code + PKCE:
 *   1) authorizationUrl(): redirige a https://<tenant>/authorize con state, nonce y code_challenge.
 *      Con el parámetro "connection" se envía directamente al proveedor externo
 *      (google-oauth2 o github); Auth0 actúa como broker de identidad.
 *   2) exchangeCode(): canal trasero servidor-a-servidor: code + code_verifier + client_secret
 *      -> /oauth/token devuelve id_token (JWT RS256) y access_token.
 *   3) verifyIdToken(): valida firma con las claves públicas JWKS, iss, aud, exp y nonce.
 */
export class Auth0Client {
  #jwks;
  #discovery;

  constructor({ domain, clientId, clientSecret, redirectUri }) {
    this.issuer = `https://${domain}/`;
    this.domain = domain;
    this.clientId = clientId;
    this.clientSecret = clientSecret;
    this.redirectUri = redirectUri;
  }

  async metadata() {
    this.#discovery ??= fetch(`${this.issuer}.well-known/openid-configuration`, { signal: AbortSignal.timeout(10_000) })
      .then((r) => {
        if (!r.ok) throw new Error(`OIDC discovery HTTP ${r.status}`);
        return r.json();
      })
      .catch((e) => {
        this.#discovery = undefined;
        throw e;
      });
    return this.#discovery;
  }

  /** Genera los valores de un solo uso que se guardan en la sesión antes de redirigir. */
  newPendingAuth(connection) {
    return { state: random(), nonce: random(), codeVerifier: random(48), connection, createdAt: Date.now() };
  }

  async authorizationUrl(pending) {
    const meta = await this.metadata();
    const challenge = b64url(crypto.createHash('sha256').update(pending.codeVerifier).digest());
    const url = new URL(meta.authorization_endpoint);
    const params = {
      response_type: 'code',
      client_id: this.clientId,
      redirect_uri: this.redirectUri,
      scope: 'openid profile email',
      state: pending.state,
      nonce: pending.nonce,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      prompt: 'login',
    };
    if (pending.connection) params.connection = pending.connection;
    url.search = new URLSearchParams(params).toString();
    return url.toString();
  }

  async exchangeCode(code, pending) {
    const meta = await this.metadata();
    const res = await fetch(meta.token_endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: this.clientId,
        client_secret: this.clientSecret,
        code,
        code_verifier: pending.codeVerifier,
        redirect_uri: this.redirectUri,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new AuthenticationError(`Auth0 rechazó el intercambio del código (${body.error ?? res.status})`, 'code_exchange_failed');
    if (!body.id_token) throw new AuthenticationError('Auth0 no devolvió un ID token', 'missing_id_token');
    const claims = await this.verifyIdToken(body.id_token, pending.nonce);
    return { claims, idToken: body.id_token };
  }

  /** Validación completa del ID token (decodificar no basta: hay que verificar la firma). */
  async verifyIdToken(idToken, expectedNonce) {
    const meta = await this.metadata();
    this.#jwks ??= createRemoteJWKSet(new URL(meta.jwks_uri));
    let payload;
    try {
      ({ payload } = await jwtVerify(idToken, this.#jwks, {
        issuer: meta.issuer,
        audience: this.clientId,
        algorithms: ['RS256'],
        maxTokenAge: '10 minutes',
        clockTolerance: 5,
      }));
    } catch (err) {
      throw new AuthenticationError(`ID token inválido: ${err.code ?? err.message}`, 'invalid_id_token');
    }
    if (payload.nonce !== expectedNonce) throw new AuthenticationError('nonce no coincide (posible repetición)', 'nonce_mismatch');
    return payload;
  }

  logoutUrl(returnTo) {
    const url = new URL(`${this.issuer}v2/logout`);
    url.search = new URLSearchParams({ client_id: this.clientId, returnTo }).toString();
    return url.toString();
  }
}
