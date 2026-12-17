import { buildInsert, buildSet, likePattern } from './sql.js';

const COLUMNS = ['title', 'original_title', 'release_date', 'runtime', 'season_number', 'tv_show_id'];
const RETURNING = `id, tv_show_id, season_number, title, original_title, release_date, runtime, created_date, modified_date`;

/** Acceso a datos de la tabla season. */
export class SeasonRepository {
  constructor(pool) {
    this.pool = pool;
  }

  async search({ search, size, offset, tvShowId }) {
    const params = [];
    let where = 'se.deleted_date IS NULL AND s.deleted_date IS NULL';
    if (tvShowId) {
      params.push(tvShowId);
      where += ` AND se.tv_show_id = $${params.length}`;
    }
    if (search) {
      params.push(likePattern(search));
      where += ` AND (se.title ILIKE $${params.length} OR s.title ILIKE $${params.length})`;
    }
    const total = await this.pool.query(
      `SELECT count(*)::int AS n FROM season se JOIN tv_show s ON s.id = se.tv_show_id WHERE ${where}`,
      params,
    );
    params.push(size, offset);
    const { rows } = await this.pool.query(
      `SELECT se.id, se.tv_show_id, s.title AS tv_show_title, se.season_number, se.title, se.original_title,
              se.release_date, se.runtime, se.created_date, se.modified_date
         FROM season se JOIN tv_show s ON s.id = se.tv_show_id
        WHERE ${where}
        ORDER BY se.id DESC
        LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    return { items: rows, total: total.rows[0].n };
  }

  async listByShow(tvShowId) {
    const { rows } = await this.pool.query(
      `SELECT se.${RETURNING.split(', ').join(', se.')},
              (SELECT COALESCE(sum(v.hours_viewed),0)::bigint FROM view_summary v WHERE v.season_id = se.id) AS hours_viewed
         FROM season se
        WHERE se.tv_show_id = $1 AND se.deleted_date IS NULL
        ORDER BY se.season_number NULLS LAST, se.release_date NULLS LAST, se.id`,
      [tvShowId],
    );
    return rows;
  }

  async findById(id, db = this.pool) {
    const { rows } = await db.query(
      `SELECT se.${RETURNING.split(', ').join(', se.')}, s.title AS tv_show_title
         FROM season se JOIN tv_show s ON s.id = se.tv_show_id
        WHERE se.id = $1 AND se.deleted_date IS NULL`,
      [id],
    );
    return rows[0] ?? null;
  }

  /** ¿Existe otra temporada activa con el mismo número en la serie? */
  async numberTaken(tvShowId, seasonNumber, excludeId, db = this.pool) {
    if (seasonNumber === null || seasonNumber === undefined) return false;
    const { rows } = await db.query(
      `SELECT 1 FROM season
        WHERE tv_show_id = $1 AND season_number = $2 AND deleted_date IS NULL AND ($3::bigint IS NULL OR id <> $3)
        LIMIT 1`,
      [tvShowId, seasonNumber, excludeId ?? null],
    );
    return rows.length > 0;
  }

  async create(data, db) {
    const ins = buildInsert(data, COLUMNS);
    const { rows } = await db.query(
      `INSERT INTO season (${ins.columns}, created_date, modified_date)
       VALUES (${ins.params}, now(), now()) RETURNING ${RETURNING}`,
      ins.values,
    );
    return rows[0];
  }

  async update(id, data, db) {
    const set = buildSet(data, COLUMNS);
    const { rows } = await db.query(
      `UPDATE season SET ${set.clause}, modified_date = now()
        WHERE id = $${set.next} AND deleted_date IS NULL RETURNING ${RETURNING}`,
      [...set.values, id],
    );
    return rows[0] ?? null;
  }

  async softDelete(id, actor, db) {
    const { rowCount } = await db.query(
      `UPDATE season SET deleted_date = now(), deleted_by = $2, modified_date = now()
        WHERE id = $1 AND deleted_date IS NULL`,
      [id, actor],
    );
    return rowCount === 1;
  }

  /** Cascada lógica: elimina todas las temporadas activas de una serie. */
  async softDeleteByShow(tvShowId, actor, db) {
    const { rowCount } = await db.query(
      `UPDATE season SET deleted_date = now(), deleted_by = $2, modified_date = now()
        WHERE tv_show_id = $1 AND deleted_date IS NULL`,
      [tvShowId, actor],
    );
    return rowCount;
  }
}
