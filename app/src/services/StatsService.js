/** Estadísticas y destacados (solo lectura) con caché invalidada por el StatsCacheObserver. */
export class StatsService {
  constructor({ stats, cache }) {
    this.stats = stats;
    this.cache = cache;
  }

  home() {
    return this.cache.getOrLoad('home', async () => {
      const [overview, weeklyTop, topMovies, topShows] = await Promise.all([
        this.stats.overview(),
        this.stats.weeklyTop(),
        this.stats.mostViewedMovies(15),
        this.stats.mostViewedShows(15),
      ]);
      return { overview, weeklyTop, topMovies, topShows };
    });
  }

  async weekly(endDate) {
    if (endDate && !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) endDate = undefined;
    return this.cache.getOrLoad(`weekly:${endDate ?? 'last'}`, async () => ({
      weeks: await this.stats.weeks(26),
      items: await this.stats.weeklyTop(endDate),
    }));
  }

  dashboard() {
    return this.cache.getOrLoad('dashboard', async () => ({
      overview: await this.stats.overview(),
      byLocale: await this.stats.hoursByLocale(8),
      topMovies: await this.stats.mostViewedMovies(10),
      topShows: await this.stats.mostViewedShows(10),
    }));
  }
}
