// Abre Microsoft Edge (perfil persistente de pruebas) en ESPEFlix y espera a que el usuario
// inicie sesión con Auth0 + Google. Toma capturas de la pantalla de inicio y de Auth0.
// Uso: node scripts/login.mjs <carpeta_capturas>
import { chromium } from 'playwright-core';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] ?? path.join(here, 'capturas');
const ctx = await chromium.launchPersistentContext(path.join(here, '.pw-profile'), {
  channel: 'msedge',
  headless: false,
  viewport: { width: 1440, height: 860 },
  locale: 'es-EC',
});
const page = ctx.pages()[0] ?? (await ctx.newPage());
await page.goto('http://localhost:3000/');
await page.waitForTimeout(1500);
const me = await page.evaluate(() => fetch('/auth/me').then((r) => r.status));
if (me !== 200) {
  await page.screenshot({ path: path.join(out, '10_login_landing.png') });
  await page.click('text=Auth0 Universal Login');
  await page.waitForURL(/auth0\.com/, { timeout: 30_000 });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: path.join(out, '11_auth0_universal_login.png') });
  console.log('ESPERANDO_LOGIN: inicie sesión en la ventana de Edge');
  await page.waitForURL('http://localhost:3000/**', { timeout: 15 * 60_000 });
  await page.waitForTimeout(3000);
}
await page.screenshot({ path: path.join(out, '12_login_exitoso_home.png') });
console.log('LOGIN_OK', await page.evaluate(() => fetch('/auth/me').then((r) => r.json()).then((u) => `${u.role} ${u.provider}`)));
await ctx.close();
