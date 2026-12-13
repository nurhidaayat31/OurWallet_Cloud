import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const appPath = new URL('../public/app.js', import.meta.url);
const cssPath = new URL('../public/style.css', import.meta.url);
const source = p => readFile(p,'utf8');

test('V2.13 defaults to 105 percent and migrates oversized V2.12 choices', async()=>{
  const [app,css]=await Promise.all([source(appPath),source(cssPath)]);
  assert.match(app,/return 'plus5'/);
  assert.match(app,/saved==='xlarge' \|\| saved==='large'/);
  assert.match(css,/html\[data-font-size="plus5"\]\{font-size:16\.8px\}/);
});

test('V2.13 family balance is private by default and tap-to-reveal', async()=>{
  const app=await source(appPath);
  assert.match(app,/balanceVisible:false/);
  assert.match(app,/data-toggle-balance/);
  assert.match(app,/Ketuk untuk melihat/);
  assert.match(app,/state\.balanceVisible\?rupiah\(total\):'••••••••'/);
});

test('V2.13 modal editing guards focus and mobile text input', async()=>{
  const [app,css]=await Promise.all([source(appPath),source(cssPath)]);
  assert.doesNotMatch(app,/setTimeout\(\(\)=>\{const sel=\$\('#transaction-type'\)/);
  assert.match(app,/if\(!state\.modal&&!hasActiveControl\(\)\)render\(\)/);
  assert.match(css,/input,select,textarea\{[^}]*user-select:text[^}]*pointer-events:auto[^}]*touch-action:(?:manipulation|auto)/);
  assert.match(css,/\.dialog input,\.dialog select,\.dialog textarea\{font-size:16px/);
});
