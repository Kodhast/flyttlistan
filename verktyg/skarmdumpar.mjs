// Skärmdumpar av appen med påhittade saker, utan Cloudflare: Playwright svarar själv på
// sidans begäranden, med filerna i public/ och Workerns egen hantering mot en databas i
// minnet. Bilderna hamnar i skarmdumpar/ (inte incheckade), som barnet och som förälder,
// ljust och mörkt, i telefonens bredd.
//
//   node --disable-warning=ExperimentalWarning verktyg/skarmdumpar.mjs

import { chromium } from 'playwright';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hantera } from '../src/index.js';
import { nyDatabas, PERSONER } from '../test/hjalp.mjs';

const ROT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UT = path.join(ROT, 'skarmdumpar');
const TYPER = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

const db = nyDatabas();
const env = (som) => ({ DB: db, PERSONER: JSON.stringify(PERSONER), LOKAL_SOM: som });
let n = 0;
const fran = (som, vad, text) => hantera(new Request('http://localhost/api/saker', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ vad, text }),
}), env(som), { id: () => `s${++n}`, nu: Date.UTC(2026, 10, 30, 10, n) });
const svar = (som, id, s, kommentar) => hantera(new Request(`http://localhost/api/saker/${id}/svar`, {
  method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ svar: s, kommentar }),
}), env(som), { nu: Date.UTC(2026, 10, 30, 12) });

await fran('per', 'Skrivbordet', 'Det blir trångt bredvid sängen i nya rummet.');
await fran('eva', 'Lådan med gamla lego');
await fran('eva', 'Sittsäcken', 'Den har en reva i ena hörnet.');
await fran('klara', 'Affischerna i hallen', 'Alla tre, de ska sitta ovanför sängen.');
await fran('per', 'Gitarren');
await fran('klara', 'Studsmattan');
await fran('eva', 'Gamla cykeln');
await fran('klara', 'Pärlplattorna');
await fran('klara', 'Nattlampan');
await fran('per', 'Fiskskålen');
// Föräldrarnas frågor: barnets önskan, sedan föräldrarnas röster (issue 19). Lådan väntar på
// föräldrarna, Sittsäcken är kanske, Gitarren följer med, Fiskskålen avgjordes nej av Eva trots
// barnets ja och Gamla cykeln är barnets nej.
await svar('klara', 's2', 'ja', 'Jag bygger fortfarande med den');
await svar('klara', 's3', 'kanske');
await svar('eva', 's3', 'kanske');
await svar('klara', 's5', 'ja');
await svar('per', 's5', 'ja');
await svar('eva', 's5', 'ja');
await svar('klara', 's7', 'nej');
await svar('klara', 's10', 'ja');
await svar('eva', 's10', 'nej', 'Det läcker');
// Barnets frågor: en förälders röst räcker – en avgjord av Eva, en där de tycker olika, en
// avgjord av Per och en som ingen röstat på.
await svar('eva', 's4', 'ja');
await svar('per', 's6', 'ja');
await svar('eva', 's6', 'nej', 'Ingen plats på tomten');
await svar('per', 's9', 'ja');

async function sida(browser, som, tema) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: tema });
  const page = await ctx.newPage();
  await page.route('http://localhost/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname.startsWith('/api/')) {
      const r = await hantera(new Request(req.url(), {
        method: req.method(), headers: req.headers(), body: req.postData() ?? undefined,
      }), env(som), { id: () => `s${++n}` });
      return route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: await r.text() });
    }
    const fil = path.join(ROT, 'public', url.pathname === '/' ? 'index.html' : url.pathname);
    try {
      return route.fulfill({ body: await readFile(fil), contentType: TYPER[path.extname(fil)] ?? 'application/octet-stream' });
    } catch {
      return route.fulfill({ status: 404, body: '' });
    }
  });
  await page.goto('http://localhost/');
  await page.waitForSelector('#innehall > *');
  await page.evaluate(() => document.fonts.ready);
  return { page, ctx };
}

await mkdir(UT, { recursive: true });
const browser = await chromium.launch();
const fel = [];
for (const tema of ['light', 'dark']) {
  const namn = tema === 'light' ? 'ljust' : 'morkt';
  for (const som of ['klara', 'per']) {
    const { page, ctx } = await sida(browser, som, tema);
    page.on('pageerror', (e) => fel.push(`${som}: ${e.message}`));
    await page.screenshot({ path: path.join(UT, `${som}-svara.${namn}.png`) });
    // Röstknappens meny öppen på första kortet (issue 12).
    await page.click('#innehall .kh-vote');
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(UT, `${som}-rostmeny.${namn}.png`) });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    await page.click('[data-flik="lista"]');
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(UT, `${som}-lista.${namn}.png`) });
    await page.click('#innehall .kh-row');
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(UT, `${som}-sak.${namn}.png`) });
    await page.keyboard.press('Escape');
    if (som === 'per') {
      await page.click('#innehall .kh-row:has-text("Studsmattan")');
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(UT, `${som}-sak-olika.${namn}.png`) });
      await page.keyboard.press('Escape');
      await page.locator('#innehall .kh-row', { hasText: 'Lådan med gamla lego' }).locator('.kh-row__title').click();
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(UT, `${som}-sak-onskan.${namn}.png`) });
      await page.keyboard.press('Escape');
    }
    await page.click('#ny');
    await page.fill('[name=vad]', som === 'klara' ? 'Akvariet' : 'Bokhyllan');
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(UT, `${som}-ny.${namn}.png`) });
    // En inklistrad lista: en sak per rad, det som redan finns hoppas över.
    await page.fill('[name=vad]', '- Lego-lådan\n- Skrivbordsstolen\n- Affischerna i hallen\n- Gosedjuren i korgen\n- Gitarren');
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(UT, `${som}-ny-flera.${namn}.png`) });
    await page.fill('[name=vad]', `Lego-lådan\n${'Allt i bokhyllan '.repeat(13)}`);
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(UT, `${som}-ny-for-lang.${namn}.png`) });
    if (som === 'per' && tema === 'light') {
      await page.fill('[name=vad]', 'Lego-lådan\nSkrivbordsstolen\nGitarren');
      await page.click('#ny-skicka');
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(UT, `${som}-ny-tillagda.${namn}.png`) });
    }
    await page.keyboard.press('Escape');
    await ctx.close();
  }
}
// Röstknappen på riktigt (issue 12): en röst på ett annat kort än det första hamnar på
// rätt sak, och menyn går att använda ovanför arket (som är en modal dialog).
{
  const { page, ctx } = await sida(browser, 'eva', 'light');
  page.on('pageerror', (e) => fel.push(`röster: ${e.message}`));
  const minRost = async (id) => {
    const r = await hantera(new Request('http://localhost/api/saker'), env('eva'), {});
    const sak = (await r.json()).find((x) => x.id === id);
    return sak.roster.find((x) => x.person_id === 'eva')?.svar ?? null;
  };
  const kort = page.locator('#innehall .fragekort');
  const sista = kort.filter({ hasText: 'Pärlplattorna' });
  await sista.locator('.kh-vote').click();
  await page.click('#rost-meny [data-vote="neutral"]');
  await page.waitForTimeout(300);
  if (await minRost('s8') !== 'kanske') fel.push('röster: rösten på Pärlplattorna hamnade inte där');
  if (await minRost('s2') !== null) fel.push('röster: Lådan ändrades av en röst på ett annat kort');
  await page.click('[data-flik="lista"]');
  await page.locator('#innehall .kh-row', { hasText: 'Pärlplattorna' }).locator('.kh-row__title').click();
  await page.waitForTimeout(300);
  await page.click('#sak-rost');
  await page.click('#rost-meny-ark [data-vote="down"]');
  await page.waitForTimeout(150);
  if (await page.getAttribute('#sak-rost', 'data-vote') !== 'down') fel.push('röster: menyn i arket svarar inte');
  await page.click('#form-sak [type=submit]');
  await page.waitForTimeout(300);
  if (await minRost('s8') !== 'nej') fel.push('röster: arkets röst sparades inte');
  await ctx.close();
}

await browser.close();
if (fel.length) {
  console.error(fel.join('\n'));
  process.exit(1);
}
console.log(`Bilderna i ${path.relative(process.cwd(), UT)}/`);
