// Evidencia del cierre de sesión: /auth/logout destruye la sesión local y redirige al
// endpoint /v2/logout de Auth0, que vuelve a la aplicación sin sesión.
import { chromium } from 'playwright-core';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = process.argv[2];
const ctx = await chromium.launchPersistentContext(path.join(here, '.pw-profile'), {
  channel: 'msedge',
  headless: true,
  viewport: { width: 1440, height: 860 },
});
const page = ctx.pages()[0] ?? (await ctx.newPage());
await page.goto('http://localhost:3000/');
await page.waitForTimeout(2000);
const hops = [];
page.on('framenavigated', (f) => f === page.mainFrame() && hops.push(f.url().split('?')[0]));
if (await page.locator('#logout').isVisible()) await page.click('#logout');
await page.waitForTimeout(6000);
console.log('url final', page.url().slice(0, 80));
await page.waitForTimeout(2000);
await page.screenshot({ path: path.join(out, '23_logout_sesion_cerrada.png') });
const me = await page.evaluate(() => fetch('/auth/me').then((r) => r.status));
const token = await page.evaluate(() => fetch('/auth/token', { method: 'POST' }).then((r) => r.status));
console.log('redirecciones', hops.join(' -> '));
console.log('/auth/me tras logout:', me, '| /auth/token tras logout:', token);
await ctx.close();
