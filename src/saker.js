// Sakerna: läsa, lägga till, svara och radera. Varje funktion tar databasen (D1 eller
// provens likadana), personen som frågar och det som skickats, och svarar med
// { status, data } – Workern gör om det till ett svar.

import { farSvara, fragaTill, SVAR } from '../public/logik.js';

const MAX_VAD = 200;
const MAX_TEXT = 1000;

function rensaText(varde, max) {
  if (varde === undefined || varde === null) return null;
  if (typeof varde !== 'string') return undefined;
  const t = varde.trim();
  if (t.length > max) return undefined;
  return t || null;
}

const fel = (status, meddelande) => ({ status, data: { fel: meddelande } });

export async function listaSaker(db) {
  const { results } = await db.prepare('SELECT * FROM sak ORDER BY skapad DESC, id').all();
  return { status: 200, data: results };
}

export async function laggTill(db, person, kropp, { nu, id }) {
  const vad = rensaText(kropp?.vad, MAX_VAD);
  if (!vad) return fel(400, 'Skriv vad det är.');
  const text = rensaText(kropp?.text, MAX_TEXT);
  if (text === undefined) return fel(400, `Texten får vara högst ${MAX_TEXT} tecken.`);
  const sak = {
    id, vad, text, skapad_av: person.id, fraga_till: fragaTill(person),
    svar: null, kommentar: null, svarad_av: null, skapad: nu, besvarad: null,
  };
  await db.prepare(
    'INSERT INTO sak (id, vad, text, skapad_av, fraga_till, skapad) VALUES (?, ?, ?, ?, ?, ?)',
  ).bind(sak.id, sak.vad, sak.text, sak.skapad_av, sak.fraga_till, sak.skapad).run();
  return { status: 201, data: sak };
}

async function hamta(db, id) {
  return db.prepare('SELECT * FROM sak WHERE id = ?').bind(id).first();
}

export async function svara(db, person, id, kropp, { nu }) {
  const sak = await hamta(db, id);
  if (!sak) return fel(404, 'Saken finns inte längre.');
  if (!farSvara(person, sak)) return fel(403, 'Den här frågan är inte till dig.');
  const svar = kropp?.svar ?? null;
  if (svar !== null && !SVAR.includes(svar)) return fel(400, 'Svaret ska vara ja, kanske eller nej.');
  const kommentar = rensaText(kropp?.kommentar, MAX_TEXT);
  if (kommentar === undefined) return fel(400, `Kommentaren får vara högst ${MAX_TEXT} tecken.`);
  const ny = svar === null
    ? { ...sak, svar: null, kommentar: null, svarad_av: null, besvarad: null }
    : { ...sak, svar, kommentar, svarad_av: person.id, besvarad: nu };
  await db.prepare('UPDATE sak SET svar = ?, kommentar = ?, svarad_av = ?, besvarad = ? WHERE id = ?')
    .bind(ny.svar, ny.kommentar, ny.svarad_av, ny.besvarad, id).run();
  return { status: 200, data: ny };
}

export async function radera(db, person, id) {
  const sak = await hamta(db, id);
  if (!sak) return { status: 204, data: null };
  if (sak.skapad_av !== person.id) return fel(403, 'Bara den som lade in saken kan radera den.');
  await db.prepare('DELETE FROM sak WHERE id = ?').bind(id).run();
  return { status: 204, data: null };
}
