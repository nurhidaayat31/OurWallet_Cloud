import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');

test('V2.15 uses compact two-column hero only on wide desktop', () => {
  assert.match(css, /@media\(min-width:1181px\)/);
  assert.match(css, /grid-template-areas:\s*"top top"\s*"label stats"\s*"balance stats"\s*"caption cashflow"\s*"overview budget"/);
  assert.match(css, /\.hero-finance-card\s*\.hero-stats\{\s*grid-area:stats;/);
  assert.match(css, /\.hero-budget-block\{\s*grid-area:budget;/);
});

test('V2.15 keeps a separate mid-size desktop density rule', () => {
  assert.match(css, /@media\(min-width:821px\) and \(max-width:1180px\)/);
});

test('asset cache version remains newer than V2.15', () => {
  const versions=[...html.matchAll(/(?:style\.css|app\.js)\?v=(\d+)\.(\d+)\.(\d+)/g)].map(m=>m.slice(1).map(Number));
  assert.equal(versions.length,2);
  assert.deepEqual(versions[0],versions[1]);
  for(const [major,minor] of versions)assert.ok(major>2||(major===2&&minor>=15));
});
