// Toma capturas de evidencia de ESPEFlix reutilizando la sesión del perfil de pruebas.
// Uso: node scripts/capturas.mjs <fase> <carpeta>   (fase: viewer | admin | grafana)
import { chromium } from 'playwright-core';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const [phase = 'viewer', out = path.join(here, 'capturas')] = process.argv.slice(2);
const BASE = 'http://localhost:3000';
const ctx = await chromium.launchPersistentContext(path.join(here, '.pw-profile'), {
  channel: 'msedge',
  headless: true,
  viewport: { width: 1440, height: 860 },
  locale: 'es-EC',
  timezoneId: 'America/Guayaquil',
});
const page = ctx.pages()[0] ?? (await ctx.newPage());
page.on('dialog', (d) => d.accept());
const wait = (ms) => page.waitForTimeout(ms);
const shot = async (name, opts = {}) => {
  await page.screenshot({ path: path.join(out, `${name}.png`), ...opts });
  console.log('captura', name);
};
const go = async (hash, ms = 1800) => {
  await page.goto(`${BASE}/${hash}`);
  await wait(ms);
};
const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, '');

async function fillForm(values) {
  for (const [name, v] of Object.entries(values)) {
    const el = page.locator(`#crud-form [name="${name}"]`);
    if (typeof v === 'boolean') await el.setChecked(v);
    else await el.fill(String(v));
  }
}
const submit = async () => {
  await page.click('#crud-form button[type=submit]');
  await wait(1500);
};

if (phase === 'viewer') {
  await go('#/', 2500);
  await shot('13_home_portada');
  await page.mouse.wheel(0, 700);
  await wait(800);
  await shot('14_home_destacados');
  await go('#/peliculas');
  await shot('15_listado_peliculas');
  await go('#/series');
  await shot('16_listado_series');
  await page.fill('#search-input', 'Stranger');
  await page.press('#search-input', 'Enter');
  await wait(2000);
  await shot('17_busqueda_titulo');
  await page.click('.card[data-open="show"][title="Stranger Things"]');
  await wait(1800);
  await shot('18_detalle_serie_temporadas');
  await page.keyboard.press('Escape');
  await page.click('.card[data-open="movie"] >> nth=0');
  await wait(1800);
  await shot('19_detalle_pelicula');
  await page.keyboard.press('Escape');
  await go('#/estadisticas', 3000);
  await shot('20_estadisticas_view_summary');
  await go('#/seguridad', 2000);
  await page.click('#run-all');
  await wait(20000);
  await shot('21_seguridad_jwt_viewer', { fullPage: true });
  // Intento de CRUD con rol VIEWER -> 403
  await go('#/admin?tab=movies', 2000);
  await fillForm({ title: 'Intento sin permiso', runtime: 90, locale: 'es' });
  await submit();
  await shot('22_crud_viewer_403');
}

if (phase === 'admin') {
  const movieTitle = `ESPEFlix Prueba ${stamp}`;
  await go('#/', 2500);
  await shot('30_home_admin');

  // ---------- CRUD 1: películas
  await go('#/admin?tab=movies', 2000);
  await fillForm({ title: '', runtime: -5, locale: 'español', release_date: '2025-01-01' });
  await submit();
  await shot('31_movie_validacion_400');
  await fillForm({ title: movieTitle, original_title: 'Película de prueba', runtime: 112, locale: 'es', release_date: '2025-11-20', available_globally: true });
  await submit();
  await shot('32_movie_creada');
  await page.click('[data-edit] >> nth=0');
  await wait(1200);
  await fillForm({ title: `${movieTitle} (editada)`, runtime: 125 });
  await shot('33_movie_formulario_edicion');
  await submit();
  await shot('34_movie_editada');
  await page.click('#crud-list [data-open], #crud-list td >> nth=1').catch(() => {});
  await page.click('[data-del] >> nth=0');
  await wait(1500);
  await shot('35_movie_eliminada');

  // ---------- CRUD 2: series
  const showTitle = `Serie Prueba ${stamp}`;
  await go('#/admin?tab=shows', 2000);
  await fillForm({ title: showTitle, original_title: 'Serie de prueba', locale: 'es', release_date: '2025-06-01', available_globally: true });
  await submit();
  await shot('40_show_creada');
  await fillForm({ title: showTitle, locale: 'es' });
  await submit();
  await shot('41_show_titulo_duplicado_409');
  await page.click('#crud-form #crud-cancel').catch(() => {});
  await page.click('[data-edit] >> nth=0');
  await wait(1200);
  await fillForm({ original_title: 'Serie de prueba (editada)', release_date: '2025-07-15' });
  await submit();
  await shot('42_show_editada');
  const showId = await page.evaluate(() => document.querySelector('[data-edit]')?.dataset.edit);
  console.log('SHOW_ID', showId);

  // ---------- CRUD 3: temporadas (asociadas a la serie anterior)
  await go(`#/admin?tab=seasons&show=${showId}`, 2000);
  await fillForm({ tv_show_id: showId, title: `${showTitle}: Temporada 1`, season_number: 1, runtime: 480, release_date: '2025-06-01' });
  await submit();
  await fillForm({ tv_show_id: showId, title: `${showTitle}: Temporada 2`, season_number: 2, runtime: 500, release_date: '2026-06-01' });
  await submit();
  await shot('43_seasons_creadas');
  await fillForm({ tv_show_id: showId, title: `${showTitle}: Temporada 2 repetida`, season_number: 2, runtime: 300 });
  await submit();
  await shot('44_season_numero_repetido_409');
  await fillForm({ tv_show_id: 99999999, title: 'Temporada huérfana', season_number: 1 });
  await submit();
  await shot('45_season_serie_inexistente_409');
  await page.click('[data-edit] >> nth=0');
  await wait(1200);
  await fillForm({ runtime: 520, title: `${showTitle}: Temporada 2 (editada)` });
  await submit();
  await shot('46_season_editada');
  await page.click('[data-del] >> nth=0');
  await wait(1500);
  await shot('47_season_eliminada');
  // detalle de la serie con su temporada restante
  await go('#/series');
  await page.fill('#list-search input', showTitle);
  await page.click('#list-search button');
  await wait(1500);
  await page.click('.card[data-open="show"] >> nth=0');
  await wait(1500);
  await shot('48_serie_detalle_con_temporadas');
  await page.keyboard.press('Escape');
  // eliminar serie -> cascada lógica de temporadas
  await go('#/admin?tab=shows', 1500);
  await page.fill('#crud-search input', showTitle);
  await page.click('#crud-search button');
  await wait(1200);
  await page.click('[data-del] >> nth=0');
  await wait(1500);
  await shot('49_show_eliminada_cascada');

}

if (phase === 'admin' || phase === 'tx') {
  // ---------- Transacción ACID
  const txTitle = `Serie TX ${stamp}`;
  const fillTx = async (title, rows) => {
    await go('#/', 1200);
    await go('#/admin?tab=tx', 1500);
    await page.fill('#tx-form [name=title]', title);
    await page.fill('#tx-form [name=release_date]', '2026-01-10');
    for (let i = 1; i < rows.length; i++) await page.click('#add-season');
    const srows = page.locator('#srows .srow');
    for (const [i, r] of rows.entries()) {
      await srows.nth(i).locator('[name=n]').fill(String(r.n));
      await srows.nth(i).locator('[name=t]').fill(r.t);
      await srows.nth(i).locator('[name=r]').fill(String(r.r));
    }
  };
  await fillTx(txTitle, [{ n: 1, t: `${txTitle}: Temporada 1`, r: 400 }, { n: 2, t: `${txTitle}: Temporada 2`, r: 420 }]);
  await page.click('#tx-form button.btn-red');
  await wait(2000);
  await shot('50_tx_commit');
  await fillTx(`Serie TX Fallida ${stamp}`, [{ n: 1, t: 'Temporada 1', r: 400 }, { n: 2, t: 'Temporada 2', r: 420 }]);
  await page.check('#tx-form [name=simulate]');
  await page.click('#tx-form button.btn-red');
  await wait(2000);
  await shot('51_tx_rollback_fallo_simulado');
  await fillTx(`Serie TX Duplicada ${stamp}`, [{ n: 1, t: 'Temporada 1', r: 400 }, { n: 1, t: 'Temporada 1 otra vez', r: 420 }]);
  await page.click('#tx-form button.btn-red');
  await wait(2000);
  await shot('52_tx_rollback_temporada_repetida');

  // ---------- usuarios y auditoría
  await go('#/admin?tab=users', 2000);
  await shot('53_admin_usuarios_roles');
  await go('#/admin?tab=audit', 2000);
  await shot('54_admin_auditoria');
  await go('#/seguridad', 2000);
  await page.click('#run-all');
  await wait(20000);
  await shot('55_seguridad_jwt_admin', { fullPage: true });
  console.log('TX_TITLE', txTitle);
}

await ctx.close();
