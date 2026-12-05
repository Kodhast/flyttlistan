// Workern hela vägen: Access-token in, D1 i minnet, JSON ut. Inget nät och ingen klocka.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { hantera } from '../src/index.js';
import { glomNycklar } from '../src/access.js';
import { lasPersoner } from '../src/personer.js';
import { AUD, TEAM, NYCKEL, accessJwt, nyckellista } from './access-nycklar.mjs';
import { nyBucket, nyDatabas, PERSONER } from './hjalp.mjs';

const NU = Date.UTC(2026, 10, 30, 19, 0, 0);
const S = NU / 1000;
let env;
let nastaId;

beforeEach(() => {
  glomNycklar();
  nastaId = 0;
  env = { DB: nyDatabas(), BILDER: nyBucket(), ACCESS_TEAM: TEAM, ACCESS_AUD: AUD, PERSONER: JSON.stringify(PERSONER) };
});

const fetchFn = async () => nyckellista(NYCKEL);

async function anrop(epost, metod, vag, kropp, { jwt, beroenden = {} } = {}) {
  const headers = {};
  const token = jwt ?? (epost ? accessJwt({ email: epost }, { nu: S }) : null);
  if (token) headers['cf-access-jwt-assertion'] = token;
  if (kropp !== undefined) headers['content-type'] = 'application/json';
  const svar = await hantera(new Request(`https://flytt.kodhast.com${vag}`, {
    method: metod, headers, body: kropp === undefined ? undefined : JSON.stringify(kropp),
  }), env, { nu: NU, fetchFn, id: () => `sak-${++nastaId}`, ...beroenden });
  const text = await svar.text();
  return { status: svar.status, data: text ? JSON.parse(text) : null };
}

const PER = 'per@exempel.se';
const EVA = 'eva@exempel.se';
const KLARA = 'klara@exempel.se';

test('utan token, med en okänd e-post eller fel aud kommer ingen in', async () => {
  assert.equal((await anrop(null, 'GET', '/api/saker')).status, 403);
  assert.equal((await anrop('granne@exempel.se', 'GET', '/api/saker')).status, 403);
  const felAud = accessJwt({ email: PER, aud: ['en-annan-app'] }, { nu: S });
  assert.equal((await anrop(null, 'GET', '/api/saker', undefined, { jwt: felAud })).status, 403);
  // Huvudet med e-posten är osignerat och räknas inte.
  const r = await hantera(new Request('https://flytt.kodhast.com/api/saker', {
    headers: { 'cf-access-authenticated-user-email': PER },
  }), env, { nu: NU, fetchFn });
  assert.equal(r.status, 403);
});

test('går nycklarna inte att hämta svarar Workern 503, inte 403', async () => {
  const r = await anrop(PER, 'GET', '/api/saker', undefined, { beroenden: { fetchFn: async () => { throw new Error('nere'); } } });
  assert.equal(r.status, 503);
});

test('jag ger personen med e-post och de andra utan', async () => {
  const { status, data } = await anrop(KLARA, 'GET', '/api/jag');
  assert.equal(status, 200);
  assert.deepEqual(data.jag, { id: 'klara', namn: 'Klara', kallas: 'Klara', roll: 'barn', epost: KLARA });
  assert.equal(data.personer.length, 3);
  assert.ok(data.personer.every((p) => !('epost' in p)));
});

test('e-posten jämförs utan hänsyn till stora bokstäver', async () => {
  assert.equal((await anrop('Per@Exempel.SE', 'GET', '/api/jag')).data.jag.id, 'per');
});

test('en förälder frågar barnet, barnet frågar föräldrarna', async () => {
  const fran = await anrop(PER, 'POST', '/api/saker', { vad: '  Skrivbordet ', text: 'Trångt i nya rummet' });
  assert.equal(fran.status, 201);
  assert.equal(fran.data.vad, 'Skrivbordet');
  assert.equal(fran.data.fraga_till, 'barn');
  assert.equal(fran.data.skapad_av, 'per');
  assert.equal(fran.data.skapad, new Date(NU).toISOString());

  const till = await anrop(KLARA, 'POST', '/api/saker', { vad: 'Akvariet' });
  assert.equal(till.data.fraga_till, 'foraldrar');
  assert.equal(till.data.text, null);

  const lista = await anrop(EVA, 'GET', '/api/saker');
  assert.deepEqual(lista.data.map((s) => s.vad).sort(), ['Akvariet', 'Skrivbordet']);
});

test('en sak utan namn, för lång text eller utan JSON tas inte emot', async () => {
  assert.equal((await anrop(PER, 'POST', '/api/saker', { vad: '   ' })).status, 400);
  assert.equal((await anrop(PER, 'POST', '/api/saker', { vad: 'x'.repeat(201) })).status, 400);
  assert.equal((await anrop(PER, 'POST', '/api/saker', { vad: 'Lampa', text: 'x'.repeat(1001) })).status, 400);
  const utanJson = await hantera(new Request('https://flytt.kodhast.com/api/saker', {
    method: 'POST', headers: { 'cf-access-jwt-assertion': accessJwt({ email: PER }, { nu: S }), 'content-type': 'application/x-www-form-urlencoded' }, body: 'vad=Lampa',
  }), env, { nu: NU, fetchFn });
  assert.equal(utanJson.status, 415);
  assert.deepEqual((await anrop(PER, 'GET', '/api/saker')).data, []);
});

test('flera saker läggs in på en gång och det som redan finns hoppas över', async () => {
  await anrop(PER, 'POST', '/api/saker', { vad: 'Sängen' });
  const r = await anrop(EVA, 'POST', '/api/saker', { saker: ['Lego-lådan', ' Skrivbordsstolen ', 'sängen', 'lego-lådan', 'Gosedjuren'] });
  assert.equal(r.status, 201);
  assert.equal(r.data.overhoppade, 2);
  assert.deepEqual(r.data.saker.map((s) => s.vad), ['Lego-lådan', 'Skrivbordsstolen', 'Gosedjuren']);
  assert.deepEqual(r.data.saker.map((s) => s.id), ['sak-2', 'sak-3', 'sak-4']);
  assert.ok(r.data.saker.every((s) => s.fraga_till === 'barn' && s.skapad_av === 'eva' && s.text === null));
  assert.equal((await anrop(KLARA, 'GET', '/api/saker')).data.length, 4);

  const fran = await anrop(KLARA, 'POST', '/api/saker', { saker: ['Akvariet', 'Studsmattan'] });
  assert.ok(fran.data.saker.every((s) => s.fraga_till === 'foraldrar'));

  const inget = await anrop(PER, 'POST', '/api/saker', { saker: ['Akvariet'] });
  assert.deepEqual([inget.status, inget.data], [200, { saker: [], overhoppade: 1 }]);
});

test('flera saker: en ogiltig rad stoppar alla', async () => {
  const forLang = await anrop(PER, 'POST', '/api/saker', { saker: ['Lego', 'x'.repeat(201), 'Stolen'] });
  assert.deepEqual([forLang.status, forLang.data.fel], [400, 'Rad 2 är för lång. Korta den till högst 200 tecken.']);
  assert.equal((await anrop(PER, 'POST', '/api/saker', { saker: ['Lego', '  '] })).status, 400);
  assert.equal((await anrop(PER, 'POST', '/api/saker', { saker: ['Lego', 3] })).status, 400);
  assert.equal((await anrop(PER, 'POST', '/api/saker', { saker: [] })).status, 400);
  const manga = Array.from({ length: 101 }, (_, i) => `Sak ${i}`);
  assert.equal((await anrop(PER, 'POST', '/api/saker', { saker: manga })).status, 400);
  assert.deepEqual((await anrop(PER, 'GET', '/api/saker')).data, []);
  assert.equal((await anrop(PER, 'POST', '/api/saker', { saker: manga.slice(0, 100) })).data.saker.length, 100);
});

test('flera saker: går batchen fel läggs ingen in', async () => {
  // Två lika id ger ett fel i databasen mitt i batchen.
  const r = hantera(new Request('https://flytt.kodhast.com/api/saker', {
    method: 'POST',
    headers: { 'cf-access-jwt-assertion': accessJwt({ email: PER }, { nu: S }), 'content-type': 'application/json' },
    body: JSON.stringify({ saker: ['Lego', 'Stolen'] }),
  }), env, { nu: NU, fetchFn, id: () => 'samma' });
  await assert.rejects(r);
  assert.deepEqual((await anrop(PER, 'GET', '/api/saker')).data, []);
});

test('barnet svarar på föräldrarnas frågor, inte på sina egna, och önskan sparas', async () => {
  await anrop(PER, 'POST', '/api/saker', { vad: 'Skrivbordet' });
  const svar = await anrop(KLARA, 'PUT', '/api/saker/sak-1/svar', { svar: 'kanske', kommentar: 'Om det får plats' });
  assert.equal(svar.status, 200);
  assert.deepEqual(svar.data.onskan, { person_id: 'klara', svar: 'kanske', kommentar: 'Om det får plats', tid: new Date(NU).toISOString() });
  // Önskan kanske: raden väntar på föräldrarna.
  assert.deepEqual([svar.data.svar, svar.data.kommentar, svar.data.svarad_av, svar.data.roster], [null, null, null, []]);

  await anrop(KLARA, 'POST', '/api/saker', { vad: 'Akvariet' });
  assert.equal((await anrop(KLARA, 'PUT', '/api/saker/sak-2/svar', { svar: 'ja' })).status, 403);
});

test('föräldrarna röstar på en föräldrafråga, också den som frågade (issue 19)', async () => {
  await anrop(EVA, 'POST', '/api/saker', { vad: 'Lådan med gamla lego' });
  // Före barnets svar: ett ja sparas, men raden väntar på barnet.
  const tidig = await anrop(PER, 'PUT', '/api/saker/sak-1/svar', { svar: 'ja', kommentar: 'Gärna' });
  assert.equal(tidig.status, 200);
  assert.deepEqual([tidig.data.svar, tidig.data.onskan, tidig.data.roster.map((r) => [r.person_id, r.svar])], [null, null, [['per', 'ja']]]);
  assert.deepEqual((await anrop(KLARA, 'GET', '/api/saker')).data[0].roster, []);

  // Barnet vill ha den: Pers röst avgör.
  const klara = await anrop(KLARA, 'PUT', '/api/saker/sak-1/svar', { svar: 'ja' });
  assert.deepEqual([klara.data.svar, klara.data.roster.map((r) => r.person_id)], ['ja', ['per']]);

  // Eva, som frågade, säger nej: ett nej avgör, också mot Pers ja (Mats val), och barnet ser rösterna.
  const eva = await anrop(EVA, 'PUT', '/api/saker/sak-1/svar', { svar: 'nej' });
  assert.deepEqual([eva.data.svar, eva.data.olika], ['nej', false]);
  const barnet = (await anrop(KLARA, 'GET', '/api/saker')).data[0];
  assert.deepEqual([barnet.svar, barnet.olika, barnet.roster.map((r) => r.person_id), barnet.onskan.svar], ['nej', false, ['eva', 'per'], 'ja']);

  // Eva ändrar sig till kanske: olika för föräldrarna, väntar för barnet.
  const kanske = await anrop(EVA, 'PUT', '/api/saker/sak-1/svar', { svar: 'kanske' });
  assert.deepEqual([kanske.data.svar, kanske.data.olika], [null, true]);
  assert.deepEqual((await anrop(KLARA, 'GET', '/api/saker')).data[0].roster, []);

  // Barnet ändrar sig till nej: nej, och rösterna visas inte för barnet.
  const nej = await anrop(KLARA, 'PUT', '/api/saker/sak-1/svar', { svar: 'nej' });
  assert.deepEqual([nej.data.svar, nej.data.olika, nej.data.roster, nej.data.besvarad], ['nej', false, [], new Date(NU).toISOString()]);
  const per = (await anrop(PER, 'GET', '/api/saker')).data[0];
  assert.deepEqual([per.svar, per.olika, per.roster.length], ['nej', false, 2]);
  // Efter barnets nej tas ingen ny röst emot, men den egna går att ta bort.
  assert.equal((await anrop(PER, 'PUT', '/api/saker/sak-1/svar', { svar: 'ja' })).status, 409);
  assert.equal((await anrop(PER, 'GET', '/api/saker')).data[0].roster.find((r) => r.person_id === 'per').svar, 'ja');

  // Tillbaka till ja: rösterna gäller igen.
  assert.deepEqual((await anrop(KLARA, 'PUT', '/api/saker/sak-1/svar', { svar: 'ja' })).data.svar, null);
  assert.equal((await anrop(PER, 'GET', '/api/saker')).data[0].olika, true);
});

test('gamla föräldrafrågor: barnets ja väntar nu på föräldrarna, barnets nej står kvar', async () => {
  env.DB.exec(`INSERT INTO sak (id, vad, skapad_av, fraga_till, svar, kommentar, svarad_av, skapad, besvarad) VALUES
    ('a', 'Gitarren', 'per', 'barn', 'ja', 'Jag spelar varje dag', 'klara', '2026-11-30T10:00:00.000Z', '2026-11-30T12:00:00.000Z'),
    ('b', 'Gamla cykeln', 'eva', 'barn', 'nej', NULL, 'klara', '2026-11-30T10:00:00.000Z', '2026-11-30T12:00:00.000Z')`);
  const saker = (await anrop(EVA, 'GET', '/api/saker')).data;
  const gitarren = saker.find((s) => s.id === 'a');
  const cykeln = saker.find((s) => s.id === 'b');
  assert.deepEqual([gitarren.svar, gitarren.onskan.kommentar, gitarren.besvarad], [null, 'Jag spelar varje dag', null]);
  assert.deepEqual([cykeln.svar, cykeln.besvarad], ['nej', '2026-11-30T12:00:00.000Z']);
});

test('barnets frågor: en förälders röst räcker', async () => {
  const ny = await anrop(KLARA, 'POST', '/api/saker', { vad: 'Akvariet' });
  assert.deepEqual([ny.data.roster, ny.data.olika, ny.data.onskan], [[], false, null]);
  assert.equal((await anrop(KLARA, 'GET', '/api/saker')).data[0].svar, null);

  const per = await anrop(PER, 'PUT', '/api/saker/sak-1/svar', { svar: 'ja', kommentar: 'Gärna' });
  assert.equal(per.status, 200);
  assert.deepEqual([per.data.svar, per.data.besvarad], ['ja', new Date(NU).toISOString()]);
  assert.deepEqual(per.data.roster.map((r) => [r.person_id, r.svar, r.kommentar]), [['per', 'ja', 'Gärna']]);
  // Avgjort: barnet ser rösten.
  const barnet = (await anrop(KLARA, 'GET', '/api/saker')).data[0];
  assert.deepEqual([barnet.svar, barnet.roster.map((r) => r.person_id)], ['ja', ['per']]);

  const eva = await anrop(EVA, 'PUT', '/api/saker/sak-1/svar', { svar: 'ja' });
  assert.deepEqual([eva.data.svar, eva.data.olika, eva.data.roster.length], ['ja', false, 2]);
});

test('barnets frågor: olika röster är olika för föräldrarna och väntar för barnet', async () => {
  await anrop(KLARA, 'POST', '/api/saker', { vad: 'Studsmattan' });
  await anrop(PER, 'PUT', '/api/saker/sak-1/svar', { svar: 'ja' });
  const eva = await anrop(EVA, 'PUT', '/api/saker/sak-1/svar', { svar: 'kanske', kommentar: 'Ingen plats' });
  assert.deepEqual([eva.data.svar, eva.data.olika], [null, true]);
  const barnet = (await anrop(KLARA, 'GET', '/api/saker')).data[0];
  assert.deepEqual([barnet.svar, barnet.olika, barnet.roster], [null, false, []]);

  // Eva säger nej: ett nej avgör, också mot Pers ja (Mats val).
  const evasNej = await anrop(EVA, 'PUT', '/api/saker/sak-1/svar', { svar: 'nej', kommentar: 'Ingen plats' });
  assert.deepEqual([evasNej.data.svar, evasNej.data.olika], ['nej', false]);

  // Per ändrar sig: samma rad, inte en till.
  const andrad = await anrop(PER, 'PUT', '/api/saker/sak-1/svar', { svar: 'nej' });
  assert.deepEqual([andrad.data.svar, andrad.data.olika, andrad.data.roster.length], ['nej', false, 2]);

  // Ångra tar bara bort Pers egen röst; Evas röst avgör då ensam.
  const tillbaka = await anrop(PER, 'PUT', '/api/saker/sak-1/svar', { svar: null });
  assert.deepEqual(tillbaka.data.roster.map((r) => [r.person_id, r.svar]), [['eva', 'nej']]);
  assert.equal(tillbaka.data.svar, 'nej');
  assert.equal((await anrop(PER, 'PUT', '/api/saker/sak-1/svar', { svar: 'kanske ja' })).status, 400);
});

test('barnets frågor: bara nuvarande föräldrars röster räknas', async () => {
  await anrop(KLARA, 'POST', '/api/saker', { vad: 'Sängen' });
  await anrop(PER, 'PUT', '/api/saker/sak-1/svar', { svar: 'ja' });
  await anrop(EVA, 'PUT', '/api/saker/sak-1/svar', { svar: 'nej' });
  assert.equal((await anrop(PER, 'GET', '/api/saker')).data[0].svar, 'nej');
  env.PERSONER = JSON.stringify(PERSONER.filter((p) => p.id !== 'eva'));
  const lista = (await anrop(PER, 'GET', '/api/saker')).data[0];
  assert.deepEqual([lista.svar, lista.olika, lista.roster.map((r) => r.person_id)], ['ja', false, ['per']]);
});

test('en raderad sak tar sina röster med sig', async () => {
  await anrop(KLARA, 'POST', '/api/saker', { vad: 'Pärlplattorna' });
  await anrop(PER, 'PUT', '/api/saker/sak-1/svar', { svar: 'ja' });
  assert.equal((await anrop(KLARA, 'DELETE', '/api/saker/sak-1')).status, 204);
  assert.deepEqual((await env.DB.prepare('SELECT * FROM rost').all()).results, []);
});

test('migreringen gör dagens svar på barnets frågor till en röst', async () => {
  const db = nyDatabas({ fore: '0002' });
  db.exec(`INSERT INTO sak (id, vad, skapad_av, fraga_till, svar, kommentar, svarad_av, skapad, besvarad) VALUES
    ('a', 'Akvariet', 'klara', 'foraldrar', 'nej', 'Det läcker', 'eva', '2026-11-30T10:00:00.000Z', '2026-11-30T11:00:00.000Z'),
    ('b', 'Sängen', 'klara', 'foraldrar', NULL, NULL, NULL, '2026-11-30T10:00:00.000Z', NULL),
    ('c', 'Gitarren', 'per', 'barn', 'ja', NULL, 'klara', '2026-11-30T10:00:00.000Z', '2026-11-30T12:00:00.000Z')`);
  db.migrera('0002');
  assert.deepEqual((await db.prepare('SELECT * FROM rost').all()).results,
    [{ sak_id: 'a', person_id: 'eva', svar: 'nej', kommentar: 'Det läcker', tid: '2026-11-30T11:00:00.000Z' }]);
  const saker = (await db.prepare('SELECT id, svar, svarad_av FROM sak ORDER BY id').all()).results;
  assert.deepEqual(saker, [
    { id: 'a', svar: null, svarad_av: null },
    { id: 'b', svar: null, svarad_av: null },
    { id: 'c', svar: 'ja', svarad_av: 'klara' },
  ]);
});

test('ett svar kan ändras och tas tillbaka, men bara till ja, kanske eller nej', async () => {
  await anrop(PER, 'POST', '/api/saker', { vad: 'Gitarren' });
  assert.equal((await anrop(KLARA, 'PUT', '/api/saker/sak-1/svar', { svar: 'kanske' })).status, 200);
  assert.equal((await anrop(KLARA, 'PUT', '/api/saker/sak-1/svar', { svar: 'ja' })).data.onskan.svar, 'ja');
  assert.equal((await anrop(KLARA, 'PUT', '/api/saker/sak-1/svar', { svar: 'kanske ja' })).status, 400);
  const tillbaka = await anrop(KLARA, 'PUT', '/api/saker/sak-1/svar', { svar: null });
  assert.deepEqual([tillbaka.data.svar, tillbaka.data.onskan, tillbaka.data.besvarad], [null, null, null]);
  // Barnets Ångra rör inte föräldrarnas röster.
  await anrop(PER, 'PUT', '/api/saker/sak-1/svar', { svar: 'ja' });
  await anrop(KLARA, 'PUT', '/api/saker/sak-1/svar', { svar: 'ja' });
  const igen = await anrop(KLARA, 'PUT', '/api/saker/sak-1/svar', { svar: null });
  assert.deepEqual(igen.data.roster, []);
  assert.deepEqual((await anrop(PER, 'GET', '/api/saker')).data[0].roster.map((r) => r.person_id), ['per']);
  assert.equal((await anrop(KLARA, 'PUT', '/api/saker/saknas/svar', { svar: 'ja' })).status, 404);
});

test('bara den som lade in saken kan radera den', async () => {
  await anrop(PER, 'POST', '/api/saker', { vad: 'Sittsäcken' });
  assert.equal((await anrop(EVA, 'DELETE', '/api/saker/sak-1')).status, 403);
  assert.equal((await anrop(KLARA, 'DELETE', '/api/saker/sak-1')).status, 403);
  assert.equal((await anrop(PER, 'DELETE', '/api/saker/sak-1')).status, 204);
  assert.deepEqual((await anrop(PER, 'GET', '/api/saker')).data, []);
  // En sak som redan är borta är ingen felsituation.
  assert.equal((await anrop(PER, 'DELETE', '/api/saker/sak-1')).status, 204);
});

test('den som lade in saken ändrar titel och text, och svaren ligger kvar (issue 27)', async () => {
  await anrop(PER, 'POST', '/api/saker', { vad: 'Gitaren', text: 'Den gamla' });
  await anrop(PER, 'POST', '/api/saker', { vad: 'Sittsäcken' });
  await anrop(KLARA, 'PUT', '/api/saker/sak-1/svar', { svar: 'ja', kommentar: 'Jag spelar' });
  await anrop(EVA, 'PUT', '/api/saker/sak-1/svar', { svar: 'ja' });
  const r = await anrop(PER, 'PATCH', '/api/saker/sak-1', { vad: '  Gitarren ', text: '' });
  assert.equal(r.status, 200);
  assert.deepEqual([r.data.vad, r.data.text, r.data.svar, r.data.onskan.kommentar], ['Gitarren', null, 'ja', 'Jag spelar']);
  assert.deepEqual(r.data.roster.map((x) => x.person_id), ['eva']);
  const lista = (await anrop(KLARA, 'GET', '/api/saker')).data.find((s) => s.id === 'sak-1');
  assert.deepEqual([lista.vad, lista.svar], ['Gitarren', 'ja']);
});

test('bara den som lade in saken kan ändra den, och inte till en titel som redan finns', async () => {
  await anrop(PER, 'POST', '/api/saker', { vad: 'Gitarren' });
  await anrop(PER, 'POST', '/api/saker', { vad: 'Sittsäcken' });
  assert.equal((await anrop(EVA, 'PATCH', '/api/saker/sak-1', { vad: 'Gitarr' })).status, 403);
  assert.equal((await anrop(KLARA, 'PATCH', '/api/saker/sak-1', { vad: 'Gitarr' })).status, 403);
  assert.equal((await anrop(PER, 'PATCH', '/api/saker/saknas', { vad: 'Gitarr' })).status, 404);
  assert.equal((await anrop(PER, 'PATCH', '/api/saker/sak-1', { vad: '  ' })).status, 400);
  assert.equal((await anrop(PER, 'PATCH', '/api/saker/sak-1', { vad: 'x'.repeat(201) })).status, 400);
  assert.equal((await anrop(PER, 'PATCH', '/api/saker/sak-1', { vad: 'Gitarr', text: 'x'.repeat(1001) })).status, 400);
  const dubblett = await anrop(PER, 'PATCH', '/api/saker/sak-1', { vad: 'sittsäcken ' });
  assert.deepEqual([dubblett.status, dubblett.data.fel], [409, 'sittsäcken finns redan i listan.']);
  // Samma titel med annat skiftläge på saken själv går bra.
  assert.equal((await anrop(PER, 'PATCH', '/api/saker/sak-1', { vad: 'GITARREN' })).data.vad, 'GITARREN');
});

test('lokalt väljer LOKAL_SOM personen, men bara på localhost', async () => {
  env.LOKAL_SOM = 'klara';
  const lokalt = await hantera(new Request('http://localhost:8787/api/jag'), env, { nu: NU, fetchFn });
  assert.equal((await lokalt.json()).jag.id, 'klara');
  const skarpt = await hantera(new Request('https://flytt.kodhast.com/api/jag'), env, { nu: NU, fetchFn });
  assert.equal(skarpt.status, 403);
});

test('okända vägar ger 404 och trasiga PERSONER 500', async () => {
  assert.equal((await anrop(PER, 'GET', '/api/okant')).status, 404);
  assert.equal((await anrop(PER, 'PATCH', '/api/saker')).status, 404);
  env.PERSONER = '[{"id":"x"}]';
  assert.equal((await anrop(PER, 'GET', '/api/saker')).status, 500);
});

test('PERSONER kontrolleras: roll, dubbletter och kallas', () => {
  assert.throws(() => lasPersoner(''), /giltig JSON/);
  assert.throws(() => lasPersoner('[]'), /tom/);
  assert.throws(() => lasPersoner('[{"id":"a","namn":"A","epost":"a@x","roll":"vuxen"}]'), /roll/);
  assert.throws(() => lasPersoner('[{"id":"a","namn":"A","epost":"a@x","roll":"barn"},{"id":"a","namn":"B","epost":"b@x","roll":"barn"}]'), /två gånger/);
  const [p] = lasPersoner('[{"id":"a","namn":"Eva","epost":" A@X.se ","roll":"foralder"}]');
  assert.equal(p.kallas, 'Eva');
  assert.equal(p.epost, 'a@x.se');
});
