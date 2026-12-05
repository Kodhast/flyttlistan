// Inställningar och Om som vyer, prövade i en riktig Chrome (Playwright). Playwright är inget
// beroende i repot (som skarmdumpar.mjs): finns det eller webbläsaren inte hoppas proven över,
// bland annat i CI.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPER = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json' };
const JAG = { id: 'klara', namn: 'Klara', kallas: 'Klara', roll: 'barn', epost: 'klara@exempel.se' };
const PERSONER = [{ id: 'per', namn: 'Per', kallas: 'Pappa', roll: 'foralder' }, { id: 'klara', namn: 'Klara', kallas: 'Klara', roll: 'barn' }];

let browser = null;
try {
  const { chromium } = createRequire(import.meta.url)('playwright');
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
} catch { /* ingen Playwright eller ingen webbläsare */ }
const hoppa = browser ? false : 'Playwright eller Chrome saknas';

/** Sidan med påhittade svar från API:et, öppnad på `adress`. */
async function oppna(adress, saker = []) {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 800 } });
  const page = await ctx.newPage();
  const fel = [];
  page.on('pageerror', (e) => fel.push(e.message));
  await page.route('http://localhost/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/jag') return route.fulfill({ json: { jag: JAG, personer: PERSONER } });
    if (url.pathname === '/api/saker') return route.fulfill({ json: saker });
    const fil = path.join(ROT, 'public', url.pathname === '/' ? 'index.html' : url.pathname);
    try {
      return await route.fulfill({ body: await readFile(fil), contentType: TYPER[path.extname(fil)] ?? 'application/octet-stream' });
    } catch {
      return route.fulfill({ status: 404, body: '' });
    }
  });
  await page.goto(adress);
  await page.waitForSelector('#innehall > *', { state: 'attached' });
  return { page, ctx, fel };
}

const synlig = (page, id) => page.evaluate((i) => !document.getElementById(i).hidden, id);
const meny = async (page, rad) => {
  await page.click('#konto');
  await page.click(`kh-account-menu [role=menuitem]:has-text("${rad}")`);
};

test('menyraden Inställningar öppnar vyn, tillbakapilen och bakåt ger listan', { skip: hoppa }, async () => {
  const { page, ctx, fel } = await oppna('http://localhost/');
  await meny(page, 'Inställningar');
  await page.waitForSelector('#vy-installningar:not([hidden])');
  assert.equal(page.url(), 'http://localhost/#installningar');
  assert.equal(await synlig(page, 'innehall'), false);
  assert.equal(await synlig(page, 'verktygsrad'), false);
  assert.equal(await page.evaluate(() => document.querySelector('#tema-val [aria-checked=true]').value), 'auto');
  await page.click('#vy-installningar [data-tillbaka]');
  await page.waitForSelector('#innehall:not([hidden])');
  assert.equal(await synlig(page, 'vy-installningar'), false);
  assert.equal(page.url(), 'http://localhost/');
  // Webbläsarens (och Androids) bakåt.
  await meny(page, 'Inställningar');
  await page.waitForSelector('#vy-installningar:not([hidden])');
  await page.goBack();
  await page.waitForSelector('#innehall:not([hidden])');
  assert.equal(await synlig(page, 'vy-installningar'), false);
  assert.deepEqual(fel, []);
  await ctx.close();
});

test('menyraden Om öppnar vyn med versionen, och tillbaka ger listan', { skip: hoppa }, async () => {
  const { page, ctx } = await oppna('http://localhost/');
  await meny(page, 'Om Flyttlistan');
  await page.waitForSelector('#vy-om:not([hidden])');
  assert.equal(page.url(), 'http://localhost/#om');
  assert.match(await page.textContent('#om-version'), /^Version \d+\.\d+\.\d+$/);
  await page.click('#vy-om [data-tillbaka]');
  await page.waitForSelector('#innehall:not([hidden])');
  assert.equal(await synlig(page, 'vy-om'), false);
  await ctx.close();
});

test('en direktladdad hash visar vyn, och tillbaka ger listan utan att lämna appen', { skip: hoppa }, async () => {
  for (const [hash, vy] of [['#om', 'vy-om'], ['#installningar', 'vy-installningar']]) {
    const { page, ctx } = await oppna(`http://localhost/${hash}`);
    assert.equal(await synlig(page, vy), true, hash);
    assert.equal(await synlig(page, 'innehall'), false, hash);
    await page.click(`#${vy} [data-tillbaka]`);
    await page.waitForSelector('#innehall:not([hidden])');
    assert.equal(await synlig(page, vy), false, hash);
    assert.equal(page.url(), 'http://localhost/');
    await ctx.close();
  }
  const { page, ctx } = await oppna('http://localhost/#okand');
  assert.equal(await synlig(page, 'innehall'), true);
  await ctx.close();
});

test('raden Ny version X finns i Om-vyn (kh-update)', { skip: hoppa }, async () => {
  const { page, ctx } = await oppna('http://localhost/#om');
  await page.evaluate(() => document.getElementById('konto').dispatchEvent(new CustomEvent('kh-update', { detail: { version: '9.9.9' } })));
  assert.equal(await page.textContent('#om-ny-text'), 'Ny version 9.9.9 finns');
  assert.equal(await synlig(page, 'om-ny'), true);
  await ctx.close();
});

test('varje rad i Hela listan är ett eget kort, med och utan röstknapp och svep', { skip: hoppa }, async () => {
  const sak = (falt) => ({
    text: null, svar: null, kommentar: null, svarad_av: null, besvarad: null, skapad: '2026-11-30T10:00:00.000Z',
    onskan: null, olika: false, roster: [], ...falt,
  });
  const saker = [
    sak({ id: 'a', vad: 'Skrivbordet', skapad_av: 'per', fraga_till: 'barn' }),
    sak({ id: 'b', vad: 'Akvariet', skapad_av: 'klara', fraga_till: 'foraldrar' }),
    sak({ id: 'c', vad: 'Gamla cykeln', skapad_av: 'per', fraga_till: 'barn', svar: 'nej', onskan: { person_id: 'klara', svar: 'nej', kommentar: null } }),
  ];
  const { page, ctx, fel } = await oppna('http://localhost/', saker);
  await page.click('[data-flik="lista"]');
  await page.waitForSelector('#innehall .kh-row');
  const rader = await page.evaluate(() => [...document.querySelectorAll('#innehall .kh-row')]
    .map((r) => [r.querySelector('.kh-row__title').textContent, r.parentElement.closest('.kh-card')?.parentElement.classList.contains('lista') ?? false]));
  assert.deepEqual(rader.sort(), [['Akvariet', true], ['Gamla cykeln', true], ['Skrivbordet', true]]);
  assert.deepEqual(fel, []);
  await ctx.close();
});

test('bilder: miniatyren på raden, uppladdning nerskalad till JPEG, och bara egna bilder går att ta bort', { skip: hoppa }, async () => {
  const bild = (id, av) => ({ id, skapad_av: av, skapad: '2026-12-03T09:00:00.000Z' });
  const saker = [{
    id: 'a', vad: 'Skrivbordet', text: null, skapad_av: 'per', fraga_till: 'barn', svar: null, kommentar: null,
    svarad_av: null, besvarad: null, skapad: '2026-11-30T10:00:00.000Z', onskan: null, olika: false, roster: [],
    bilder: [bild('b1', 'per'), bild('b2', 'klara')],
  }];
  const { page, ctx, fel } = await oppna('http://localhost/', saker);
  const uppladdat = [];
  const borttaget = [];
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await page.route('http://localhost/api/bilder/**', (route) => {
    if (route.request().method() === 'DELETE') { borttaget.push(route.request().url()); return route.fulfill({ status: 204, body: '' }); }
    return route.fulfill({ body: PNG, contentType: 'image/png' });
  });
  await page.route('http://localhost/api/saker/a/bilder', (route) => {
    const r = route.request();
    uppladdat.push({ typ: r.headers()['content-type'], data: r.postDataBuffer() });
    return route.fulfill({ status: 201, json: bild('b3', 'klara') });
  });
  await page.click('[data-flik="lista"]');
  await page.waitForSelector('#innehall .miniatyr');
  assert.equal(await page.textContent('#innehall .miniatyr__antal'), '2');

  await page.click('#innehall .kh-row');
  await page.waitForSelector('#bildrad .bildruta img');
  assert.equal(await page.locator('#bildrad .bildruta img').count(), 2);
  // Kameran har ett eget fält med capture; galleriets fält tar flera (utan kameraval på Android).
  assert.deepEqual(await page.locator('#bildrad .bildruta--ny').allTextContents(), ['Ta foto', 'Välj bild']);
  assert.equal(await page.getAttribute('#bild-kamera', 'capture'), 'environment');
  assert.equal(await page.getAttribute('#bild-kamera', 'multiple'), null);
  const valtFalt = page.waitForEvent('filechooser');
  await page.click('#bildrad .bildruta--ny >> nth=0');
  assert.equal(await (await valtFalt).element().getAttribute('id'), 'bild-kamera');
  // En stor bild (3000 × 2000) väljs: den skickas som JPEG med längsta sidan 1600.
  await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 3000;
    c.height = 2000;
    c.getContext('2d').fillRect(0, 0, 3000, 2000);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    const dt = new DataTransfer();
    dt.items.add(new File([blob], 'foto.png', { type: 'image/png' }));
    const input = document.getElementById('bild-fil');
    input.files = dt.files;
    input.dispatchEvent(new Event('change'));
  });
  await page.waitForFunction(() => document.querySelectorAll('#bildrad .bildruta img').length === 3);
  assert.equal(uppladdat.length, 1);
  assert.equal(uppladdat[0].typ, 'image/jpeg');
  const storlek = await page.evaluate(async (b64) => {
    const bm = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${b64}`)).blob());
    return [bm.width, bm.height];
  }, uppladdat[0].data.toString('base64'));
  assert.deepEqual(storlek, [1600, 1067]);

  // Pers bild: ingen papperskorg för Klara. Hennes egen: papperskorg och frågan först.
  await page.click('#bildrad .bildruta >> nth=0');
  await page.waitForSelector('#bildvy[open]');
  assert.equal(await synlig(page, 'bildvy-ta-bort'), false);
  assert.equal(await page.textContent('#bildvy-info'), '1 av 3 · Pappa, 3 dec');
  await page.keyboard.press('Escape');
  await page.click('#bildrad .bildruta >> nth=1');
  await page.waitForSelector('#bildvy[open]');
  await page.waitForFunction(() => document.getElementById('bildvy-info').textContent.startsWith('2 av 3'));
  assert.equal(await synlig(page, 'bildvy-ta-bort'), true);
  await page.click('#bildvy-ta-bort');
  await page.click('#ta-bort-bild-ja');
  await page.waitForFunction(() => document.querySelectorAll('#bildrad .bildruta img').length === 2);
  assert.deepEqual(borttaget, ['http://localhost/api/bilder/b2']);
  assert.deepEqual(fel, []);
  await ctx.close();
});

test('bilder i arket Ny sak: väljs före, skickas när saken finns, och syns inte för flera rader', { skip: hoppa }, async () => {
  const { page, ctx, fel } = await oppna('http://localhost/', []);
  const skickat = [];
  await page.route('http://localhost/api/saker', (route) => {
    if (route.request().method() !== 'POST') return route.fulfill({ json: [] });
    return route.fulfill({ status: 201, json: {
      id: 'ny1', vad: 'Akvariet', text: null, skapad_av: 'klara', fraga_till: 'foraldrar', svar: null, kommentar: null,
      svarad_av: null, besvarad: null, skapad: '2026-12-05T10:00:00.000Z', onskan: null, olika: false, roster: [], bilder: [],
    } });
  });
  await page.route('http://localhost/api/saker/ny1/bilder', (route) => {
    skickat.push(route.request().headers()['content-type']);
    return route.fulfill({ status: 201, json: { id: `b${skickat.length}`, skapad_av: 'klara', skapad: '2026-12-05T10:00:00.000Z' } });
  });
  await page.route('http://localhost/api/bilder/**', (route) => route.fulfill({ status: 404, body: '' }));
  const png = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 40;
    c.height = 30;
    c.getContext('2d').fillRect(0, 0, 40, 30);
    const b = await new Promise((r) => c.toBlob(r, 'image/png'));
    return [...new Uint8Array(await b.arrayBuffer())];
  });
  const fil = (namn) => ({ name: namn, mimeType: 'image/png', buffer: Buffer.from(png) });

  await page.click('#ny');
  assert.deepEqual(await page.locator('#ny-bildrad .bildruta--ny').allTextContents(), ['Ta foto', 'Välj bild']);
  const valj = page.waitForEvent('filechooser');
  await page.click('#ny-bildrad .bildruta--ny >> nth=1');
  await (await valj).setFiles([fil('a.png'), fil('b.png')]);
  await page.waitForFunction(() => document.querySelectorAll('#ny-bildrad img').length === 2);
  // En tas bort före; flera rader döljer bilderna.
  await page.click('#ny-bildrad .bildruta__bort >> nth=0');
  assert.equal(await page.locator('#ny-bildrad img').count(), 1);
  await page.fill('[name=vad]', 'Akvariet\nGitarren');
  assert.equal(await synlig(page, 'ny-bilder'), false);
  await page.fill('[name=vad]', 'Akvariet');
  assert.equal(await synlig(page, 'ny-bilder'), true);
  await page.click('#ny-skicka');
  await page.waitForFunction(() => !document.getElementById('ark-ny').open);
  for (let i = 0; i < 100 && !skickat.length; i++) await page.waitForTimeout(20);
  assert.deepEqual(skickat, ['image/jpeg']);
  // Nästa gång arket öppnas är det tomt.
  await page.click('#ny');
  assert.equal(await page.locator('#ny-bildrad img').count(), 0);
  assert.deepEqual(fel, []);
  await ctx.close();
});

test('den som lade in saken ändrar titeln i arket; ett fel visas under fältet (issue 27)', { skip: hoppa }, async () => {
  const sak = (falt) => ({
    text: null, svar: null, kommentar: null, svarad_av: null, besvarad: null, skapad: '2026-11-30T10:00:00.000Z',
    onskan: null, olika: false, roster: [], bilder: [], ...falt,
  });
  const saker = [
    sak({ id: 'a', vad: 'Akvarriet', text: 'Det stora', skapad_av: 'klara', fraga_till: 'foraldrar' }),
    sak({ id: 'b', vad: 'Skrivbordet', skapad_av: 'per', fraga_till: 'barn' }),
  ];
  const { page, ctx, fel } = await oppna('http://localhost/', saker);
  const skickat = [];
  await page.route('http://localhost/api/saker/a', (route) => {
    const kropp = route.request().postDataJSON();
    skickat.push([route.request().method(), kropp]);
    if (kropp.vad === 'Skrivbordet') return route.fulfill({ status: 409, json: { fel: 'Skrivbordet finns redan i listan.' } });
    return route.fulfill({ json: { ...saker[0], vad: kropp.vad, text: kropp.text || null } });
  });
  await page.click('[data-flik="lista"]');
  // Pers sak: ingen Ändra för Klara.
  await page.click('#innehall .kh-row:has-text("Skrivbordet")');
  assert.equal(await synlig(page, 'sak-andra'), false);
  await page.keyboard.press('Escape');
  await page.click('#innehall .kh-row:has-text("Akvarriet")');
  assert.equal(await synlig(page, 'sak-andra'), true);
  await page.click('#sak-andra');
  await page.waitForSelector('#dialog-andra[open]');
  assert.equal(await page.inputValue('#form-andra [name=titel]'), 'Akvarriet');
  assert.equal(await page.inputValue('#form-andra [name=mer]'), 'Det stora');
  await page.fill('#form-andra [name=titel]', 'Skrivbordet');
  await page.click('#andra-spara');
  await page.waitForSelector('#andra-stod:not([hidden])');
  assert.equal(await page.textContent('#andra-stod'), 'Skrivbordet finns redan i listan.');
  assert.equal(await page.getAttribute('#form-andra [name=titel]', 'aria-invalid'), 'true');
  await page.fill('#form-andra [name=titel]', 'Akvariet');
  assert.equal(await synlig(page, 'andra-stod'), false);
  await page.click('#andra-spara');
  await page.waitForFunction(() => !document.getElementById('dialog-andra').open);
  assert.deepEqual(skickat.at(-1), ['PATCH', { vad: 'Akvariet', text: 'Det stora' }]);
  assert.equal(await page.textContent('#sak-rubrik'), 'Akvariet');
  assert.equal(await page.locator('#innehall .kh-row__title:has-text("Akvariet")').count(), 1);
  assert.deepEqual(fel, []);
  await ctx.close();
});

test.after(() => browser?.close());
