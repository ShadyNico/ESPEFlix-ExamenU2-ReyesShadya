// Capturas de Grafana + Loki: dashboard y consultas LogQL en Explore.
// Uso: node scripts/capturas-grafana.mjs <carpeta>   (lee GRAFANA_ADMIN_* de ../.env)
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] ?? path.join(here, 'capturas');
const env = Object.fromEntries(
  fs.readFileSync(path.join(here, '..', '.env'), 'utf8').split(/\r?\n/).filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
);
const GRAFANA = 'http://localhost:3001';
const LOKI = 'http://localhost:3100';

async function loki(query, limit = 50) {
  const u = new URL(`${LOKI}/loki/api/v1/query_range`);
  u.search = new URLSearchParams({ query, limit: String(limit), start: String((Date.now() - 6 * 3600_000) * 1e6) }).toString();
  const r = await fetch(u).then((x) => x.json());
  return r.data.result.flatMap((s) => s.values.map((v) => JSON.parse(v[1])));
}

// requestId de la transacción revertida por el fallo simulado y de un 403
const rollback = (await loki('{service="espeflix-api", category="tx"} | json | event="tx.rollback" | reason=~"Fallo simulado.*"'))[0];
const forbidden = (await loki('{service="espeflix-api", category="security"} | json | event="auth.forbidden"'))[0];
console.log('rollback requestId', rollback?.requestId, 'forbidden', forbidden?.requestId);

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, locale: 'es-EC', timezoneId: 'America/Guayaquil' });
await page.goto(`${GRAFANA}/login`);
await page.fill('input[name="user"]', env.GRAFANA_ADMIN_USER ?? 'admin');
await page.fill('input[name="password"]', env.GRAFANA_ADMIN_PASSWORD);
await page.click('button[type="submit"]');
await page.waitForURL(/\/(\?|$|a\/|d\/)/, { timeout: 20_000 }).catch(() => {});
await page.waitForTimeout(2000);
if (page.url().includes('change-password')) {
  await page.click('text=Skip').catch(() => {});
  await page.waitForTimeout(1500);
}

const shot = async (name, opts = {}) => {
  await page.screenshot({ path: path.join(out, `${name}.png`), ...opts });
  console.log('captura', name);
};

// 1) Dashboard completo
await page.goto(`${GRAFANA}/d/espeflix-logs/espeflix-observabilidad-loki?orgId=1&from=now-3h&to=now&var-requestId=${rollback?.requestId ?? ''}&kiosk`);
await page.waitForTimeout(7000);
await shot('70_grafana_dashboard', { fullPage: true });
if (process.argv[3] === 'dash') {
  await browser.close();
  process.exit(0);
}

// 2) Explore con consultas LogQL
const explore = async (name, expr, { from = 'now-3h', wait = 6000 } = {}) => {
  const panes = {
    a: {
      datasource: 'loki-espeflix',
      queries: [{ refId: 'A', expr, queryType: 'range', datasource: { type: 'loki', uid: 'loki-espeflix' }, editorMode: 'code' }],
      range: { from, to: 'now' },
    },
  };
  await page.goto(`${GRAFANA}/explore?schemaVersion=1&orgId=1&panes=${encodeURIComponent(JSON.stringify(panes))}`);
  await page.waitForTimeout(wait);
  await shot(name);
};

await explore('71_loki_todos_los_eventos', '{service="espeflix-api"} | json');
await explore('72_loki_errores_5xx', '{service="espeflix-api", category="error"} | json | event="error.unhandled"');
await explore(
  '73_loki_operacion_por_requestId',
  `{service="espeflix-api"} | json | requestId="${rollback?.requestId}" | line_format "{{.severity}} [{{.category}}] {{.event}} {{.operation}} {{.result}} {{.statusCode}} {{.durationMs}}ms {{.msg}}"`,
);
await explore('74_loki_inicios_de_sesion', '{service="espeflix-api", category="auth"} | json | event=~"auth.login.success|auth.login.failure|auth.logout"');
await explore('75_loki_accesos_denegados', '{service="espeflix-api", category="security"} | json | event=~"auth.unauthenticated|auth.forbidden"');
await explore('76_loki_crud', '{service="espeflix-api", category="crud"} | json');
await explore('77_loki_transacciones', '{service="espeflix-api", category="tx"} | json | event=~"tx.commit|tx.rollback"');
await explore('78_loki_metricas_por_estado', 'sum by (statusCode) (count_over_time({service="espeflix-api", category="http"} | json | event="request.completed" [5m]))');

// 3) Detalle de una línea de log (campos estructurados) del error 500
await explore('79_loki_detalle_error', '{service="espeflix-api", category="error"} | json | event="error.unhandled"');
const row = page.locator('[class*="logs-row"], [data-testid="log-row"], tr[class*="logs"]').first();
await row.click().catch(() => {});
await page.waitForTimeout(2500);
await shot('79_loki_detalle_error');

await browser.close();
