// Flyttlistans Worker: de statiska filerna i public/ serveras av Cloudflare direkt,
// och allt under /api/ kommer hit. Cloudflare Access står framför hela adressen; här
// kontrolleras dess token ändå, så att inget släpps in om Access ställts in fel.

import { kontrolleraAccessJwt, NycklarSaknas } from './access.js';
import { hittaPaEpost, lasPersoner, offentlig } from './personer.js';
import { hamtaBild, laddaUpp, taBortBild } from './bilder.js';
import { andra, laggTill, laggTillFlera, listaSaker, radera, svara } from './saker.js';

const json = (status, data) => new Response(data === null ? null : JSON.stringify(data), {
  status,
  headers: data === null ? { 'cache-control': 'no-store' } : {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  },
});

const LOKALA = new Set(['localhost', '127.0.0.1']);

/** Personen bakom begäran, eller ett färdigt felsvar. */
async function vem(request, env, personer, beroenden) {
  const url = new URL(request.url);
  // Bara lokalt (wrangler dev och proven): LOKAL_SOM väljer person utan Access.
  if (env.LOKAL_SOM && LOKALA.has(url.hostname)) {
    const p = personer.find((x) => x.id === env.LOKAL_SOM);
    return p ? { person: p } : { svar: json(500, { fel: 'LOKAL_SOM finns inte i PERSONER' }) };
  }
  let innehall;
  try {
    innehall = await kontrolleraAccessJwt(request.headers.get('cf-access-jwt-assertion'), {
      team: env.ACCESS_TEAM, aud: env.ACCESS_AUD, ...beroenden,
    });
  } catch (e) {
    if (e instanceof NycklarSaknas) return { svar: json(503, { fel: 'Inloggningen går inte att kontrollera just nu.' }) };
    throw e;
  }
  if (!innehall) return { svar: json(403, { fel: 'Inte inloggad.' }) };
  const person = hittaPaEpost(personer, innehall.email);
  if (!person) return { svar: json(403, { fel: 'Det här kontot finns inte med i listan.' }) };
  return { person };
}

async function lasJson(request) {
  if (!(request.headers.get('content-type') ?? '').startsWith('application/json')) return undefined;
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

/** Hela hanteringen; `beroenden` (nu, id, fetchFn) byts ut i proven. */
export async function hantera(request, env, beroenden = {}) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/')) {
    return env.ASSETS ? env.ASSETS.fetch(request) : json(404, { fel: 'Finns inte.' });
  }

  let personer;
  try {
    personer = lasPersoner(env.PERSONER);
  } catch (e) {
    console.error(e.message);
    return json(500, { fel: 'Personerna är inte inställda.' });
  }
  const { person, svar } = await vem(request, env, personer, { nu: beroenden.nu, fetchFn: beroenden.fetchFn });
  if (svar) return svar;

  const metod = request.method;
  const vag = url.pathname.replace(/\/+$/, '');
  const nu = new Date(beroenden.nu ?? Date.now()).toISOString();
  const db = env.DB;

  if (vag === '/api/jag' && metod === 'GET') {
    return json(200, { jag: { ...offentlig(person), epost: person.epost }, personer: personer.map(offentlig) });
  }
  if (vag === '/api/saker' && metod === 'GET') {
    const r = await listaSaker(db, person, personer);
    return json(r.status, r.data);
  }
  if (vag === '/api/saker' && metod === 'POST') {
    const kropp = await lasJson(request);
    if (kropp === undefined) return json(415, { fel: 'Skicka JSON.' });
    const nyttId = () => beroenden.id?.() ?? crypto.randomUUID();
    const r = Array.isArray(kropp?.saker)
      ? await laggTillFlera(db, person, kropp, { nu, nyttId })
      : await laggTill(db, person, kropp, { nu, id: nyttId() });
    return json(r.status, r.data);
  }
  const svarVag = vag.match(/^\/api\/saker\/([\w-]{1,64})\/svar$/);
  if (svarVag && metod === 'PUT') {
    const kropp = await lasJson(request);
    if (kropp === undefined) return json(415, { fel: 'Skicka JSON.' });
    const r = await svara(db, person, personer, svarVag[1], kropp, { nu });
    return json(r.status, r.data);
  }
  const sakVag = vag.match(/^\/api\/saker\/([\w-]{1,64})$/);
  if (sakVag && metod === 'PATCH') {
    const kropp = await lasJson(request);
    if (kropp === undefined) return json(415, { fel: 'Skicka JSON.' });
    const r = await andra(db, person, personer, sakVag[1], kropp);
    return json(r.status, r.data);
  }
  if (sakVag && metod === 'DELETE') {
    const r = await radera(db, env.BILDER, person, sakVag[1]);
    return json(r.status, r.data);
  }
  // Bilderna (issue 22): JPEG in, JPEG ut, bakom samma inloggning som resten.
  const bilderVag = vag.match(/^\/api\/saker\/([\w-]{1,64})\/bilder$/);
  if (bilderVag && metod === 'POST') {
    const id = beroenden.id?.() ?? crypto.randomUUID();
    const r = await laddaUpp(db, env.BILDER, person, bilderVag[1], request, { nu, id });
    return json(r.status, r.data);
  }
  const bildVag = vag.match(/^\/api\/bilder\/([\w-]{1,64})$/);
  if (bildVag && metod === 'GET') {
    return (await hamtaBild(db, env.BILDER, bildVag[1])) ?? json(404, { fel: 'Bilden finns inte.' });
  }
  if (bildVag && metod === 'DELETE') {
    const r = await taBortBild(db, env.BILDER, person, bildVag[1]);
    return json(r.status, r.data);
  }
  return json(404, { fel: 'Finns inte.' });
}

export default {
  fetch: (request, env) => hantera(request, env),
};
