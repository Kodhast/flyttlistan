// Kontrollen av Cloudflare Access-JWT:n. Samma kod som Husjakts src/access.js
// (Kodhast/Husjakt#484); ändras den där, ändra här också.
//
// Access står framför hela flytt.kodhast.com och skickar huvudet
// Cf-Access-Jwt-Assertion till Workern. Bara den signerade token litas på:
// Cf-Access-Authenticated-User-Email och liknande huvuden är osignerade och kan
// sättas av vem som helst som når Workern direkt på workers.dev.
//
// Token är RS256, signerad med teamets nycklar på
// https://<team>.cloudflareaccess.com/cdn-cgi/access/certs. Nycklarna hålls i
// minnet så länge isolatet lever och hämtas om när en okänd `kid` dyker upp –
// Cloudflare roterar dem – högst en gång i minuten, så att påhittade kid inte
// blir ett underanrop var.

const KLOCKSKILLNAD_S = 60;
const OMHAMTNING_MS = 60_000;

/** Teamets nycklar per team: { nycklar: Map<kid, CryptoKey>, hamtad: ms }. */
const cache = new Map();

export const teamadress = (team) => `https://${team}.cloudflareaccess.com`;

function avkoda(del) {
  const text = atob(String(del).replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(text, (t) => t.charCodeAt(0));
}

function delar(jwt) {
  const d = String(jwt ?? '').split('.');
  if (d.length !== 3) return null;
  try {
    const huvud = JSON.parse(new TextDecoder().decode(avkoda(d[0])));
    const innehall = JSON.parse(new TextDecoder().decode(avkoda(d[1])));
    return { huvud, innehall, signerat: new TextEncoder().encode(`${d[0]}.${d[1]}`), signatur: avkoda(d[2]) };
  } catch {
    return null;
  }
}

/** Fel som betyder att nycklarna inte gick att hämta – inte att token är fel. */
export class NycklarSaknas extends Error {}

async function hamtaNycklar(team, fetchFn, nu) {
  let svar;
  try {
    svar = await fetchFn(`${teamadress(team)}/cdn-cgi/access/certs`);
  } catch {
    throw new NycklarSaknas('nycklarna gick inte att nå');
  }
  if (!svar.ok) throw new NycklarSaknas(`nycklarna svarade ${svar.status}`);
  const data = await svar.json().catch(() => null);
  const nycklar = new Map();
  for (const jwk of data?.keys ?? []) {
    if (jwk?.kty !== 'RSA' || !jwk.kid) continue;
    try {
      nycklar.set(jwk.kid, await crypto.subtle.importKey(
        'jwk', { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
        { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'],
      ));
    } catch { /* en trasig nyckel hoppas över */ }
  }
  if (!nycklar.size) throw new NycklarSaknas('inga nycklar i svaret');
  const post = { nycklar, hamtad: nu };
  cache.set(team, post);
  return post;
}

/**
 * Innehållet i en Access-JWT som håller, annars null: rätt signatur, utfärdad
 * av teamet, för den här applikationen (`aud`) och inte utgången. Kastar
 * NycklarSaknas när teamets nycklar inte går att hämta.
 * `nu` är millisekunder och `fetchFn` bytbar, för att proven ska slippa klockan och nätet.
 */
export async function kontrolleraAccessJwt(jwt, { team, aud, nu = Date.now(), fetchFn = fetch } = {}) {
  if (!team || !aud) return null;
  const d = delar(jwt);
  if (!d || d.huvud.alg !== 'RS256' || !d.huvud.kid) return null;

  let post = cache.get(team) ?? await hamtaNycklar(team, fetchFn, nu);
  if (!post.nycklar.has(d.huvud.kid) && nu - post.hamtad >= OMHAMTNING_MS) {
    post = await hamtaNycklar(team, fetchFn, nu);
  }
  const nyckel = post.nycklar.get(d.huvud.kid);
  if (!nyckel) return null;

  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', nyckel, d.signatur, d.signerat);
  if (!ok) return null;

  const p = d.innehall;
  if (p.iss !== teamadress(team)) return null;
  const mottagare = Array.isArray(p.aud) ? p.aud : [p.aud];
  if (!mottagare.includes(aud)) return null;
  const s = nu / 1000;
  if (!Number.isFinite(p.exp) || p.exp + KLOCKSKILLNAD_S <= s) return null;
  if (Number.isFinite(p.nbf) && p.nbf - KLOCKSKILLNAD_S > s) return null;
  if (typeof p.email !== 'string' || !p.email.includes('@')) return null;
  return p;
}

/** Bara för proven: glöm nycklarna. */
export function glomNycklar() {
  cache.clear();
}
