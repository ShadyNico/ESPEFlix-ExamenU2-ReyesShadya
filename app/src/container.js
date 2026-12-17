import { config } from './config.js';
import { pool, TransactionRunner } from './infrastructure/db.js';
import { TtlCache } from './infrastructure/TtlCache.js';
import { EventBus, CatalogEvents } from './events/EventBus.js';
import { CatalogLogObserver, StatsCacheObserver } from './events/observers.js';
import { MovieRepository } from './repositories/MovieRepository.js';
import { TvShowRepository } from './repositories/TvShowRepository.js';
import { SeasonRepository } from './repositories/SeasonRepository.js';
import { StatsRepository } from './repositories/StatsRepository.js';
import { UserRepository } from './repositories/UserRepository.js';
import { AuditRepository } from './repositories/AuditRepository.js';
import { MovieService } from './services/MovieService.js';
import { TvShowService } from './services/TvShowService.js';
import { SeasonService } from './services/SeasonService.js';
import { StatsService } from './services/StatsService.js';
import { UserService } from './services/UserService.js';
import { SecuredServiceProxy, Policies } from './security/SecuredServiceProxy.js';
import { Auth0Client } from './auth/Auth0Client.js';
import { TokenService } from './auth/TokenService.js';
import { AuthService } from './auth/AuthService.js';

/**
 * Raíz de composición (Inversión de Dependencias).
 * Es el ÚNICO lugar que conoce las clases concretas: crea repositorios, servicios,
 * observadores y proxies, e inyecta cada dependencia por constructor. Cambiar una
 * implementación (otro motor, otra caché, otro proveedor de identidad) solo afecta aquí.
 */
export function buildContainer() {
  const tx = new TransactionRunner(pool);
  const cache = new TtlCache(120_000);

  const repos = {
    movies: new MovieRepository(pool),
    shows: new TvShowRepository(pool),
    seasons: new SeasonRepository(pool),
    stats: new StatsRepository(pool),
    users: new UserRepository(pool),
    audit: new AuditRepository(pool),
  };

  // Observer: suscripción de observadores a los eventos del catálogo
  const events = new EventBus();
  const logObserver = new CatalogLogObserver();
  const cacheObserver = new StatsCacheObserver(cache);
  for (const type of Object.values(CatalogEvents)) {
    events.subscribe(type, logObserver);
    events.subscribe(type, cacheObserver);
  }

  const common = { tx, audit: repos.audit, events };
  const real = {
    movies: new MovieService({ ...common, movies: repos.movies }),
    tvShows: new TvShowService({ ...common, shows: repos.shows, seasons: repos.seasons, faultInjection: config.faultInjection }),
    seasons: new SeasonService({ ...common, seasons: repos.seasons, shows: repos.shows }),
    stats: new StatsService({ stats: repos.stats, cache }),
    users: new UserService({ users: repos.users, audit: repos.audit, tx }),
  };

  // Proxy: las rutas solo reciben los proxies de protección, nunca el servicio real
  const services = Object.fromEntries(
    Object.entries(real).map(([name, svc]) => [name, new SecuredServiceProxy(svc, Policies[name], name)]),
  );

  const auth0 = new Auth0Client({ ...config.auth0, redirectUri: `${config.baseUrl}/auth/auth0/callback` });
  const tokens = new TokenService(config.jwt);
  const authService = new AuthService({ users: repos.users, tokens, adminEmails: config.adminEmails });

  return { config, pool, services, auth0, tokens, authService };
}
