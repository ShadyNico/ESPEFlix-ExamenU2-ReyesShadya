import { AuthenticationError, AuthorizationError } from '../domain/errors.js';
import { requestContext } from '../infrastructure/requestContext.js';
import { categoryLogger } from '../infrastructure/logger.js';

const log = categoryLogger('security');

/**
 * Patrón PROXY (proxy de protección).
 *
 * Problema: las reglas de autorización (quién puede crear, modificar o eliminar) no deben
 * mezclarse con la lógica de negocio de MovieService, TvShowService, SeasonService o
 * UserService (SRP), ni repetirse en cada ruta.
 *
 * Solución: un sustituto con la MISMA interfaz que el servicio real. Cada llamada pasa
 * primero por el proxy, que obtiene el usuario autenticado del contexto de la solicitud y
 * comprueba el permiso exigido por la política del método. Solo si lo tiene, delega en el
 * objeto real. Las rutas no distinguen entre el servicio real y el proxy (Sustitución de
 * Liskov) y una política nueva no exige modificar los servicios (Abierto/Cerrado).
 *
 * Política "denegar por defecto": un método sin permiso declarado no puede invocarse.
 */
export class SecuredServiceProxy {
  constructor(realService, policy, serviceName) {
    this.realService = realService;
    this.policy = policy;
    this.serviceName = serviceName;

    // Se exponen exactamente los métodos declarados en la política.
    for (const method of Object.keys(policy)) {
      if (typeof realService[method] !== 'function') {
        throw new TypeError(`${serviceName}.${method} no existe en el servicio real`);
      }
      this[method] = (...args) => this.#invoke(method, args);
    }
  }

  #invoke(method, args) {
    const user = requestContext.get()?.user;
    const required = this.policy[method];
    const operation = `${this.serviceName}.${method}`;

    if (!user) throw new AuthenticationError('Se requiere autenticación', 'missing_token');

    if (!user.permissions?.includes(required)) {
      log.warn(
        { event: 'auth.forbidden', operation, requiredPermission: required, result: 'DENIED', statusCode: 403 },
        `Acceso denegado a ${operation}`,
      );
      throw new AuthorizationError(`No tiene permiso para ${operation} (requiere ${required})`, required);
    }

    log.debug({ event: 'auth.granted', operation, requiredPermission: required }, `Acceso concedido a ${operation}`);
    return this.realService[method](...args);
  }
}

/** Políticas de autorización por servicio (método -> permiso). */
export const Policies = Object.freeze({
  movies: {
    list: 'read:catalog',
    get: 'read:catalog',
    create: 'write:catalog',
    update: 'write:catalog',
    remove: 'delete:catalog',
  },
  tvShows: {
    list: 'read:catalog',
    get: 'read:catalog',
    create: 'write:catalog',
    update: 'write:catalog',
    remove: 'delete:catalog',
    createWithSeasons: 'write:catalog',
  },
  seasons: {
    list: 'read:catalog',
    listByShow: 'read:catalog',
    get: 'read:catalog',
    create: 'write:catalog',
    update: 'write:catalog',
    remove: 'delete:catalog',
  },
  stats: {
    home: 'read:catalog',
    weekly: 'read:catalog',
    dashboard: 'read:catalog',
  },
  users: {
    list: 'manage:users',
    roles: 'manage:users',
    changeRole: 'manage:users',
    recentAudit: 'read:audit',
  },
});
