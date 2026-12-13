import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const appPath = new URL('../public/app.js', import.meta.url);
const cssPath = new URL('../public/style.css', import.meta.url);

async function source(path){ return readFile(path,'utf8'); }

test('V2.12 dashboard uses total family balance as the primary metric', async () => {
  const app = await source(appPath);
  assert.match(app,/RINGKASAN KEUANGAN/);
  assert.match(app,/TOTAL SALDO KELUARGA/);
  assert.match(app,/Batas aman ≈/);
  assert.doesNotMatch(app,/SEKILAS HARI INI/);
});

test('V2.12 exposes persistent font-size controls', async () => {
  const [app,css] = await Promise.all([source(appPath),source(cssPath)]);
  assert.match(app,/ourwallet-font-size/);
  assert.match(app,/data-font-size-option=/);
  assert.match(app,/\['normal','plus5','large115'\]/);
  assert.match(css,/html\[data-font-size="normal"\]\{font-size:16px\}/);
  assert.match(css,/html\[data-font-size="plus5"\]\{font-size:16\.8px\}/);
  assert.match(css,/html\[data-font-size="large115"\]\{font-size:18\.4px\}/);
});
