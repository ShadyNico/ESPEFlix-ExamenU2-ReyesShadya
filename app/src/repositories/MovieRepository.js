import { buildInsert, buildSet, likePattern } from './sql.js';

const COLUMNS = ['title', 'original_title', 'locale', 'release_date', 'runtime', 'available_globally'];
const SELECT = `m.id, m.title, m.original_title, m.locale, m.release_date, m.runtime,
                m.available_globally, m.created_date, m.modified_date`;

/**
 * Acceso a datos de la tabla movie (SRP: solo persistencia, sin reglas de negocio).
 * Los métodos de escritura reciben el cliente de la transacción en curso.
 */
export class MovieRepository {
  constructor(pool) {
    this.pool = pool;
  }

  async search({ search, size, offset }) {
    const params = [];
    let where = 'm.deleted_date IS NULL';
    if (search) {
      params.push(likePattern(search));
      where += ` AND (m.title ILIKE $${params.length} OR m.original_title ILIKE $${params.length})`;
    }
    const total = await this.pool.query(`SELECT count(*)::int AS n FROM movie m WHERE ${where}`, params);
    params.push(size, offset);
    const { rows } = await this.pool.query(
      `SELECT ${SELECT},
              (SELECT COALESCE(sum(v.hours_viewed),0)::bigint FROM view_summary v WHERE v.movie_id = m.id) AS hours_viewed
         FROM movie m
        WHERE ${where}
        ORDER BY m.release_date DESC NULLS LAST, m.id DESC
        LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    return { items: rows, total: total.rows[0].n };
  }

  async findById(id, db = this.pool) {
    const { rows } = await db.query(`SELECT ${SELECT} FROM movie m WHERE m.id = $1 AND m.deleted_date IS NULL`, [id]);
    return rows[0] ?? null;
  }

  async viewStats(id) {
    const { rows } = await this.pool.query(
      `SELECT COALESCE(sum(hours_viewed),0)::bigint AS hours_viewed,
              COALESCE(sum(views),0)::bigint       AS views,
              min(view_rank) FILTER (WHERE duration = 'WEEKLY') AS best_weekly_rank,
              max(cumulative_weeks_in_top10)       AS weeks_in_top10,
              count(*)::int                        AS periods
         FROM view_summary WHERE movie_id = $1`,
      [id],
    );
    return rows[0];
  }

  async create(data, db) {
    const ins = buildInsert(data, COLUMNS);
    const { rows } = await db.query(
      `INSERT INTO movie (${ins.columns}, created_date, modified_date)
       VALUES (${ins.params}, now(), now())
       RETURNING id, title, original_title, locale, release_date, runtime, available_globally, created_date, modified_date`,
      ins.values,
    );
    return rows[0];
  }

  async update(id, data, db) {
    const set = buildSet(data, COLUMNS);
    const { rows } = await db.query(
      `UPDATE movie SET ${set.clause}, modified_date = now()
        WHERE id = $${set.next} AND deleted_date IS NULL
        RETURNING id, title, original_title, locale, release_date, runtime, available_globally, created_date, modified_date`,
      [...set.values, id],
    );
    return rows[0] ?? null;
  }

  /** Eliminación lógica: conserva view_summary y la integridad referencial. */
  async softDelete(id, actor, db) {
    const { rowCount } = await db.query(
      `UPDATE movie SET deleted_date = now(), deleted_by = $2, modified_date = now()
        WHERE id = $1 AND deleted_date IS NULL`,
      [id, actor],
    );
    return rowCount === 1;
  }
}
