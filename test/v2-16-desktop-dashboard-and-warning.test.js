import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const js = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

test('asset cache version remains newer than V2.16', () => {
  const versions=[...html.matchAll(/(?:style\.css|app\.js)\?v=(\d+)\.(\d+)\.(\d+)/g)].map(m=>m.slice(1).map(Number));
  assert.equal(versions.length,2);
  assert.deepEqual(versions[0],versions[1]);
  for(const [major,minor] of versions)assert.ok(major>2||(major===2&&minor>=16));
});

// Layout V2.15 tetap dipertahankan; uji ini memeriksa peringatan yang benar-benar dipakai.
test('failed feature banner is mounted in the main page and offers a retry', () => {
  assert.match(js, /function featureWarningBanner\(/);
  assert.ok(js.includes('id="feature-warning-slot">${featureWarningBanner()}</div>${pages[state.view]()}'));
  assert.match(js, /id="retry-features"/);
  assert.match(css, /\.feature-warning-banner\{/);
  assert.match(css, /var\(--surface\)/);
});

test('V2.16 normalizes feature errors and keeps background refresh silent', () => {
  assert.match(js, /function normalizeFeatureError\(/);
  assert.match(js, /refresh\(\{notifyFeatureErrors:false\}\)/);
  assert.match(js, /replace\(/);
});
