import { Router } from 'express';
import { authenticate } from './middleware.js';
import { AppError } from '../domain/errors.js';

/**
 * Rutas REST de la API. Solo traducen HTTP <-> servicios: no contienen reglas de negocio
 * ni de autorización (las aplican los servicios y el SecuredServiceProxy).
 */
export function apiRoutes({ services, authService, config }) {
  const r = Router();
  const { movies, tvShows, seasons, stats, users } = services;

  // ---- públicas
  r.get('/health', (req, res) => res.json({ status: 'UP', service: config.serviceName, time: new Date().toISOString() }));
  r.get('/config', (req, res) => res.json({ faultInjection: config.faultInjection, connections: ['google-oauth2', 'Username-Password-Authentication'] }));

  // ---- a partir de aquí, todas requieren JWT válido (401 si no)
  r.use(authenticate(authService));

  // Portada y estadísticas (view_summary)
  r.get('/home', async (req, res) => res.json(await stats.home()));
  r.get('/stats/weekly', async (req, res) => res.json(await stats.weekly(req.query.end)));
  r.get('/stats/dashboard', async (req, res) => res.json(await stats.dashboard()));

  // CRUD 1 - Películas
  r.get('/movies', async (req, res) => res.json(await movies.list(req.query)));
  r.get('/movies/:id', async (req, res) => res.json(await movies.get(req.params.id)));
  r.post('/movies', async (req, res) => res.status(201).json(await movies.create(req.body)));
  r.put('/movies/:id', async (req, res) => res.json(await movies.update(req.params.id, req.body)));
  r.delete('/movies/:id', async (req, res) => res.json(await movies.remove(req.params.id)));

  // CRUD 2 - Series (+ operación transaccional)
  r.get('/tv-shows', async (req, res) => res.json(await tvShows.list(req.query)));
  r.post('/tv-shows/with-seasons', async (req, res) => {
    const simulateFailure = req.get('x-simulate-failure') === 'true';
    res.status(201).json(await tvShows.createWithSeasons(req.body, { simulateFailure }));
  });
  r.get('/tv-shows/:id', async (req, res) => res.json(await tvShows.get(req.params.id)));
  r.get('/tv-shows/:id/seasons', async (req, res) => res.json(await seasons.listByShow(req.params.id)));
  r.post('/tv-shows', async (req, res) => res.status(201).json(await tvShows.create(req.body)));
  r.put('/tv-shows/:id', async (req, res) => res.json(await tvShows.update(req.params.id, req.body)));
  r.delete('/tv-shows/:id', async (req, res) => res.json(await tvShows.remove(req.params.id)));

  // CRUD 3 - Temporadas
  r.get('/seasons', async (req, res) => res.json(await seasons.list(req.query)));
  r.get('/seasons/:id', async (req, res) => res.json(await seasons.get(req.params.id)));
  r.post('/seasons', async (req, res) => res.status(201).json(await seasons.create(req.body)));
  r.put('/seasons/:id', async (req, res) => res.json(await seasons.update(req.params.id, req.body)));
  r.delete('/seasons/:id', async (req, res) => res.json(await seasons.remove(req.params.id)));

  // Administración
  r.get('/admin/users', async (req, res) => res.json(await users.list()));
  r.get('/admin/roles', async (req, res) => res.json(await users.roles()));
  r.put('/admin/users/:id/role', async (req, res) => res.json(await users.changeRole(req.params.id, req.body)));
  r.get('/admin/audit', async (req, res) => res.json(await users.recentAudit()));

  // Diagnóstico: provoca una excepción no controlada para comprobar que el 500 no expone
  // información interna (solo con ENABLE_FAULT_INJECTION=true y permiso de administración).
  r.get('/admin/diagnostics/fail', async (req, res) => {
    if (!config.faultInjection) throw new AppError('Diagnóstico deshabilitado', { status: 404, code: 'ROUTE_NOT_FOUND' });
    await users.roles(); // pasa por el Proxy: exige manage:users
    throw new Error(
      `connect ECONNREFUSED postgres://espeflix:********@db-interna:5432/netflixdb (fallo simulado en ${new Date().toISOString()})`,
    );
  });

  return r;
}
