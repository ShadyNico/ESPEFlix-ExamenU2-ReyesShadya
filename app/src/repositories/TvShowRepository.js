import { buildInsert, buildSet, likePattern } from './sql.js';

const COLUMNS = ['title', 'original_title', 'locale', 'release_date', 'available_globally'];
const RETURNING = 'id, title, original_title, locale, release_date, available_globally, created_date, modified_date';

/** Acceso a datos de la tabla tv_show. */
export class TvShowRepository {
  constructor(pool) {
    this.pool = pool;
  }

  async search({ search, size, offset }) {
    const params = [];
    let where = 's.deleted_date IS NULL';
    if (search) {
      params.push(likePattern(search));
      where += ` AND (s.title ILIKE $${params.length} OR s.original_title ILIKE $${params.length})`;
    }
    const total = await this.pool.query(`SELECT count(*)::int AS n FROM tv_show s WHERE ${where}`, params);
    params.push(size, offset);
    const { rows } = await this.pool.query(
      `SELECT s.id, s.title, s.original_title, s.locale, s.release_date, s.available_globally,
              s.created_date, s.modified_date,
              (SELECT count(*)::int FROM season x WHERE x.tv_show_id = s.id AND x.deleted_date IS NULL) AS seasons
         FROM tv_show s
        WHERE ${where}
        ORDER BY s.release_date DESC NULLS LAST, s.id DESC
        LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    return { items: rows, total: total.rows[0].n };
  }

  async findById(id, db = this.pool) {
    const { rows } = await db.query(`SELECT ${RETURNING} FROM tv_show WHERE id = $1 AND deleted_date IS NULL`, [id]);
    return rows[0] ?? null;
  }

  /** Bloquea la fila de la serie (FOR UPDATE) para operaciones concurrentes sobre sus temporadas. */
  async lockById(id, db) {
    const { rows } = await db.query(`SELECT id FROM tv_show WHERE id = $1 AND deleted_date IS NULL FOR UPDATE`, [id]);
    return rows[0] ?? null;
  }

  async viewStats(id) {
    const { rows } = await this.pool.query(
      `SELECT COALESCE(sum(v.hours_viewed),0)::bigint AS hours_viewed,
              COALESCE(sum(v.views),0)::bigint       AS views,
              min(v.view_rank) FILTER (WHERE v.duration = 'WEEKLY') AS best_weekly_rank
         FROM view_summary v JOIN season se ON se.id = v.season_id
        WHERE se.tv_show_id = $1`,
      [id],
    );
    return rows[0];
  }

  async create(data, db) {
    const ins = buildInsert(data, COLUMNS);
    const { rows } = await db.query(
      `INSERT INTO tv_show (${ins.columns}, created_date, modified_date)
       VALUES (${ins.params}, now(), now()) RETURNING ${RETURNING}`,
      ins.values,
    );
    return rows[0];
  }

  async update(id, data, db) {
    const set = buildSet(data, COLUMNS);
    const { rows } = await db.query(
      `UPDATE tv_show SET ${set.clause}, modified_date = now()
        WHERE id = $${set.next} AND deleted_date IS NULL RETURNING ${RETURNING}`,
      [...set.values, id],
    );
    return rows[0] ?? null;
  }

  async softDelete(id, actor, db) {
    const { rowCount } = await db.query(
      `UPDATE tv_show SET deleted_date = now(), deleted_by = $2, modified_date = now()
        WHERE id = $1 AND deleted_date IS NULL`,
      [id, actor],
    );
    return rowCount === 1;
  }
}
