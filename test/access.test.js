// Kontrollen av Cloudflare Access-JWT:n – samma prov som Husjakts test/access.test.js. Nycklarna är påhittade
// (test/access-nycklar.mjs) och teamets nyckellista stubbad – inget nät, ingen klocka.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { kontrolleraAccessJwt, glomNycklar, NycklarSaknas } from '../src/access.js';
import {
  TEAM, AUD, CERTS, NYCKEL, ANDRA_NYCKELN, FRAMMANDE, accessJwt, nyckellista,
} from './access-nycklar.mjs';

const NU = Date.UTC(2026, 10, 21, 7, 0, 0);
const S = NU / 1000;
let hamtningar;

/** Teamets nyckellista: svaren tas i tur och ordning, det sista upprepas. */
function team(...svar) {
  return async (url) => {
    assert.equal(url, CERTS);
    hamtningar += 1;
    const s = svar[Math.min(hamtningar, svar.length) - 1];
    if (s instanceof Error) throw s;
    return s();
  };
}
const kontrollera = (jwt, fetchFn = team(() => nyckellista(NYCKEL))) =>
  kontrolleraAccessJwt(jwt, { team: TEAM, aud: AUD, nu: NU, fetchFn });

beforeEach(() => { glomNycklar(); hamtningar = 0; });

test('en giltig JWT ger innehållet, och nycklarna hämtas en gång', async () => {
  const fetchFn = team(() => nyckellista(NYCKEL));
  const p = await kontrolleraAccessJwt(accessJwt({}, { nu: S }), { team: TEAM, aud: AUD, nu: NU, fetchFn });
  assert.equal(p.email, 'per@exempel.se');
  await kontrolleraAccessJwt(accessJwt({ email: 'eva@exempel.se' }, { nu: S }), { team: TEAM, aud: AUD, nu: NU, fetchFn });
  assert.equal(hamtningar, 1);
});

test('fel aud, fel utfärdare, utgången eller ännu inte giltig ger ingenting', async () => {
  assert.equal(await kontrollera(accessJwt({ aud: ['en-annan-app'] }, { nu: S })), null);
  assert.equal(await kontrollera(accessJwt({ iss: 'https://annat.cloudflareaccess.com' }, { nu: S })), null);
  assert.equal(await kontrollera(accessJwt({}, { nu: S - 7200 })), null);
  assert.equal(await kontrollera(accessJwt({}, { nu: S + 600 })), null);
  assert.equal(await kontrollera(accessJwt({ email: undefined }, { nu: S })), null);
  // En aud som sträng räcker också.
  assert.ok(await kontrollera(accessJwt({ aud: AUD }, { nu: S })));
});

test('fel signatur, ändrat innehåll eller en annan algoritm ger ingenting', async () => {
  assert.equal(await kontrollera(accessJwt({}, { nu: S, par: FRAMMANDE })), null);
  const [h, , sig] = accessJwt({}, { nu: S }).split('.');
  const annat = Buffer.from(JSON.stringify({ iss: 'https://kodhast.cloudflareaccess.com', aud: [AUD], email: 'okand@exempel.se', exp: S + 60 })).toString('base64url');
  assert.equal(await kontrollera(`${h}.${annat}.${sig}`), null);
  assert.equal(await kontrollera(accessJwt({}, { nu: S, alg: 'none' })), null);
  assert.equal(await kontrollera('inte.en.jwt'), null);
  assert.equal(await kontrollera(undefined), null);
});

test('en okänd kid hämtar nycklarna en gång till, och Cloudflares nya nyckel gäller', async () => {
  const fetchFn = team(() => nyckellista(NYCKEL), () => nyckellista(NYCKEL, ANDRA_NYCKELN));
  const senare = NU + 61_000;
  assert.ok(await kontrolleraAccessJwt(accessJwt({}, { nu: S }), { team: TEAM, aud: AUD, nu: NU, fetchFn }));
  assert.ok(await kontrolleraAccessJwt(accessJwt({}, { nu: S + 61, par: ANDRA_NYCKELN }), { team: TEAM, aud: AUD, nu: senare, fetchFn }));
  assert.equal(hamtningar, 2);
});

test('okända kid hämtar nycklarna högst en gång i minuten', async () => {
  const fetchFn = team(() => nyckellista(NYCKEL));
  for (const t of [0, 1_000, 59_000]) {
    const p = await kontrolleraAccessJwt(accessJwt({}, { nu: S, par: ANDRA_NYCKELN }), { team: TEAM, aud: AUD, nu: NU + t, fetchFn });
    assert.equal(p, null);
  }
  assert.equal(hamtningar, 1);
});

test('nycklarna som inte går att hämta är ett eget fel, inte en ogiltig inloggning', async () => {
  await assert.rejects(kontrollera(accessJwt({}, { nu: S }), team(new Error('nätet'))), NycklarSaknas);
  await assert.rejects(kontrollera(accessJwt({}, { nu: S }), team(() => new Response('fel', { status: 503 }))), NycklarSaknas);
  await assert.rejects(kontrollera(accessJwt({}, { nu: S }), team(() => Response.json({ keys: [] }))), NycklarSaknas);
});

test('utan team eller aud godtas ingenting och nätet rörs inte', async () => {
  const jwt = accessJwt({}, { nu: S });
  assert.equal(await kontrolleraAccessJwt(jwt, { team: TEAM, aud: '', nu: NU, fetchFn: team() }), null);
  assert.equal(await kontrolleraAccessJwt(jwt, { aud: AUD, nu: NU, fetchFn: team() }), null);
  assert.equal(hamtningar, 0);
});
