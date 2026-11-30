// Appikonerna som PNG ur public/ikon.svg, ritade av Chromium. Kör: node verktyg/ikoner.mjs
// (Playwright som i skarmdumpar.mjs). Den maskerbara krymper motivet mot mitten,
// så att kartongerna och Kodhästs prickar håller sig inom den runda beskärningen.

import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';

const svg = readFileSync(new URL('../public/ikon.svg', import.meta.url), 'utf8');
const maskerbar = svg
  .replace(/(<rect width="512" height="512"[^>]*\/>)/, '$1<g transform="translate(256 256) scale(0.78) translate(-256 -256)">')
  .replace('</svg>', '</g></svg>');

const ikoner = [
  ['ikon-192.png', svg, 192], ['ikon-512.png', svg, 512],
  ['ikon-192-maskerbar.png', maskerbar, 192], ['ikon-512-maskerbar.png', maskerbar, 512],
  ['apple-touch-icon.png', svg, 180],
];

const webblasare = await chromium.launch();
for (const [fil, kalla, storlek] of ikoner) {
  const sida = await webblasare.newPage({ viewport: { width: storlek, height: storlek } });
  await sida.setContent(`<style>body{margin:0}svg{display:block}</style>${kalla.replace('<svg ', `<svg width="${storlek}" height="${storlek}" `)}`);
  await sida.screenshot({ path: new URL(`../public/ikoner/${fil}`, import.meta.url).pathname, omitBackground: false });
  await sida.close();
}
await webblasare.close();
