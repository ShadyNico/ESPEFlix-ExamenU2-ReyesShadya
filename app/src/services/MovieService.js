import { BaseCatalogService } from './BaseCatalogService.js';
import { CatalogEvents } from '../events/EventBus.js';
import { NotFoundError } from '../domain/errors.js';
import { parseId, parsePaging, validateMovie } from '../domain/validators.js';

/** CRUD 1 - Películas (movie). */
export class MovieService extends BaseCatalogService {
  constructor({ movies, ...deps }) {
    super(deps);
    this.movies = movies;
  }

  list(query) {
    return this.movies.search(parsePaging(query));
  }

  async get(rawId) {
    const id = parseId(rawId);
    const movie = await this.movies.findById(id);
    if (!movie) throw new NotFoundError('Película', id);
    return { ...movie, stats: await this.movies.viewStats(id) };
  }

  async create(input) {
    const data = validateMovie(input);
    const movie = await this.transactional('movie.create', async (db) => {
      const created = await this.movies.create(data, db);
      await this.writeAudit(db, 'CREATE', 'movie', created.id, data);
      return created;
    });
    this.emit(CatalogEvents.CREATED, 'movie', movie.id, data);
    return movie;
  }

  async update(rawId, input) {
    const id = parseId(rawId);
    const data = validateMovie(input, { partial: true });
    const movie = await this.transactional('movie.update', async (db) => {
      const updated = await this.movies.update(id, data, db);
      if (!updated) throw new NotFoundError('Película', id);
      await this.writeAudit(db, 'UPDATE', 'movie', id, data);
      return updated;
    });
    this.emit(CatalogEvents.UPDATED, 'movie', id, data);
    return movie;
  }

  /** Eliminación lógica: la película deja de mostrarse, su historial en view_summary se conserva. */
  async remove(rawId) {
    const id = parseId(rawId);
    await this.transactional('movie.delete', async (db) => {
      const ok = await this.movies.softDelete(id, this.actor, db);
      if (!ok) throw new NotFoundError('Película', id);
      await this.writeAudit(db, 'DELETE', 'movie', id, { type: 'soft' });
    });
    this.emit(CatalogEvents.DELETED, 'movie', id, { type: 'soft' });
    return { id, deleted: true, type: 'logical' };
  }
}
