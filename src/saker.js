// Sakerna: läsa, lägga till, ändra, svara och radera. Varje funktion tar databasen (D1 eller
// provens likadana), personen som frågar och det som skickats, och svarar med
// { status, data } – Workern gör om det till ett svar.

import {
  farSvara, finnsRedanText, forLangText, kanRosta, fragaTill, MAX_RADER, MAX_VAD, nyaSaker, nyckel, onskanSvar, SVAR, utfall,
} from '../public/logik.js';
import { somBild, taBortSakensBilder } from './bilder.js';

const MAX_TEXT = 1000;

function rensaText(varde, max) {
  if (varde === undefined || varde === null) return null;
  if (typeof varde !== 'string') return undefined;
  const t = varde.trim();
  if (t.length > max) return undefined;
  return t || null;
}

const fel = (status, meddelande) => ({ status, data: { fel: meddelande } });

/**
 * Saken som personen ser den (issue 19): barnets önskan (`onskan`, på föräldrarnas frågor),
 * föräldrarnas röster (`roster`, redan bara för saken), utfallet i `svar` och, för föräldrarna,
 * `olika`. Barnet ser rösterna först när rösterna avgjort saken.
 */
export function visa(sak, roster, person, personer) {
  const foraldrar = new Set(personer.filter((p) => p.roll === 'foralder').map((p) => p.id));
  const egna = roster
    .filter((r) => foraldrar.has(r.person_id))
    .map(({ person_id, svar, kommentar, tid }) => ({ person_id, svar, kommentar, tid }));
  const onskan = sak.fraga_till === 'barn' && sak.svar !== null
    ? { person_id: sak.svarad_av, svar: sak.svar, kommentar: sak.kommentar, tid: sak.besvarad }
    : null;
  const ny = { ...sak, onskan };
  const { svar, olika } = utfall(egna, personer, onskanSvar(ny));
  const avgjortAvBarnet = onskanSvar(ny) === 'nej';
  const forelder = person.roll === 'foralder';
  let besvarad = null;
  if (avgjortAvBarnet) besvarad = onskan.tid;
  else if (svar !== null) besvarad = [onskan?.tid, ...egna.map((r) => r.tid)].filter(Boolean).sort().at(-1);
  return {
    ...ny,
    svar,
    kommentar: null,
    svarad_av: null,
    besvarad,
    olika: forelder && olika,
    roster: forelder || (svar !== null && !avgjortAvBarnet) ? egna : [],
  };
}

export async function listaSaker(db, person, personer) {
  const [{ results: saker }, { results: roster }, { results: bilder }] = await Promise.all([
    db.prepare('SELECT * FROM sak ORDER BY skapad DESC, id').all(),
    db.prepare('SELECT * FROM rost ORDER BY tid, person_id').all(),
    db.prepare('SELECT * FROM bild ORDER BY skapad, id').all(),
  ]);
  const perSak = Map.groupBy(roster, (r) => r.sak_id);
  const bilderPerSak = Map.groupBy(bilder, (b) => b.sak_id);
  return {
    status: 200,
    data: saker.map((s) => ({
      ...visa(s, perSak.get(s.id) ?? [], person, personer),
      bilder: (bilderPerSak.get(s.id) ?? []).map(somBild),
    })),
  };
}

/** En ny sak som den som lade in den ser den: inget svar och inga röster än. */
const somNy = (sak) => ({ ...sak, onskan: null, olika: false, roster: [], bilder: [] });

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
  return { status: 201, data: somNy(sak) };
}

/**
 * Flera saker på en gång: { saker: ["…", "…"] }. Alla rader prövas först och läggs sedan
 * in i en batch, allt eller inget. Det som redan finns (eller står två gånger) hoppas över.
 */
export async function laggTillFlera(db, person, kropp, { nu, nyttId }) {
  const in_ = kropp?.saker;
  if (!Array.isArray(in_) || !in_.length) return fel(400, 'Skriv minst en sak.');
  if (in_.length > MAX_RADER) return fel(400, `Högst ${MAX_RADER} saker på en gång.`);
  const rader = [];
  for (const [i, v] of in_.entries()) {
    if (typeof v !== 'string' || !v.trim()) return fel(400, `Rad ${i + 1} är tom.`);
    if (v.trim().length > MAX_VAD) return fel(400, forLangText(i + 1));
    rader.push({ rad: i + 1, vad: v.trim() });
  }
  const { results } = await db.prepare('SELECT vad FROM sak').all();
  const { nya, overhoppade } = nyaSaker(rader, results);
  const saker = nya.map((r) => ({
    id: nyttId(), vad: r.vad, text: null, skapad_av: person.id, fraga_till: fragaTill(person),
    svar: null, kommentar: null, svarad_av: null, skapad: nu, besvarad: null,
  }));
  if (saker.length) {
    const insert = db.prepare('INSERT INTO sak (id, vad, text, skapad_av, fraga_till, skapad) VALUES (?, ?, ?, ?, ?, ?)');
    await db.batch(saker.map((s) => insert.bind(s.id, s.vad, s.text, s.skapad_av, s.fraga_till, s.skapad)));
  }
  return { status: saker.length ? 201 : 200, data: { saker: saker.map(somNy), overhoppade: overhoppade.length } };
}

async function hamta(db, id) {
  return db.prepare('SELECT * FROM sak WHERE id = ?').bind(id).first();
}

export async function svara(db, person, personer, id, kropp, { nu }) {
  const sak = await hamta(db, id);
  if (!sak) return fel(404, 'Saken finns inte längre.');
  if (!farSvara(person, sak)) return fel(403, 'Den här frågan är inte till dig.');
  const svar = kropp?.svar ?? null;
  if (svar !== null && !SVAR.includes(svar)) return fel(400, 'Svaret ska vara ja, kanske eller nej.');
  const kommentar = rensaText(kropp?.kommentar, MAX_TEXT);
  if (kommentar === undefined) return fel(400, `Kommentaren får vara högst ${MAX_TEXT} tecken.`);
  if (person.roll === 'foralder') {
    // Föräldrarna: den egna rösten, en rad per förälder och sak, på alla rader (issue 19).
    // Där barnet sagt nej tas ingen ny röst emot (sidan visar ingen röstknapp), men en
    // gammal går att ta bort.
    const medOnskan = { ...sak, onskan: sak.fraga_till === 'barn' && sak.svar !== null ? { svar: sak.svar } : null };
    if (svar !== null && !kanRosta(person, medOnskan)) return fel(409, 'Barnet har redan sagt nej.');
    if (svar === null) {
      await db.prepare('DELETE FROM rost WHERE sak_id = ? AND person_id = ?').bind(id, person.id).run();
    } else {
      await db.prepare(
        'INSERT INTO rost (sak_id, person_id, svar, kommentar, tid) VALUES (?, ?, ?, ?, ?) '
        + 'ON CONFLICT (sak_id, person_id) DO UPDATE SET svar = excluded.svar, kommentar = excluded.kommentar, tid = excluded.tid',
      ).bind(id, person.id, svar, kommentar, nu).run();
    }
  } else {
    // Barnet: önskan på föräldrarnas frågor.
    const ny = svar === null
      ? { svar: null, kommentar: null, svarad_av: null, besvarad: null }
      : { svar, kommentar, svarad_av: person.id, besvarad: nu };
    await db.prepare('UPDATE sak SET svar = ?, kommentar = ?, svarad_av = ?, besvarad = ? WHERE id = ?')
      .bind(ny.svar, ny.kommentar, ny.svarad_av, ny.besvarad, id).run();
    Object.assign(sak, ny);
  }
  const { results } = await db.prepare('SELECT * FROM rost WHERE sak_id = ? ORDER BY tid, person_id').bind(id).all();
  const { results: bilder } = await db.prepare('SELECT * FROM bild WHERE sak_id = ? ORDER BY skapad, id').bind(id).all();
  return { status: 200, data: { ...visa(sak, results, person, personer), bilder: bilder.map(somBild) } };
}

/**
 * Den som lade in saken ändrar titeln och texten (issue 27). Svar, röster och bilder ligger
 * kvar: ändringen är till för stavfel. En annan sak med samma titel ger 409.
 */
export async function andra(db, person, personer, id, kropp) {
  const sak = await hamta(db, id);
  if (!sak) return fel(404, 'Saken finns inte längre.');
  if (sak.skapad_av !== person.id) return fel(403, 'Bara den som lade in saken kan ändra den.');
  const vad = rensaText(kropp?.vad, MAX_VAD);
  if (!vad) return fel(400, 'Skriv vad det är.');
  const text = rensaText(kropp?.text, MAX_TEXT);
  if (text === undefined) return fel(400, `Texten får vara högst ${MAX_TEXT} tecken.`);
  const { results: ovriga } = await db.prepare('SELECT vad FROM sak WHERE id != ?').bind(id).all();
  if (ovriga.some((s) => nyckel(s.vad) === nyckel(vad))) return fel(409, finnsRedanText(vad));
  await db.prepare('UPDATE sak SET vad = ?, text = ? WHERE id = ?').bind(vad, text, id).run();
  Object.assign(sak, { vad, text });
  const { results } = await db.prepare('SELECT * FROM rost WHERE sak_id = ? ORDER BY tid, person_id').bind(id).all();
  const { results: bilder } = await db.prepare('SELECT * FROM bild WHERE sak_id = ? ORDER BY skapad, id').bind(id).all();
  return { status: 200, data: { ...visa(sak, results, person, personer), bilder: bilder.map(somBild) } };
}

/** Raderar saken med dess röster och bilder; bilderna tas ur R2 först (issue 22). */
export async function radera(db, bucket, person, id) {
  const sak = await hamta(db, id);
  if (!sak) return { status: 204, data: null };
  if (sak.skapad_av !== person.id) return fel(403, 'Bara den som lade in saken kan radera den.');
  await taBortSakensBilder(db, bucket, id);
  await db.batch([
    db.prepare('DELETE FROM bild WHERE sak_id = ?').bind(id),
    db.prepare('DELETE FROM rost WHERE sak_id = ?').bind(id),
    db.prepare('DELETE FROM sak WHERE id = ?').bind(id),
  ]);
  return { status: 204, data: null };
}
