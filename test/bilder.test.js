// Bilderna på en sak (issue 22): Workern hela vägen med D1 och R2 i minnet.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { hantera } from '../src/index.js';
import { glomNycklar } from '../src/access.js';
import { AUD, TEAM, NYCKEL, accessJwt, nyckellista } from './access-nycklar.mjs';
import { nyBucket, nyDatabas, PERSONER } from './hjalp.mjs';
import { bildStorlek, bildText, kanLaggaTillBild, kanTaBortBild, MAX_BILDER, MAX_BILD_BYTE } from '../public/logik.js';

const NU = Date.UTC(2026, 11, 3, 9, 0, 0);
const S = NU / 1000;
let env;
let nastaId;

beforeEach(() => {
  glomNycklar();
  nastaId = 0;
  env = { DB: nyDatabas(), BILDER: nyBucket(), ACCESS_TEAM: TEAM, ACCESS_AUD: AUD, PERSONER: JSON.stringify(PERSONER) };
});

const fetchFn = async () => nyckellista(NYCKEL);
const PER = 'per@exempel.se';
const EVA = 'eva@exempel.se';
const KLARA = 'klara@exempel.se';
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);

async function anrop(epost, metod, vag, { json, bild, typ = 'image/jpeg', jwt = true } = {}) {
  const headers = {};
  if (jwt) headers['cf-access-jwt-assertion'] = accessJwt({ email: epost }, { nu: S });
  let body;
  if (json !== undefined) { headers['content-type'] = 'application/json'; body = JSON.stringify(json); }
  if (bild !== undefined) { headers['content-type'] = typ; body = bild; }
  return hantera(new Request(`https://flytt.kodhast.com${vag}`, { method: metod, headers, body }), env,
    { nu: NU, fetchFn, id: () => `id-${++nastaId}` });
}
const data = async (svar) => {
  const t = await svar.text();
  return t ? JSON.parse(t) : null;
};
const sak = async (epost = PER, vad = 'Skrivbordet') => data(await anrop(epost, 'POST', '/api/saker', { json: { vad } }));
const saker = async (epost = PER) => data(await anrop(epost, 'GET', '/api/saker'));

test('en bild laddas upp, syns på saken och går att hämta', async () => {
  const s = await sak();
  const upp = await anrop(EVA, 'POST', `/api/saker/${s.id}/bilder`, { bild: JPEG });
  assert.equal(upp.status, 201);
  const bild = await data(upp);
  assert.deepEqual(bild, { id: 'id-2', skapad_av: 'eva', skapad: new Date(NU).toISOString() });
  assert.deepEqual((await saker(KLARA))[0].bilder, [bild]);
  assert.ok(env.BILDER.filer.has('bild/id-2.jpg'));

  const hamtad = await anrop(KLARA, 'GET', `/api/bilder/${bild.id}`);
  assert.equal(hamtad.status, 200);
  assert.equal(hamtad.headers.get('content-type'), 'image/jpeg');
  assert.match(hamtad.headers.get('cache-control'), /private.*immutable/);
  assert.deepEqual(new Uint8Array(await hamtad.arrayBuffer()), JPEG);
});

test('barnet får också ladda upp, och bilderna kommer i den ordning de lades upp', async () => {
  const s = await sak();
  await anrop(PER, 'POST', `/api/saker/${s.id}/bilder`, { bild: JPEG });
  await anrop(KLARA, 'POST', `/api/saker/${s.id}/bilder`, { bild: JPEG });
  assert.deepEqual((await saker())[0].bilder.map((b) => b.skapad_av), ['per', 'klara']);
});

test('ett svar på saken skickar med bilderna', async () => {
  const s = await sak();
  await anrop(PER, 'POST', `/api/saker/${s.id}/bilder`, { bild: JPEG });
  const svar = await data(await anrop(KLARA, 'PUT', `/api/saker/${s.id}/svar`, { json: { svar: 'ja' } }));
  assert.equal(svar.bilder.length, 1);
});

test('fel typ, tom, för stor, okänd sak och den sjunde bilden stoppas', async () => {
  const s = await sak();
  assert.equal((await anrop(PER, 'POST', `/api/saker/${s.id}/bilder`, { bild: JPEG, typ: 'image/png' })).status, 415);
  assert.equal((await anrop(PER, 'POST', `/api/saker/${s.id}/bilder`, { bild: new Uint8Array() })).status, 400);
  assert.equal((await anrop(PER, 'POST', `/api/saker/${s.id}/bilder`, { bild: new Uint8Array(MAX_BILD_BYTE + 1) })).status, 413);
  assert.equal((await anrop(PER, 'POST', '/api/saker/finns-inte/bilder', { bild: JPEG })).status, 404);
  for (let i = 0; i < MAX_BILDER; i++) {
    assert.equal((await anrop(PER, 'POST', `/api/saker/${s.id}/bilder`, { bild: JPEG })).status, 201);
  }
  const sjunde = await anrop(EVA, 'POST', `/api/saker/${s.id}/bilder`, { bild: JPEG });
  assert.equal(sjunde.status, 409);
  assert.equal((await saker())[0].bilder.length, MAX_BILDER);
  assert.equal(env.BILDER.filer.size, MAX_BILDER);
});

test('svarar inte R2 blir ingen rad kvar', async () => {
  const s = await sak();
  env.BILDER.fel = true;
  await assert.rejects(anrop(PER, 'POST', `/api/saker/${s.id}/bilder`, { bild: JPEG }), /R2/);
  assert.deepEqual((await saker())[0].bilder, []);
});

test('bara den som lade upp bilden kan ta bort den', async () => {
  const s = await sak();
  const bild = await data(await anrop(KLARA, 'POST', `/api/saker/${s.id}/bilder`, { bild: JPEG }));
  assert.equal((await anrop(PER, 'DELETE', `/api/bilder/${bild.id}`)).status, 403);
  assert.equal((await anrop(KLARA, 'DELETE', `/api/bilder/${bild.id}`)).status, 204);
  assert.deepEqual((await saker())[0].bilder, []);
  assert.equal(env.BILDER.filer.size, 0);
  assert.equal((await anrop(KLARA, 'GET', `/api/bilder/${bild.id}`)).status, 404);
  // En bild som redan är borta är ingen felsituation.
  assert.equal((await anrop(KLARA, 'DELETE', `/api/bilder/${bild.id}`)).status, 204);
});

test('en raderad sak tar sina bilder med sig, också ur R2', async () => {
  const s = await sak();
  const annan = await sak(PER, 'Gitarren');
  await anrop(PER, 'POST', `/api/saker/${s.id}/bilder`, { bild: JPEG });
  await anrop(KLARA, 'POST', `/api/saker/${s.id}/bilder`, { bild: JPEG });
  await anrop(PER, 'POST', `/api/saker/${annan.id}/bilder`, { bild: JPEG });
  assert.equal((await anrop(PER, 'DELETE', `/api/saker/${s.id}`)).status, 204);
  assert.deepEqual([...env.BILDER.filer.keys()], ['bild/id-5.jpg']);
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM bild').first()).n, 1);
});

test('utan inloggning kommer ingen åt bilderna', async () => {
  const s = await sak();
  const bild = await data(await anrop(PER, 'POST', `/api/saker/${s.id}/bilder`, { bild: JPEG }));
  assert.equal((await anrop(PER, 'GET', `/api/bilder/${bild.id}`, { jwt: false })).status, 403);
  assert.equal((await anrop(PER, 'POST', `/api/saker/${s.id}/bilder`, { bild: JPEG, jwt: false })).status, 403);
});

test('logiken: storlek, gränsen, vem som tar bort och texten i helskärmsvyn', () => {
  assert.deepEqual(bildStorlek(4000, 3000), { bredd: 1600, hojd: 1200 });
  assert.deepEqual(bildStorlek(3000, 4000), { bredd: 1200, hojd: 1600 });
  assert.deepEqual(bildStorlek(800, 600), { bredd: 800, hojd: 600 });
  assert.equal(kanLaggaTillBild({ bilder: [] }), true);
  assert.equal(kanLaggaTillBild({}), true);
  assert.equal(kanLaggaTillBild({ bilder: Array(MAX_BILDER).fill({}) }), false);
  const per = PERSONER[0];
  const klara = PERSONER[2];
  assert.equal(kanTaBortBild(per, { skapad_av: 'per' }), true);
  assert.equal(kanTaBortBild(klara, { skapad_av: 'per' }), false);
  const bild = { skapad_av: 'per', skapad: '2026-12-03T09:00:00.000Z' };
  assert.equal(bildText(0, 2, bild, klara, PERSONER), '1 av 2 · Pappa, 3 dec');
  assert.equal(bildText(1, 2, bild, PERSONER[1], PERSONER), '2 av 2 · Per, 3 dec');
  assert.equal(bildText(0, 1, bild, per, PERSONER), 'Du, 3 dec');
});
