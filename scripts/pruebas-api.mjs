// Pruebas funcionales automatizadas de la API ESPEFlix.
// Se ejecutan dentro del navegador con la sesión real (Auth0) del perfil de pruebas: el JWT se
// obtiene de /auth/token igual que la interfaz. Genera un reporte HTML/JSON y capturas.
// Uso: node scripts/pruebas-api.mjs <carpeta_salida>
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] ?? path.join(here, 'capturas');
const ctx = await chromium.launchPersistentContext(path.join(here, '.pw-profile'), {
  channel: 'msedge',
  headless: true,
  viewport: { width: 1440, height: 900 },
});
const page = ctx.pages()[0] ?? (await ctx.newPage());
await page.goto('http://localhost:3000/');

const results = await page.evaluate(async () => {
  const tk = await fetch('/auth/token', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).then((r) => r.json());
  const token = tk.access_token;
  const stamp = Date.now().toString().slice(-6);
  const rows = [];
  const call = async (method, url, { body, auth = true, headers = {}, raw } = {}) => {
    const h = { ...headers };
    if (auth) h.authorization = `Bearer ${typeof auth === 'string' ? auth : token}`;
    if (body !== undefined || raw) h['content-type'] = 'application/json';
    const t0 = performance.now();
    const res = await fetch(url, { method, headers: h, body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined) });
    const ms = Math.round(performance.now() - t0);
    const json = await res.json().catch(() => null);
    return { status: res.status, json, ms, requestId: res.headers.get('x-request-id') };
  };
  const test = async (id, area, desc, expected, fn) => {
    try {
      const r = await fn();
      const ok = r.status === expected && (r.check === undefined || r.check === true);
      rows.push({ id, area, desc, expected, status: r.status, ok, ms: r.ms, note: r.note ?? '', requestId: r.requestId });
      return r;
    } catch (e) {
      rows.push({ id, area, desc, expected, status: 'EXC', ok: false, note: e.message });
      return {};
    }
  };
  const count = async (url) => (await call('GET', url)).json?.total;

  await test('T01', 'Plataforma', 'GET /api/health (público)', 200, () => call('GET', '/api/health', { auth: false }));
  await test('T02', 'Autenticación', 'GET /api/movies sin Authorization', 401, () => call('GET', '/api/movies', { auth: false }));
  await test('T03', 'Autenticación', 'GET /api/movies con JWT de firma alterada', 401, () => call('GET', '/api/movies', { auth: token.slice(0, -3) + 'xyz' }));
  await test('T04', 'Autenticación', 'GET /api/movies con token mal formado', 401, () => call('GET', '/api/movies', { auth: 'abc.def' }));
  await test('T05', 'Catálogo', 'GET /api/home (portada + view_summary)', 200, async () => {
    const r = await call('GET', '/api/home');
    return { ...r, note: `${r.json?.weeklyTop?.length} registros top semanal` };
  });
  await test('T06', 'Catálogo', 'GET /api/movies?q=love (búsqueda por título)', 200, async () => {
    const r = await call('GET', '/api/movies?q=love&size=5');
    return { ...r, note: `${r.json?.total} coincidencias` };
  });

  // ---- CRUD 1 películas
  let movieId;
  await test('T07', 'CRUD Películas', 'POST /api/movies (registrar)', 201, async () => {
    const r = await call('POST', '/api/movies', { body: { title: `API Película ${stamp}`, runtime: 101, locale: 'es', release_date: '2025-05-05', available_globally: true } });
    movieId = r.json?.id;
    return { ...r, note: `id ${movieId}` };
  });
  await test('T08', 'CRUD Películas', 'GET /api/movies/:id (persistencia)', 200, async () => {
    const r = await call('GET', `/api/movies/${movieId}`);
    return { ...r, check: r.json?.title === `API Película ${stamp}`, note: r.json?.title };
  });
  await test('T09', 'CRUD Películas', 'PUT /api/movies/:id (modificar)', 200, async () => {
    const r = await call('PUT', `/api/movies/${movieId}`, { body: { runtime: 130 } });
    return { ...r, check: r.json?.runtime === 130, note: `runtime=${r.json?.runtime}` };
  });
  await test('T10', 'Validación', 'POST /api/movies con datos inválidos', 400, async () => {
    const r = await call('POST', '/api/movies', { body: { title: '', runtime: 'x' } });
    return { ...r, note: JSON.stringify(r.json?.error?.details?.fields) };
  });
  await test('T11', 'Recurso inexistente', 'GET /api/movies/999999999', 404, () => call('GET', '/api/movies/999999999'));
  await test('T12', 'CRUD Películas', 'DELETE /api/movies/:id (eliminación lógica)', 200, () => call('DELETE', `/api/movies/${movieId}`));
  await test('T13', 'CRUD Películas', 'GET /api/movies/:id tras eliminar', 404, () => call('GET', `/api/movies/${movieId}`));

  // ---- CRUD 2 series
  let showId;
  const showTitle = `API Serie ${stamp}`;
  await test('T14', 'CRUD Series', 'POST /api/tv-shows (registrar)', 201, async () => {
    const r = await call('POST', '/api/tv-shows', { body: { title: showTitle, locale: 'es', release_date: '2025-02-02' } });
    showId = r.json?.id;
    return { ...r, note: `id ${showId}` };
  });
  await test('T15', 'Conflicto', 'POST /api/tv-shows con título repetido', 409, () => call('POST', '/api/tv-shows', { body: { title: showTitle } }));
  await test('T16', 'CRUD Series', 'PUT /api/tv-shows/:id (modificar)', 200, async () => {
    const r = await call('PUT', `/api/tv-shows/${showId}`, { body: { original_title: 'Original API' } });
    return { ...r, check: r.json?.original_title === 'Original API' };
  });

  // ---- CRUD 3 temporadas
  let seasonId;
  await test('T17', 'CRUD Temporadas', 'POST /api/seasons (asociada a la serie)', 201, async () => {
    const r = await call('POST', '/api/seasons', { body: { tv_show_id: showId, title: `${showTitle}: T1`, season_number: 1, runtime: 300 } });
    seasonId = r.json?.id;
    return { ...r, note: `id ${seasonId}` };
  });
  await test('T18', 'Conflicto', 'POST /api/seasons con número repetido', 409, () =>
    call('POST', '/api/seasons', { body: { tv_show_id: showId, title: 'X', season_number: 1 } }));
  await test('T19', 'Integridad', 'POST /api/seasons con serie inexistente', 409, () =>
    call('POST', '/api/seasons', { body: { tv_show_id: 999999999, title: 'Huérfana', season_number: 1 } }));
  await test('T20', 'CRUD Temporadas', 'PUT /api/seasons/:id (modificar)', 200, async () => {
    const r = await call('PUT', `/api/seasons/${seasonId}`, { body: { runtime: 333 } });
    return { ...r, check: r.json?.runtime === 333 };
  });
  await test('T21', 'CRUD Temporadas', 'GET /api/tv-shows/:id/seasons', 200, async () => {
    const r = await call('GET', `/api/tv-shows/${showId}/seasons`);
    return { ...r, check: r.json?.length === 1, note: `${r.json?.length} temporada(s)` };
  });
  await test('T22', 'CRUD Series', 'DELETE /api/tv-shows/:id (cascada lógica)', 200, async () => {
    const r = await call('DELETE', `/api/tv-shows/${showId}`);
    return { ...r, check: r.json?.seasonsRemoved === 1, note: `seasonsRemoved=${r.json?.seasonsRemoved}` };
  });
  await test('T23', 'Integridad', 'GET /api/seasons/:id de la serie eliminada', 404, () => call('GET', `/api/seasons/${seasonId}`));

  // ---- Transacciones
  const txOk = `API TX ${stamp}`;
  await test('T24', 'Transacción ACID', 'POST /api/tv-shows/with-seasons (COMMIT)', 201, async () => {
    const r = await call('POST', '/api/tv-shows/with-seasons', {
      body: { show: { title: txOk }, seasons: [{ title: `${txOk}: T1`, season_number: 1 }, { title: `${txOk}: T2`, season_number: 2 }] },
    });
    return { ...r, note: `serie ${r.json?.id} + ${r.json?.seasons?.length} temporadas` };
  });
  const txFail = `API TX FALLO ${stamp}`;
  await test('T25', 'Transacción ACID', 'with-seasons con fallo simulado (ROLLBACK)', 500, async () => {
    const r = await call('POST', '/api/tv-shows/with-seasons', {
      headers: { 'x-simulate-failure': 'true' },
      body: { show: { title: txFail }, seasons: [{ title: 'T1', season_number: 1 }, { title: 'T2', season_number: 2 }] },
    });
    const left = await count(`/api/tv-shows?q=${encodeURIComponent(txFail)}`);
    return { ...r, check: left === 0, note: `series persistidas tras ROLLBACK: ${left}` };
  });
  const txDup = `API TX DUP ${stamp}`;
  await test('T26', 'Transacción ACID', 'with-seasons con temporada repetida (ROLLBACK)', 409, async () => {
    const r = await call('POST', '/api/tv-shows/with-seasons', {
      body: { show: { title: txDup }, seasons: [{ title: 'T1', season_number: 1 }, { title: 'T1 bis', season_number: 1 }] },
    });
    const left = await count(`/api/tv-shows?q=${encodeURIComponent(txDup)}`);
    return { ...r, check: left === 0, note: `series persistidas tras ROLLBACK: ${left}` };
  });

  // ---- Errores generales
  await test('T27', 'Validación', 'POST /api/movies con JSON mal formado', 400, () => call('POST', '/api/movies', { raw: '{"title": ' }));
  await test('T28', 'Recurso inexistente', 'GET /api/no-existe', 404, () => call('GET', '/api/no-existe'));
  await test('T29', 'Fallo interno', 'GET /api/admin/diagnostics/fail (excepción)', 500, async () => {
    const r = await call('GET', '/api/admin/diagnostics/fail');
    const leaked = JSON.stringify(r.json).includes('postgres://');
    return { ...r, check: !leaked, note: leaked ? 'expone datos internos' : 'respuesta genérica, sin datos internos' };
  });
  await test('T30', 'Autorización', 'GET /api/admin/users (ADMIN)', 200, async () => {
    const r = await call('GET', '/api/admin/users');
    return { ...r, note: `${r.json?.length} usuario(s)` };
  });
  return { rows, stamp, txOk, txFail, txDup };
});

fs.writeFileSync(path.join(out, 'resultados_pruebas_api.json'), JSON.stringify(results, null, 2));
const passed = results.rows.filter((r) => r.ok).length;
const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
const html = `<!doctype html><html><head><meta charset="utf-8"><style>
body{font-family:Segoe UI,Arial;background:#fff;color:#111;margin:24px}h1{font-size:20px;margin:0 0 4px}p{margin:0 0 14px;color:#555}
table{border-collapse:collapse;width:100%;font-size:13px}th,td{border:1px solid #ccc;padding:5px 8px;text-align:left}th{background:#1f3864;color:#fff}
.ok{color:#0a7a2f;font-weight:700}.ko{color:#b00020;font-weight:700}td.m{font-family:Consolas;font-size:11px;color:#555}</style></head><body>
<h1>ESPEFlix · Pruebas funcionales automatizadas de la API</h1>
<p>Ejecutadas ${new Date().toLocaleString('es-EC')} con el JWT real de la sesión Auth0 (rol ADMIN). Resultado: <b>${passed} de ${results.rows.length} casos aprobados</b>.</p>
<table><tr><th>ID</th><th>Área</th><th>Caso</th><th>Esperado</th><th>Obtenido</th><th>ms</th><th>Resultado</th><th>Observación</th></tr>
${results.rows.map((r) => `<tr><td>${r.id}</td><td>${esc(r.area)}</td><td>${esc(r.desc)}</td><td>${r.expected}</td><td>${r.status}</td><td>${r.ms ?? ''}</td><td class="${r.ok ? 'ok' : 'ko'}">${r.ok ? 'APROBADO' : 'FALLIDO'}</td><td class="m">${esc(r.note)}</td></tr>`).join('')}
</table></body></html>`;
const reportPath = path.join(out, 'reporte_pruebas_api.html');
fs.writeFileSync(reportPath, html);
await page.goto('file:///' + reportPath.replace(/\\/g, '/'));
await page.setViewportSize({ width: 1400, height: 400 });
await page.screenshot({ path: path.join(out, '60_pruebas_api_reporte.png'), fullPage: true });
console.log(`APROBADOS ${passed}/${results.rows.length}`);
for (const r of results.rows.filter((x) => !x.ok)) console.log('FALLO', JSON.stringify(r));
console.log(JSON.stringify({ stamp: results.stamp, txOk: results.txOk, txFail: results.txFail }));
await ctx.close();
