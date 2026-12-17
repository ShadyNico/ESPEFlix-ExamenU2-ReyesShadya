/** Consultas de estadísticas y contenidos destacados a partir de view_summary. */
export class StatsRepository {
  constructor(pool) {
    this.pool = pool;
  }

  async overview() {
    const { rows } = await this.pool.query(`
      SELECT (SELECT count(*) FROM movie   WHERE deleted_date IS NULL)::int AS movies,
             (SELECT count(*) FROM tv_show WHERE deleted_date IS NULL)::int AS tv_shows,
             (SELECT count(*) FROM season  WHERE deleted_date IS NULL)::int AS seasons,
             (SELECT count(*) FROM view_summary)::int                       AS view_summaries,
             (SELECT COALESCE(sum(hours_viewed),0) FROM view_summary WHERE duration = 'SEMI_ANNUALLY')::bigint AS total_hours,
             (SELECT max(end_date) FROM view_summary WHERE duration = 'WEEKLY') AS last_week`);
    return rows[0];
  }

  async weeks(limit = 12) {
    const { rows } = await this.pool.query(
      `SELECT DISTINCT start_date, end_date FROM view_summary WHERE duration = 'WEEKLY'
        ORDER BY end_date DESC LIMIT $1`,
      [limit],
    );
    return rows;
  }

  /** Top 10 semanal (películas y temporadas) de la semana indicada o de la más reciente. */
  async weeklyTop(endDate) {
    const { rows } = await this.pool.query(
      `WITH w AS (SELECT COALESCE($1::date, (SELECT max(end_date) FROM view_summary WHERE duration='WEEKLY')) AS d)
       SELECT v.view_rank, v.hours_viewed, v.views, v.cumulative_weeks_in_top10, v.start_date, v.end_date,
              'movie' AS kind, m.id, m.title, m.original_title, m.locale, m.runtime, NULL::text AS show_title, NULL::bigint AS tv_show_id
         FROM view_summary v JOIN movie m ON m.id = v.movie_id, w
        WHERE v.duration = 'WEEKLY' AND v.end_date = w.d AND m.deleted_date IS NULL
       UNION ALL
       SELECT v.view_rank, v.hours_viewed, v.views, v.cumulative_weeks_in_top10, v.start_date, v.end_date,
              'season', se.id, se.title, se.original_title, s.locale, se.runtime, s.title, s.id
         FROM view_summary v JOIN season se ON se.id = v.season_id JOIN tv_show s ON s.id = se.tv_show_id, w
        WHERE v.duration = 'WEEKLY' AND v.end_date = w.d AND se.deleted_date IS NULL AND s.deleted_date IS NULL
        ORDER BY kind, view_rank, hours_viewed DESC`,
      [endDate ?? null],
    );
    return rows;
  }

  /** Lo más visto del catálogo (reportes semestrales). */
  async mostViewedMovies(limit = 15) {
    const { rows } = await this.pool.query(
      `SELECT m.id, m.title, m.original_title, m.locale, m.release_date, m.runtime,
              sum(v.hours_viewed)::bigint AS hours_viewed, sum(v.views)::bigint AS views
         FROM view_summary v JOIN movie m ON m.id = v.movie_id
        WHERE v.duration = 'SEMI_ANNUALLY' AND m.deleted_date IS NULL
        GROUP BY m.id ORDER BY hours_viewed DESC LIMIT $1`,
      [limit],
    );
    return rows;
  }

  async mostViewedShows(limit = 15) {
    const { rows } = await this.pool.query(
      `SELECT s.id, s.title, s.original_title, s.locale, s.release_date,
              count(DISTINCT se.id)::int AS seasons,
              sum(v.hours_viewed)::bigint AS hours_viewed, sum(v.views)::bigint AS views
         FROM view_summary v JOIN season se ON se.id = v.season_id JOIN tv_show s ON s.id = se.tv_show_id
        WHERE v.duration = 'SEMI_ANNUALLY' AND s.deleted_date IS NULL AND se.deleted_date IS NULL
        GROUP BY s.id ORDER BY hours_viewed DESC LIMIT $1`,
      [limit],
    );
    return rows;
  }

  /** Horas vistas por idioma de origen (para la sección de estadísticas). */
  async hoursByLocale(limit = 8) {
    const { rows } = await this.pool.query(
      `SELECT COALESCE(m.locale, 'n/d') AS locale, sum(v.hours_viewed)::bigint AS hours_viewed
         FROM view_summary v JOIN movie m ON m.id = v.movie_id
        WHERE v.duration = 'SEMI_ANNUALLY'
        GROUP BY 1 ORDER BY 2 DESC LIMIT $1`,
      [limit],
    );
    return rows;
  }
}
