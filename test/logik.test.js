// Reglerna och texterna i public/logik.js, som sidan och Workern delar.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  attSvaraPa, delaRader, farSvara, fleraText, forLangRad, forLangText, fragarText, googleBild, grupper, mittSvar,
  nyaSaker, nyFragaText, nyKnappText, pill, radText, rostText, rubrikAttSvara, rubrikLista, tillagdaText, utfall,
  vantarPaMig, ROST, svarAvRost, undervyFranHash, skarmbytesTyp,
} from '../public/logik.js';
import { EVA, KLARA, PER, SYNLIGA as P } from './hjalp.mjs';

const sak = (falt) => ({
  id: 'a', vad: 'Skrivbordet', text: null, skapad_av: 'per', fraga_till: 'barn',
  svar: null, kommentar: null, svarad_av: null, skapad: '2026-11-30T10:00:00.000Z', besvarad: null, ...falt,
});

test('barnet svarar på föräldrarnas frågor och tvärtom', () => {
  assert.equal(farSvara(KLARA, sak()), true);
  assert.equal(farSvara(PER, sak()), false);
  assert.equal(farSvara(EVA, sak({ fraga_till: 'foraldrar', skapad_av: 'klara' })), true);
  assert.equal(farSvara(KLARA, sak({ fraga_till: 'foraldrar', skapad_av: 'klara' })), false);
});

test('barnet ser Mamma och Pappa, föräldrarna förnamnen', () => {
  assert.equal(fragarText(sak(), KLARA, P), 'Pappa frågar: vill du behålla den?');
  assert.equal(fragarText(sak({ skapad_av: 'klara', fraga_till: 'foraldrar' }), PER, P), 'Klara frågar: får jag behålla den?');
  assert.equal(rubrikAttSvara(2, KLARA, P), '2 frågor från Pappa och Mamma');
  assert.equal(rubrikAttSvara(1, EVA, P), '1 fråga från Klara');
  assert.equal(rubrikAttSvara(0, EVA, P), 'Allt är besvarat');
  assert.equal(nyFragaText(KLARA, P), 'Pappa och Mamma får frågan: får jag behålla den?');
  assert.equal(nyKnappText(PER, P), 'Fråga Klara');
});

test('Att svara på: obesvarat och kanske till mig, äldst först', () => {
  const saker = [
    sak({ id: 'b', skapad: '2026-11-30T12:00:00.000Z' }),
    sak({ id: 'c', svar: 'kanske', svarad_av: 'klara' }),
    sak({ id: 'd', svar: 'ja', svarad_av: 'klara' }),
    sak({ id: 'e', fraga_till: 'foraldrar', skapad_av: 'klara' }),
  ];
  assert.deepEqual(attSvaraPa(saker, KLARA).map((s) => s.id), ['c', 'b']);
  assert.deepEqual(attSvaraPa(saker, EVA).map((s) => s.id), ['e']);
});

test('Hela listan grupperas utan tomma grupper', () => {
  const g = grupper([sak({ id: 'x', svar: 'ja' }), sak({ id: 'y' }), sak({ id: 'z', svar: 'ja' })]);
  assert.deepEqual(g.map((x) => [x.rubrik, x.saker.length]), [['Väntar på svar', 1], ['Följer med', 2]]);
  assert.equal(rubrikLista([sak(), sak({ svar: 'nej' })]), '2 saker · 1 väntar på svar');
  assert.equal(rubrikLista([]), 'Inget i listan än');
});

test('radens text och pill säger vem som frågat, vem som svarat och till vem', () => {
  assert.equal(radText(sak(), PER, P), 'Du frågade Klara');
  assert.equal(radText(sak(), EVA, P), 'Per frågade Klara');
  assert.equal(radText(sak(), KLARA, P), 'Pappa frågar dig');
  const franBarnet = sak({ skapad_av: 'klara', fraga_till: 'foraldrar' });
  assert.equal(radText(franBarnet, PER, P), 'Klara frågar er');
  assert.equal(radText(franBarnet, KLARA, P), 'Du frågade Pappa och Mamma');
  assert.equal(radText(sak({ svar: 'ja', svarad_av: 'klara', kommentar: 'Den följer med' }), PER, P), 'Klara: ja – Den följer med');
  assert.equal(radText(sak({ svar: 'nej', svarad_av: 'klara' }), KLARA, P), 'Du: nej');

  assert.deepEqual(pill(sak(), KLARA, P), { text: 'Till dig', ton: 'vantar' });
  // Barnets frågor röstar varje förälder på, så frågan är till dig (issue 10).
  assert.deepEqual(pill(franBarnet, EVA, P), { text: 'Till dig', ton: 'vantar' });
  assert.deepEqual(pill(sak(), PER, P), { text: 'Väntar', ton: 'neutral' });
  assert.deepEqual(pill(sak({ svar: 'kanske' }), PER, P), { text: 'Kanske', ton: 'kanske' });
});

test('versionen i appen är versionen i package.json', () => {
  const paket = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, new RegExp(`export const VERSION = '${paket.version.replaceAll('.', '\\.')}';`));
});

test('sidan har högst en fylld knapp per vy (D-3)', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  // Varje ark och dialog är en vy; sidan själv har flikradens huvudknapp.
  const vyer = html.split(/<dialog\b/).slice(1);
  for (const vy of vyer) {
    const fyllda = (vy.slice(0, vy.indexOf('</dialog>')).match(/kh-btn--(primary|destructive)"/g) ?? []).length;
    assert.ok(fyllda <= 1, `en dialog har ${fyllda} fyllda knappar`);
  }
});

test('manifestet pekar på ikoner som finns, och sidan länkar det med kakan', () => {
  const manifest = JSON.parse(readFileSync(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8'));
  assert.ok(manifest.icons.some((i) => i.purpose === 'maskable'));
  for (const ikon of manifest.icons) readFileSync(new URL(`../public/${ikon.src}`, import.meta.url));
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.match(html, /<link rel="manifest" href="manifest.webmanifest" crossorigin="use-credentials">/);
  readFileSync(new URL('../public/ikoner/apple-touch-icon.png', import.meta.url));
});

test('Google-bilden tas ur Access identitet i 192 punkter, men bara Googles profilbilder', () => {
  const bild = 'https://lh3.googleusercontent.com/a/exempel=s96-c';
  assert.equal(googleBild({ oidc_fields: { picture: bild } }), 'https://lh3.googleusercontent.com/a/exempel=s192-c');
  assert.equal(googleBild({ picture: bild }), 'https://lh3.googleusercontent.com/a/exempel=s192-c');
  assert.equal(googleBild({ oidc_fields: { picture: 'https://exempel.se/bild.png' } }), null);
  assert.equal(googleBild({ oidc_fields: { picture: 'http://lh3.googleusercontent.com/a/x' } }), null);
  assert.equal(googleBild({ oidc_fields: { picture: 'inte en adress' } }), null);
  assert.equal(googleBild({}), null);
  assert.equal(googleBild(null), null);
});

test('sidhuvudet visar appikonen och versionen', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.match(html, /<span class="kh-header__version" id="version"><\/span>/);
  assert.match(html, /<img class="kh-header__icon" src="ikoner\/ikon-192.png" alt="">/);
});

test('en inklistrad lista delas i rader utan listtecken och tomma rader', () => {
  const rader = delaRader('- Lego-lådan\r\n\n  * Skrivbordsstolen \n• Affischerna\n2. Gosedjuren\n3) Sängen\n– Lampan\n   \n1990-talets serietidningar\n-inget mellanslag');
  assert.deepEqual(rader.map((r) => r.vad), [
    'Lego-lådan', 'Skrivbordsstolen', 'Affischerna', 'Gosedjuren', 'Sängen', 'Lampan', '1990-talets serietidningar', '-inget mellanslag',
  ]);
  // Raden räknas i texten som den skrevs, med tomma rader.
  assert.deepEqual(rader.slice(0, 3).map((r) => r.rad), [1, 3, 4]);
  assert.deepEqual(delaRader(''), []);
  assert.deepEqual(delaRader('Sängen').map((r) => r.vad), ['Sängen']);
});

test('dubbletter i listan och det som redan finns hoppas över', () => {
  const rader = delaRader('Sängen\nLego\nlego\nAffischerna\n  sängen ');
  const { nya, overhoppade } = nyaSaker(rader, [sak({ vad: 'Affischerna' })]);
  assert.deepEqual(nya.map((r) => r.vad), ['Sängen', 'Lego']);
  assert.deepEqual(overhoppade.map((r) => r.vad), ['lego', 'Affischerna', 'sängen']);
});

test('en för lång rad pekas ut med sitt radnummer', () => {
  const rader = delaRader(`Lego\n\n${'x'.repeat(201)}\n${'y'.repeat(200)}`);
  assert.equal(forLangRad(rader).rad, 3);
  assert.equal(forLangRad(delaRader('y'.repeat(200))), null);
  assert.equal(forLangText(3), 'Rad 3 är för lång. Korta den till högst 200 tecken.');
});

test('texterna för flera säger hur många, vad som hoppas över och vem som får frågan', () => {
  const rader = delaRader('Lego\nStolen\nSängen\nGosedjuren\nAffischerna');
  const [, , sangen] = rader;
  assert.equal(fleraText(rader, [sangen], PER, P), '5 saker. Sängen finns redan och hoppas över. Klara får en fråga om varje sak.');
  assert.equal(fleraText(rader, [], KLARA, P), '5 saker. Pappa och Mamma får en fråga om varje sak.');
  assert.equal(fleraText(rader, rader.slice(0, 4), PER, P), '5 saker. 4 av dem finns redan och hoppas över. Klara får en fråga om varje sak.');
  assert.equal(fleraText(rader, rader, PER, P), '5 saker. Alla finns redan i listan.');
  assert.equal(nyKnappText(PER, P, 4), 'Fråga Klara om 4 saker');
  assert.equal(nyKnappText(KLARA, P, 1), 'Fråga Pappa och Mamma');
  assert.equal(tillagdaText(1), '1 sak är tillagd');
  assert.equal(tillagdaText(4), '4 saker är tillagda');
});

// ---- Röster (issue 10) ----------------------------------------------------

const rost = (person_id, svar, kommentar = null) => ({ person_id, svar, kommentar });
const fraga = (falt) => sak({ skapad_av: 'klara', fraga_till: 'foraldrar', roster: [], olika: false, ...falt });

test('utfallet: alla föräldrar lika avgör, olika är olika, saknas någon väntar det', () => {
  assert.deepEqual(utfall([], P), { svar: null, olika: false });
  assert.deepEqual(utfall([rost('per', 'ja')], P), { svar: null, olika: false });
  assert.deepEqual(utfall([rost('per', 'ja'), rost('eva', 'ja')], P), { svar: 'ja', olika: false });
  assert.deepEqual(utfall([rost('per', 'kanske'), rost('eva', 'kanske')], P), { svar: 'kanske', olika: false });
  assert.deepEqual(utfall([rost('per', 'ja'), rost('eva', 'nej')], P), { svar: null, olika: true });
  assert.deepEqual(utfall([rost('per', 'ja'), rost('eva', 'kanske')], P), { svar: null, olika: true });
  // En röst från någon som inte är förälder räknas inte.
  assert.deepEqual(utfall([rost('per', 'ja'), rost('klara', 'ja'), rost('okand', 'ja')], P), { svar: null, olika: false });
  // Tre föräldrar: alla tre behövs.
  const tre = [...P, { id: 'bo', namn: 'Bo', kallas: 'Bo', roll: 'foralder' }];
  assert.deepEqual(utfall([rost('per', 'ja'), rost('eva', 'ja')], tre), { svar: null, olika: false });
  assert.deepEqual(utfall([rost('per', 'ja'), rost('eva', 'ja'), rost('bo', 'ja')], tre), { svar: 'ja', olika: false });
});

test('mitt svar är min röst på barnets frågor och sakens svar annars', () => {
  const f = fraga({ roster: [rost('eva', 'nej', 'Ingen plats')] });
  assert.deepEqual(mittSvar(f, EVA), { svar: 'nej', kommentar: 'Ingen plats' });
  assert.deepEqual(mittSvar(f, PER), { svar: null, kommentar: null });
  assert.deepEqual(mittSvar(sak({ svar: 'ja', kommentar: 'Gärna' }), KLARA), { svar: 'ja', kommentar: 'Gärna' });
});

test('Att svara på: utan min röst, med min kanske och när vi tycker olika', () => {
  const saker = [
    fraga({ id: 'ingen' }),
    fraga({ id: 'eva-ja', roster: [rost('eva', 'ja')] }),
    fraga({ id: 'per-ja', roster: [rost('per', 'ja')] }),
    fraga({ id: 'per-kanske', roster: [rost('per', 'kanske')] }),
    fraga({ id: 'olika', roster: [rost('per', 'ja'), rost('eva', 'nej')], olika: true }),
    fraga({ id: 'avgjord', svar: 'ja', roster: [rost('per', 'ja'), rost('eva', 'ja')] }),
  ];
  assert.deepEqual(attSvaraPa(saker, PER).map((s) => s.id).sort(), ['eva-ja', 'ingen', 'olika', 'per-kanske']);
  assert.deepEqual(vantarPaMig(saker, PER).map((s) => s.id).sort(), ['eva-ja', 'ingen', 'olika']);
  assert.deepEqual(attSvaraPa(saker, EVA).map((s) => s.id).sort(), ['ingen', 'olika', 'per-ja', 'per-kanske']);
  assert.deepEqual(attSvaraPa(saker, KLARA), []);
});

test('Hela listan har Ni tycker olika mellan Väntar och Kanske', () => {
  const g = grupper([fraga({ id: 'x', olika: true }), fraga({ id: 'y' }), sak({ id: 'z', svar: 'kanske' })]);
  assert.deepEqual(g.map((x) => [x.rubrik, x.saker.map((s) => s.id)]), [['Väntar på svar', ['y']], ['Ni tycker olika', ['x']], ['Kanske', ['z']]]);
});

test('rösterna som text: vad den andre röstat, vem som väntas och olika', () => {
  assert.equal(rostText(fraga(), PER, P), null);
  assert.equal(rostText(fraga({ roster: [rost('eva', 'ja')] }), PER, P), 'Eva: ja · ditt svar saknas');
  assert.equal(rostText(fraga({ roster: [rost('per', 'ja')] }), PER, P), 'Du: ja · väntar på Eva');
  const olika = fraga({ roster: [rost('eva', 'nej', 'Ingen plats på tomten'), rost('per', 'ja')], olika: true });
  assert.equal(rostText(olika, PER, P), 'Du: ja · Eva: nej – Ingen plats på tomten');
  assert.equal(rostText(olika, KLARA, P), null);
  assert.equal(rostText(sak({ svar: 'ja', svarad_av: 'klara' }), PER, P), null);
});

test('raden och pillen för barnets frågor, för föräldrarna och för barnet', () => {
  const ingen = fraga();
  assert.equal(radText(ingen, PER, P), 'Klara frågar er');
  assert.deepEqual(pill(ingen, PER, P), { text: 'Till dig', ton: 'vantar' });

  const evaJa = fraga({ roster: [rost('eva', 'ja')] });
  assert.equal(radText(evaJa, PER, P), 'Klara frågar er · Eva: ja');
  assert.deepEqual(pill(evaJa, PER, P), { text: 'Till dig', ton: 'vantar' });
  assert.equal(radText(evaJa, EVA, P), 'Du: ja · väntar på Per');
  assert.deepEqual(pill(evaJa, EVA, P), { text: 'Väntar', ton: 'neutral' });

  const olika = fraga({ roster: [rost('per', 'ja'), rost('eva', 'nej', 'Ingen plats')], olika: true });
  assert.equal(radText(olika, PER, P), 'Du: ja · Eva: nej');
  assert.equal(radText(olika, EVA, P), 'Du: nej · Per: ja');
  assert.deepEqual(pill(olika, PER, P), { text: 'Olika', ton: 'kanske' });

  const avgjord = fraga({ svar: 'nej', roster: [rost('eva', 'nej', 'Ingen plats'), rost('per', 'nej')] });
  assert.equal(radText(avgjord, PER, P), 'Du och Eva: nej – Ingen plats');
  assert.equal(radText(avgjord, KLARA, P), 'Pappa och Mamma: nej – Ingen plats');
  assert.deepEqual(pill(avgjord, KLARA, P), { text: 'Nej', ton: 'neutral' });

  // Barnet får inga röster före utfallet och ser bara att det väntar.
  assert.equal(radText(fraga(), KLARA, P), 'Du frågade Pappa och Mamma');
  assert.deepEqual(pill(fraga(), KLARA, P), { text: 'Väntar', ton: 'neutral' });
});

test('svaren som röstknappens röster och tillbaka (issue 12)', () => {
  assert.deepEqual(ROST, { ja: 'up', kanske: 'neutral', nej: 'down' });
  for (const [svar, rost] of Object.entries(ROST)) assert.equal(svarAvRost(rost), svar);
  assert.equal(svarAvRost(null), null);
  assert.equal(svarAvRost('okant'), null);
});

test('alla röster går via röstknappen: ingen segmentväljare för svar, en delad meny', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /id="sak-val"/);
  // Arket är en modal dialog, så dess knapp har en egen meny inuti den.
  assert.match(html, /class="kh-icon-btn kh-vote" type="button" id="sak-rost" popovertarget="rost-meny-ark"/);
  const ark = html.slice(html.indexOf('id="ark-sak"'), html.indexOf('</dialog>', html.indexOf('id="ark-sak"')));
  assert.ok(ark.includes('id="rost-meny-ark"'));
  for (const id of ['rost-meny', 'rost-meny-ark']) {
    const meny = html.slice(html.indexOf(`id="${id}"`), html.indexOf('</div>', html.indexOf(`id="${id}"`)));
    assert.deepEqual([...meny.matchAll(/data-vote="(\w+)" aria-label="(\w+)"/g)].map((m) => [m[1], m[2]]),
      [['up', 'Ja'], ['neutral', 'Kanske'], ['down', 'Nej']]);
  }
});

test('version.json säger samma version som package.json och appen', () => {
  const paket = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const ut = JSON.parse(readFileSync(new URL('../public/version.json', import.meta.url), 'utf8'));
  assert.deepEqual(ut, { version: paket.version });
});

test('kontomenyn är kh-account-menu i sidhuvudet, med appens namn, utloggning och version.json', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const paket = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const huvud = html.slice(html.indexOf('<kh-header '), html.indexOf('</kh-header>'));
  assert.match(huvud, /<div class="kh-header__trailing">\s*<kh-account-menu id="konto" app="Flyttlistan" sign-out-href="\/cdn-cgi\/access\/logout" version="\d+\.\d+\.\d+" version-url="version.json"><\/kh-account-menu>/);
  // Inställningar och Om är knappar (inga href) som öppnar vyerna via kh-account.
  assert.doesNotMatch(huvud, /settings-href|about-href/);
  // Menyn frågar när den kopplas in, så versionen står i sidan och ska vara den som körs.
  assert.match(huvud, new RegExp(`version="${paket.version.replaceAll('.', '\\.')}"`));
  assert.match(app, /addEventListener\('kh-account'/);
  assert.match(app, /addEventListener\('kh-update'/);
});

test('en ny version ger snackbaren "Ny version X finns" med Ladda om, och raden i Om-vyn', () => {
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.match(app, /meddela\(`Ny version \$\{e\.detail\.version\} finns`, \{ atgard: 'Ladda om'/);
  assert.match(app, /textContent = `Ny version \$\{e\.detail\.version\} finns`/);
  assert.match(html, /id="om-ladda-om" type="button">Ladda om</);
});

test('hashen #installningar och #om öppnar sin vy, allt annat listan', () => {
  assert.equal(undervyFranHash('#installningar'), 'installningar');
  assert.equal(undervyFranHash('#om'), 'om');
  for (const hash of ['', '#', '#annat', '#OM', '#om/x', undefined]) assert.equal(undervyFranHash(hash), null);
});

test('Inställningar och Om är vyer med toppraden och tillbakapilen, inte ark', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /ark-installningar|ark-om/);
  assert.doesNotMatch(app, /ark-installningar|ark-om/);
  for (const [id, rubrik] of [['vy-installningar', 'Inställningar'], ['vy-om', 'Om Flyttlistan']]) {
    const vy = html.slice(html.indexOf(`id="${id}"`), html.indexOf('</section>', html.indexOf(`id="${id}"`)));
    assert.match(vy, /<header class="kh-topbar">\s*<button class="kh-icon-btn kh-icon-btn--tonal" type="button" data-tillbaka aria-label="Tillbaka">/);
    assert.match(vy, new RegExp(`<h1 class="kh-topbar__title"[^>]*><kh-dots></kh-dots><span>${rubrik}</span></h1>`));
    assert.match(html.slice(html.indexOf(`id="${id}"`) - 10, html.indexOf(`id="${id}"`) + 40), /hidden/);
  }
  // Innehållet är det som låg i arken, med raden för en ny version.
  for (const id of ['tema-val', 'om-version', 'om-ny', 'om-ny-text', 'om-ladda-om']) assert.ok(html.includes(`id="${id}"`), id);
});

test('kontomenyn öppnar vyerna via hashen, och bakåt (hashchange) går tillbaka till listan', () => {
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /action === 'settings'\) oppnaUndervy\('#installningar'\)/);
  assert.match(app, /action === 'about'\) oppnaUndervy\('#om'\)/);
  assert.match(app, /addEventListener\('hashchange', visaVy\)/);
  assert.match(app, /koppla\(\);\n\s*visaVy\(\);/);
});

test('skarmbytesTyp: framåt in i en undervy, bakåt till listan, inget vid samma vy', () => {
  assert.equal(skarmbytesTyp(null, 'installningar'), 'kh-forward');
  assert.equal(skarmbytesTyp(null, 'om'), 'kh-forward');
  assert.equal(skarmbytesTyp('installningar', null), 'kh-back');
  assert.equal(skarmbytesTyp('om', null), 'kh-back');
  assert.equal(skarmbytesTyp('om', 'om'), null);
  assert.equal(skarmbytesTyp(null, null), null);
});
