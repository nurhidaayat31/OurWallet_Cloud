import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const app=fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const css=fs.readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
const html=fs.readFileSync(new URL('../public/index.html',import.meta.url),'utf8');

test('modal form has mobile focus fallback and label wiring',()=>{
  assert.match(app,/function prepareModalForm\(form\)/);
  assert.match(app,/addEventListener\('pointerdown',focusEditable/);
  assert.match(app,/addEventListener\('touchend',focusEditable/);
  assert.match(app,/label\.htmlFor=control\.id/);
});

test('modal scroll lives on overlay rather than dialog',()=>{
  assert.match(css,/\.overlay\{[^}]*z-index:1000[^}]*overflow-y:auto/);
  assert.match(css,/\.dialog\{[^}]*max-height:none[^}]*overflow:visible/);
  assert.match(css,/input,select,textarea\{[^}]*touch-action:auto/);
});

test('mobile asset urls are versioned to bypass stale browser cache',()=>{
  assert.match(html,/style\.css\?v=\d+\.\d+\.\d+/);
  assert.match(html,/app\.js\?v=\d+\.\d+\.\d+/);
});
