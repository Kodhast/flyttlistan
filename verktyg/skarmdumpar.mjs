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
import { nyBucket, nyDatabas, PERSONER } from '../test/hjalp.mjs';

const ROT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UT = path.join(ROT, 'skarmdumpar');
const TYPER = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };

const db = nyDatabas();
const bucket = nyBucket();
const env = (som) => ({ DB: db, BILDER: bucket, PERSONER: JSON.stringify(PERSONER), LOKAL_SOM: som });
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
        method: req.method(), headers: req.headers(), body: req.postDataBuffer() ?? undefined,
      }), env(som), { id: () => `s${++n}` });
      return route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: Buffer.from(await r.arrayBuffer()) });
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

// Påhittade bilder (issue 22), ritade i en canvas: inga foton i repot.
{
  const ritare = await browser.newPage();
  const rita = (motiv) => ritare.evaluate(async (m) => {
    const c = document.createElement('canvas');
    c.width = 1200;
    c.height = 900;
    const g = c.getContext('2d');
    g.fillStyle = m.vagg;
    g.fillRect(0, 0, 1200, 900);
    g.fillStyle = m.golv;
    g.fillRect(0, 640, 1200, 260);
    g.fillStyle = m.sak;
    for (const [x, y, b, h] of m.former) g.fillRect(x, y, b, h);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8));
    return [...new Uint8Array(await blob.arrayBuffer())];
  }, motiv).then((b) => new Uint8Array(b));
  const skrivbord = { vagg: '#dfe9ee', golv: '#c9b08f', sak: '#7a5a3a', former: [[250, 420, 700, 50], [290, 470, 40, 260], [870, 470, 40, 260], [620, 470, 250, 140]] };
  const skrivbord2 = { vagg: '#e8e2d6', golv: '#b89c7a', sak: '#6b4c2f', former: [[150, 380, 900, 60], [200, 440, 50, 300], [950, 440, 50, 300], [450, 250, 300, 130]] };
  const lego = { vagg: '#f3e6c8', golv: '#d8c3a0', sak: '#c0392b', former: [[300, 450, 600, 300], [340, 400, 100, 50], [480, 400, 100, 50], [620, 400, 100, 50], [760, 400, 100, 50]] };
  const sack = { vagg: '#ece3f0', golv: '#cdbfa6', sak: '#7d4a8f', former: [[380, 420, 440, 320], [430, 360, 340, 60]] };
  const upp = (som, id, bild) => hantera(new Request(`http://localhost/api/saker/${id}/bilder`, {
    method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: bild,
  }), env(som), { id: () => `b${++n}`, nu: Date.UTC(2026, 11, 3, 9, n) });
  await upp('per', 's1', await rita(skrivbord));
  await upp('eva', 's1', await rita(skrivbord2));
  await upp('klara', 's2', await rita(lego));
  await upp('eva', 's3', await rita(sack));
  await ritare.close();
}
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
    // Bilderna (issue 22): bildraden i arket och en bild i full storlek.
    await page.locator('#innehall .kh-row', { hasText: 'Skrivbordet' }).locator('.kh-row__title').click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(UT, `${som}-sak-bilder.${namn}.png`) });
    await page.click('#bildrad .bildruta');
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(UT, `${som}-bildvy.${namn}.png`) });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    if (som === 'klara') {
      // Ändra (issue 27): arket för en egen sak och dialogen, också med en titel som redan finns.
      await page.locator('#innehall .kh-row', { hasText: 'Affischerna i hallen' }).locator('.kh-row__title').click();
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(UT, `${som}-sak-egen.${namn}.png`) });
      await page.click('#sak-andra');
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(UT, `${som}-andra.${namn}.png`) });
      await page.fill('#form-andra [name=titel]', 'Gitarren');
      await page.click('#andra-spara');
      await page.waitForSelector('#andra-stod:not([hidden])');
      await page.screenshot({ path: path.join(UT, `${som}-andra-finns.${namn}.png`) });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(150);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(150);
    }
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
