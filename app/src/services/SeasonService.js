import { BaseCatalogService } from './BaseCatalogService.js';
import { CatalogEvents } from '../events/EventBus.js';
import { ConflictError, NotFoundError } from '../domain/errors.js';
import { parseId, parsePaging, validateSeason } from '../domain/validators.js';

/** CRUD 3 - Temporadas (season), siempre asociadas a una serie existente y activa. */
export class SeasonService extends BaseCatalogService {
  constructor({ seasons, shows, ...deps }) {
    super(deps);
    this.seasons = seasons;
    this.shows = shows;
  }

  list(query) {
    const tvShowId = query.tv_show_id ? parseId(query.tv_show_id, 'tv_show_id') : undefined;
    return this.seasons.search({ ...parsePaging(query), tvShowId });
  }

  async listByShow(rawShowId) {
    const showId = parseId(rawShowId);
    if (!(await this.shows.findById(showId))) throw new NotFoundError('Serie', showId);
    return this.seasons.listByShow(showId);
  }

  async get(rawId) {
    const id = parseId(rawId);
    const season = await this.seasons.findById(id);
    if (!season) throw new NotFoundError('Temporada', id);
    return season;
  }

  /** Verifica (con bloqueo FOR UPDATE) que la serie exista y que el número de temporada esté libre. */
  async #assertShowAndNumber(db, showId, seasonNumber, excludeId) {
    if (!(await this.shows.lockById(showId, db))) {
      throw new ConflictError(`La serie ${showId} no existe o fue eliminada; la temporada debe pertenecer a una serie activa`, {
        tv_show_id: showId,
      });
    }
    if (await this.seasons.numberTaken(showId, seasonNumber, excludeId, db)) {
      throw new ConflictError(`La serie ya tiene una temporada número ${seasonNumber}`, { season_number: seasonNumber });
    }
  }

  async create(input) {
    const data = validateSeason(input);
    const season = await this.transactional('season.create', async (db) => {
      await this.#assertShowAndNumber(db, data.tv_show_id, data.season_number);
      const created = await this.seasons.create(data, db);
      await this.writeAudit(db, 'CREATE', 'season', created.id, data);
      return created;
    });
    this.emit(CatalogEvents.CREATED, 'season', season.id, data);
    return season;
  }

  async update(rawId, input) {
    const id = parseId(rawId);
    const data = validateSeason(input, { partial: true, requireShow: false });
    if (input?.tv_show_id !== undefined) data.tv_show_id = parseId(input.tv_show_id, 'tv_show_id');
    const season = await this.transactional('season.update', async (db) => {
      const current = await this.seasons.findById(id, db);
      if (!current) throw new NotFoundError('Temporada', id);
      const showId = data.tv_show_id ?? current.tv_show_id;
      const number = data.season_number !== undefined ? data.season_number : current.season_number;
      if (showId !== current.tv_show_id || number !== current.season_number) {
        await this.#assertShowAndNumber(db, showId, number, id);
      }
      const updated = await this.seasons.update(id, data, db);
      await this.writeAudit(db, 'UPDATE', 'season', id, data);
      return updated;
    });
    this.emit(CatalogEvents.UPDATED, 'season', id, data);
    return season;
  }

  async remove(rawId) {
    const id = parseId(rawId);
    await this.transactional('season.delete', async (db) => {
      const ok = await this.seasons.softDelete(id, this.actor, db);
      if (!ok) throw new NotFoundError('Temporada', id);
      await this.writeAudit(db, 'DELETE', 'season', id, { type: 'soft' });
    });
    this.emit(CatalogEvents.DELETED, 'season', id, { type: 'soft' });
    return { id, deleted: true, type: 'logical' };
  }
}
