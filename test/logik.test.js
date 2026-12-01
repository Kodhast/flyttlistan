// Reglerna och texterna i public/logik.js, som sidan och Workern delar.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  attSvaraPa, farSvara, fragarText, googleBild, grupper, nyFragaText, nyKnappText, pill, radText,
  rubrikAttSvara, rubrikLista,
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
  assert.deepEqual(pill(franBarnet, EVA, P), { text: 'Till er', ton: 'vantar' });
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
