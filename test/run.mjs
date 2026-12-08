// Runs test/test.html in a real browser. Usage: node test/run.mjs [path-to-chrome-or-edge]
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript' };
const server = http.createServer(async (req, res) => {
  try {
    const file = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!file.startsWith(root)) throw new Error('outside');
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
}).listen(0);
const port = server.address().port;

const require = createRequire(import.meta.url);
const puppeteer = require('puppeteer-core');
const executablePath = process.argv[2] || process.env.BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
// Start the browser ourselves with a debugging port, then connect (more reliable on Windows than launch())
const debugPort = 9400 + (process.pid % 500);
const proc = spawn(executablePath, ['--headless=new', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${mkdtempSync(path.join(os.tmpdir(), 'image-squeeze-'))}`,
  '--no-first-run', '--disable-background-networking', '--disable-component-update', 'about:blank'], { stdio: 'ignore' });
let browser;
for (let i = 0; i < 50 && !browser; i++) {
  try { browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${debugPort}` }); } catch { await new Promise(r => setTimeout(r, 200)); }
}
if (!browser) { proc.kill(); server.close(); throw new Error(`Could not start ${executablePath}`); }
let failed = 1;
try {
  const page = await browser.newPage();
  page.on('pageerror', e => console.error('page error:', e.message));
  await page.goto(`http://localhost:${port}/test/test.html`);
  await page.waitForFunction('window.__results', { timeout: 120000 });
  const results = await page.evaluate('window.__results');
  for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}  ${r.info}`);
  failed = results.filter(r => !r.pass).length;
  console.log(failed ? `\n${failed} failed` : `\nAll ${results.length} passed`);
} finally {
  await browser.close().catch(() => {});
  proc.kill();
  server.close();
}
process.exit(failed ? 1 : 0);
