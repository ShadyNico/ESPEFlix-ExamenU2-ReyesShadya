// Ejecuta comandos reales (psql en el contenedor, curl, docker) y guarda su salida como
// imagen con aspecto de terminal, para usarla como evidencia en el informe.
// Uso: node scripts/terminal-capturas.mjs <carpeta> <archivo.json>
//   archivo.json: [{ "name": "70_x", "title": "...", "cmd": "..." }]
import { chromium } from 'playwright-core';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const [out, specFile] = process.argv.slice(2);
const specs = [].concat(JSON.parse(fs.readFileSync(specFile, 'utf8').replace(/^\uFEFF/, '')));
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1200, height: 300 } });
const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

for (const s of specs) {
  let output;
  try {
    output = execSync(s.shell === 'cmd' ? `${s.cmd} 2>&1` : s.cmd, { encoding: 'utf8', shell: s.shell === 'cmd' ? 'cmd.exe' : 'powershell.exe', maxBuffer: 10 * 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe'] });
  } catch (e) {
    output = (e.stdout ?? '') + (e.stderr ?? '');
  }
  output = output.replace(/\r/g, '').trimEnd();
  const shown = s.display ?? s.cmd;
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    body{margin:0;background:#0c0c0c;font-family:'Cascadia Mono',Consolas,monospace;font-size:13px;color:#cccccc}
    .bar{background:#1f1f1f;color:#ddd;padding:8px 14px;font-family:Segoe UI;font-size:12px;border-bottom:1px solid #333}
    pre{margin:0;padding:12px 16px;white-space:pre-wrap;word-break:break-all;line-height:1.35}
    .p{color:#16c60c}.c{color:#f9f1a5}</style></head><body>
    <div class="bar">PowerShell — ${esc(s.title)}</div>
    <pre><span class="p">PS C:\\...\\espeflix&gt;</span> <span class="c">${esc(shown)}</span>\n${esc(output)}</pre></body></html>`;
  await page.setContent(html);
  await page.screenshot({ path: path.join(out, `${s.name}.png`), fullPage: true });
  console.log('captura', s.name);
}
await browser.close();
