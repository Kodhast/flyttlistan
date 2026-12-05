// Bilderna på en sak (issue 22): ladda upp, visa och ta bort. Raden står i D1 (`bild`),
// själva bilden i R2 (`BILDER`) under bild/<id>.jpg. Alla tre personerna får lägga upp
// bilder på alla saker; bara den som lade upp en bild får ta bort den.

import { kanTaBortBild, MAX_BILDER, MAX_BILD_BYTE } from '../public/logik.js';

const fel = (status, meddelande) => ({ status, data: { fel: meddelande } });

/** Nyckeln i R2. */
export const bildNyckel = (id) => `bild/${id}.jpg`;

/** Bilden som klienten ser den. */
export const somBild = ({ id, skapad_av, skapad }) => ({ id, skapad_av, skapad });

/**
 * En ny bild på saken. Kroppen är JPEG-filen (sidan har redan komprimerat den). Raden skrivs
 * först, villkorad på antalet i samma sats, så att två samtidiga inte kan bli den sjunde; går
 * R2 sedan inte att skriva tas raden bort igen.
 */
export async function laddaUpp(db, bucket, person, sakId, request, { nu, id }) {
  const typ = (request.headers.get('content-type') ?? '').split(';')[0].trim();
  if (typ !== 'image/jpeg') return fel(415, 'Skicka en JPEG-bild.');
  const langd = Number(request.headers.get('content-length') ?? 0);
  if (langd > MAX_BILD_BYTE) return fel(413, 'Bilden är för stor.');
  const sak = await db.prepare('SELECT id FROM sak WHERE id = ?').bind(sakId).first();
  if (!sak) return fel(404, 'Saken finns inte längre.');
  const data = await request.arrayBuffer();
  if (!data.byteLength) return fel(400, 'Bilden är tom.');
  if (data.byteLength > MAX_BILD_BYTE) return fel(413, 'Bilden är för stor.');
  const r = await db.prepare(
    `INSERT INTO bild (id, sak_id, skapad_av, skapad)
     SELECT ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM bild WHERE sak_id = ?) < ?`,
  ).bind(id, sakId, person.id, nu, sakId, MAX_BILDER).run();
  if (!r.meta.changes) return fel(409, `Högst ${MAX_BILDER} bilder per sak.`);
  try {
    await bucket.put(bildNyckel(id), data, { httpMetadata: { contentType: 'image/jpeg' } });
  } catch (e) {
    await db.prepare('DELETE FROM bild WHERE id = ?').bind(id).run();
    throw e;
  }
  return { status: 201, data: somBild({ id, skapad_av: person.id, skapad: nu }) };
}

/** Bilden själv, eller null om den inte finns. En bild ändras aldrig, så den får sparas länge. */
export async function hamtaBild(db, bucket, id) {
  const rad = await db.prepare('SELECT id FROM bild WHERE id = ?').bind(id).first();
  if (!rad) return null;
  const objekt = await bucket.get(bildNyckel(id));
  if (!objekt) return null;
  return new Response(objekt.body, {
    headers: {
      'content-type': 'image/jpeg',
      'cache-control': 'private, max-age=31536000, immutable',
    },
  });
}

/** Ta bort en bild: först ur R2, sedan raden, så att ingen fil blir kvar utan rad. */
export async function taBortBild(db, bucket, person, id) {
  const rad = await db.prepare('SELECT * FROM bild WHERE id = ?').bind(id).first();
  if (!rad) return { status: 204, data: null };
  if (!kanTaBortBild(person, rad)) return fel(403, 'Bara den som lade upp bilden kan ta bort den.');
  await bucket.delete(bildNyckel(id));
  await db.prepare('DELETE FROM bild WHERE id = ?').bind(id).run();
  return { status: 204, data: null };
}

/** Sakens bilder ur R2, före raderingen av saken. */
export async function taBortSakensBilder(db, bucket, sakId) {
  const { results } = await db.prepare('SELECT id FROM bild WHERE sak_id = ?').bind(sakId).all();
  if (results.length) await bucket.delete(results.map((b) => bildNyckel(b.id)));
  return results.length;
}
