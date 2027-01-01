import assert from 'node:assert/strict';
import test from 'node:test';
import { flattenCssLayers, transformPackagedIndexHtml } from './tvCompat.mjs';

test('flattenCssLayers unwraps @layer blocks and strips @layer order statements', () => {
  const input =
    '@layer properties, theme, base, utilities;' +
    '@layer theme{:root{--a:1}}' +
    '@layer utilities{.flex{display:flex}@media (min-width:640px){.sm\\:p-4{padding:1rem}}}';
  const output = flattenCssLayers(input);
  assert.equal(output.includes('@layer'), false);
  assert.equal(output.includes(':root{--a:1}'), true);
  assert.equal(output.includes('.flex{display:flex}'), true);
  assert.equal(output.includes('@media (min-width:640px){.sm\\:p-4{padding:1rem}}'), true);
});

test('transformPackagedIndexHtml converts module scripts to classic defer scripts and injects polyfills', () => {
  const html = `<!doctype html><html><head>
    <script type="module" crossorigin src="./assets/index-abc.js"></script>
    <link rel="stylesheet" crossorigin href="./assets/index-abc.css">
  </head><body><div id="root"></div></body></html>`;

  const transformed = transformPackagedIndexHtml(html);
  assert.equal(transformed.includes('type="module"'), false);
  assert.equal(transformed.includes('<script type="module"'), false);
  assert.equal(transformed.includes('crossorigin href="./assets/'), false);
  assert.equal(transformed.includes('<script defer src="./assets/index-abc.js"></script>'), true);
  assert.equal(transformed.includes('Object.hasOwn'), true);
  assert.equal(transformed.includes('showBootFallback'), true);
});
