// Ett påhittat Access-team för proven (samma som i Husjakt): ett RSA-nyckelpar, teamets
// nyckellista och JWT:er signerade som Access gör. Inget nät och ingen klocka –
// fetchFn och tiderna sätts av provet.

import { generateKeyPairSync, createSign } from 'node:crypto';

export const TEAM = 'kodhast';
export const UTFARDARE = 'https://kodhast.cloudflareaccess.com';
export const AUD = 'aud-flyttlistan';
export const CERTS = `${UTFARDARE}/cdn-cgi/access/certs`;
export const IDENTITET = `${UTFARDARE}/cdn-cgi/access/get-identity`;

function nyttPar(kid) {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return { kid, privat: privateKey, jwk: { ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' } };
}

export const NYCKEL = nyttPar('kid-1');
export const ANDRA_NYCKELN = nyttPar('kid-2');
export const FRAMMANDE = nyttPar('kid-1');

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

/** En Access-JWT för `email`, giltig en timme från `nu` (sekunder), signerad med `par`. */
export function accessJwt(falt = {}, { par = NYCKEL, nu = Math.floor(Date.now() / 1000), alg = 'RS256' } = {}) {
  const huvud = b64({ alg, kid: par.kid, typ: 'JWT' });
  const innehall = b64({
    iss: UTFARDARE, aud: [AUD], email: 'per@exempel.se', sub: 'sub-1', type: 'app',
    iat: nu, nbf: nu, exp: nu + 3600, ...falt,
  });
  const signatur = createSign('RSA-SHA256').update(`${huvud}.${innehall}`).sign(par.privat).toString('base64url');
  return `${huvud}.${innehall}.${signatur}`;
}

/** Teamets nyckellista som Access svarar med. */
export const nyckellista = (...par) => Response.json({ keys: par.map((p) => p.jwk) });
