import { BaseCatalogService } from './BaseCatalogService.js';
import { CatalogEvents } from '../events/EventBus.js';
import { AppError, ConflictError, NotFoundError, ValidationError } from '../domain/errors.js';
import { parseId, parsePaging, validateSeason, validateTvShow } from '../domain/validators.js';

/** CRUD 2 - Series (tv_show) y operación transaccional serie + temporadas. */
export class TvShowService extends BaseCatalogService {
  constructor({ shows, seasons, faultInjection = false, ...deps }) {
    super(deps);
    this.shows = shows;
    this.seasons = seasons;
    this.faultInjection = faultInjection;
  }

  list(query) {
    return this.shows.search(parsePaging(query));
  }

  async get(rawId) {
    const id = parseId(rawId);
    const show = await this.shows.findById(id);
    if (!show) throw new NotFoundError('Serie', id);
    const [seasons, stats] = await Promise.all([this.seasons.listByShow(id), this.shows.viewStats(id)]);
    return { ...show, seasons, stats };
  }

  async create(input) {
    const data = validateTvShow(input);
    const show = await this.transactional('tv_show.create', async (db) => {
      const created = await this.shows.create(data, db);
      await this.writeAudit(db, 'CREATE', 'tv_show', created.id, data);
      return created;
    });
    this.emit(CatalogEvents.CREATED, 'tv_show', show.id, data);
    return show;
  }

  async update(rawId, input) {
    const id = parseId(rawId);
    const data = validateTvShow(input, { partial: true });
    const show = await this.transactional('tv_show.update', async (db) => {
      const updated = await this.shows.update(id, data, db);
      if (!updated) throw new NotFoundError('Serie', id);
      await this.writeAudit(db, 'UPDATE', 'tv_show', id, data);
      return updated;
    });
    this.emit(CatalogEvents.UPDATED, 'tv_show', id, data);
    return show;
  }

  /**
   * Eliminación lógica en cascada: la serie y TODAS sus temporadas activas se marcan como
   * eliminadas en una única transacción. O se eliminan todas, o ninguna.
   */
  async remove(rawId) {
    const id = parseId(rawId);
    const seasonsRemoved = await this.transactional('tv_show.delete', async (db) => {
      const locked = await this.shows.lockById(id, db);
      if (!locked) throw new NotFoundError('Serie', id);
      const n = await this.seasons.softDeleteByShow(id, this.actor, db);
      await this.shows.softDelete(id, this.actor, db);
      await this.writeAudit(db, 'DELETE', 'tv_show', id, { type: 'soft', cascadeSeasons: n });
      return n;
    });
    this.emit(CatalogEvents.DELETED, 'tv_show', id, { type: 'soft', cascadeSeasons: seasonsRemoved });
    return { id, deleted: true, type: 'logical', seasonsRemoved };
  }

  /**
   * OPERACIÓN DE NEGOCIO TRANSACCIONAL (ACID)
   * Registra una serie y su(s) primera(s) temporada(s) como una sola unidad de trabajo:
   *   BEGIN
   *     INSERT tv_show
   *     por cada temporada: verificar número no repetido -> INSERT season (FK tv_show_id)
   *     INSERT audit_log
   *   COMMIT        (si todo fue correcto)
   *   ROLLBACK      (si cualquier paso falla: no queda ni la serie ni temporadas parciales)
   */
  async createWithSeasons(input, { simulateFailure = false } = {}) {
    const showData = validateTvShow(input?.show);
    const rawSeasons = Array.isArray(input?.seasons) ? input.seasons : [];
    if (rawSeasons.length === 0) throw new ValidationError('Debe incluir al menos una temporada');
    if (rawSeasons.length > 20) throw new ValidationError('Máximo 20 temporadas por operación');
    const seasonsData = rawSeasons.map((s, i) => {
      try {
        return validateSeason(s, { requireShow: false });
      } catch (err) {
        err.message = `Temporada #${i + 1}: ${err.message}`;
        throw err;
      }
    });

    const result = await this.transactional('tv_show.create_with_seasons', async (db) => {
      const show = await this.shows.create(showData, db);
      const created = [];
      for (const [i, season] of seasonsData.entries()) {
        if (simulateFailure && this.faultInjection && i === seasonsData.length - 1) {
          // Fallo inducido (solo si ENABLE_FAULT_INJECTION=true) para demostrar el ROLLBACK
          throw new AppError('Fallo simulado al registrar la última temporada', {
            status: 500,
            code: 'SIMULATED_FAILURE',
          });
        }
        if (await this.seasons.numberTaken(show.id, season.season_number, null, db)) {
          throw new ConflictError(`La temporada número ${season.season_number} está repetida en la serie`, {
            season_number: season.season_number,
          });
        }
        created.push(await this.seasons.create({ ...season, tv_show_id: show.id }, db));
      }
      await this.writeAudit(db, 'CREATE_WITH_SEASONS', 'tv_show', show.id, {
        show: showData,
        seasons: created.map((s) => s.id),
      });
      return { ...show, seasons: created };
    });

    this.emit(CatalogEvents.CREATED, 'tv_show', result.id, { withSeasons: result.seasons.length });
    for (const s of result.seasons) this.emit(CatalogEvents.CREATED, 'season', s.id, { tv_show_id: result.id });
    return result;
  }
}
