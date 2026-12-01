// Reglerna och texterna, utan DOM: delas av sidan (app.js) och Workern (src/saker.js)
// och prövas i test/logik.test.js.

export const SVAR = ['ja', 'kanske', 'nej'];

/** Svaren som röstknappens röster (kh-vote, issue 12) och tillbaka. */
export const ROST = { ja: 'up', kanske: 'neutral', nej: 'down' };
export const svarAvRost = (rost) => Object.keys(ROST).find((s) => ROST[s] === rost) ?? null;

/** Vem en ny sak frågar: föräldrarna frågar barnet och tvärtom. */
export const fragaTill = (person) => (person.roll === 'barn' ? 'foraldrar' : 'barn');

/** Får personen svara på saken? Den sida frågan ställs till svarar. */
export const farSvara = (person, sak) =>
  (sak.fraga_till === 'barn' && person.roll === 'barn')
  || (sak.fraga_till === 'foraldrar' && person.roll === 'foralder');

/** Barnet ser Mamma och Pappa, föräldrarna förnamnen. */
export const visningsnamn = (person, jag) => (jag.roll === 'barn' ? person.kallas : person.namn);

// ---- Röster ----------------------------------------------------------------
// Frågor till föräldrarna avgörs av en röst per förälder (issue 10): `sak.roster` är
// [{ person_id, svar, kommentar }], och Workern räknar fram `svar` (utfallet) och `olika`.

/** Röstar föräldrarna var för sig på saken? Så är det med barnets frågor. */
export const rostas = (sak) => sak.fraga_till === 'foraldrar';

const foraldrarIds = (personer) => personer.filter((p) => p.roll === 'foralder').map((p) => p.id);

/**
 * Utfallet ur rösterna: alla föräldrar lika ger det svaret, olika ger { olika: true },
 * och saknas någons röst väntar saken. Bara nuvarande föräldrars röster räknas.
 */
export function utfall(roster, personer) {
  const ids = foraldrarIds(personer);
  const giltiga = ids.map((id) => roster.find((r) => r.person_id === id)).filter(Boolean);
  if (!ids.length || giltiga.length < ids.length) return { svar: null, olika: false };
  const { svar } = giltiga[0];
  return giltiga.every((r) => r.svar === svar) ? { svar, olika: false } : { svar: null, olika: true };
}

/** Mitt svar på saken: min röst på barnets frågor, annars sakens svar. */
export function mittSvar(sak, jag) {
  if (!rostas(sak)) return { svar: sak.svar, kommentar: sak.kommentar };
  const r = (sak.roster ?? []).find((x) => x.person_id === jag.id);
  return { svar: r?.svar ?? null, kommentar: r?.kommentar ?? null };
}

/** Rösterna med min först, sedan i personlistans ordning. */
function ordnade(sak, jag, personer) {
  const plats = (id) => (id === jag.id ? -1 : personer.findIndex((p) => p.id === id));
  return [...(sak.roster ?? [])].sort((a, b) => plats(a.person_id) - plats(b.person_id));
}

const hitta = (personer, id) => personer.find((p) => p.id === id) ?? { id, namn: id, kallas: id, roll: null };

const lista = (namn) => (namn.length <= 1 ? namn.join('') : `${namn.slice(0, -1).join(', ')} och ${namn.at(-1)}`);

/** Föräldrarna, som barnet ser dem: "Mamma och Pappa". */
export const foraldrarna = (personer, jag) =>
  lista(personer.filter((p) => p.roll === 'foralder').map((p) => visningsnamn(p, jag)));

/** Barnet eller barnen, som föräldrarna ser dem: "Klara". */
export const barnen = (personer, jag) =>
  lista(personer.filter((p) => p.roll === 'barn').map((p) => visningsnamn(p, jag)));

/** Den sida en sak frågar, sedd av jag: "Klara", "Mamma och Pappa", "dig" eller "er". */
function mottagare(sak, jag, personer) {
  if (farSvara(jag, sak)) return jag.roll === 'barn' ? 'dig' : 'er';
  return sak.fraga_till === 'barn' ? barnen(personer, jag) : foraldrarna(personer, jag);
}

/** Frågan som den ställs: "vill du behålla den?" till barnet, "får jag behålla den?" från det. */
export const fragan = (sak) => (sak.fraga_till === 'barn' ? 'vill du behålla den?' : 'får jag behålla den?');

/** Undertiten på kortet i Att svara på: "Pappa frågar: vill du behålla den?" */
export function fragarText(sak, jag, personer) {
  return `${visningsnamn(hitta(personer, sak.skapad_av), jag)} frågar: ${fragan(sak)}`;
}

/**
 * Det som väntar på jag, äldst först: obesvarat eller kanske, och på barnets frågor det
 * föräldrarna tycker olika om.
 */
export function attSvaraPa(saker, jag) {
  return saker
    .filter((s) => {
      if (!farSvara(jag, s)) return false;
      const { svar } = mittSvar(s, jag);
      return svar === null || svar === 'kanske' || Boolean(s.olika);
    })
    .sort((a, b) => a.skapad.localeCompare(b.skapad) || a.id.localeCompare(b.id));
}

/** Det som räknas i flikens märkning: inte svarat alls, eller olika. */
export const vantarPaMig = (saker, jag) =>
  attSvaraPa(saker, jag).filter((s) => mittSvar(s, jag).svar === null || s.olika);

/**
 * Rösterna som en rad, för föräldrarna: "Eva: ja · ditt svar saknas" eller
 * "Du: ja · Eva: nej – Ingen plats". Null när ingen röstat eller jag inte är förälder.
 */
export function rostText(sak, jag, personer) {
  if (!rostas(sak) || jag.roll !== 'foralder' || !sak.roster?.length) return null;
  const namn = (id) => (id === jag.id ? 'Du' : visningsnamn(hitta(personer, id), jag));
  const delar = ordnade(sak, jag, personer)
    .map((r) => `${namn(r.person_id)}: ${r.svar}${r.kommentar ? ` – ${r.kommentar}` : ''}`);
  const saknas = foraldrarIds(personer).filter((id) => !sak.roster.some((r) => r.person_id === id));
  if (saknas.includes(jag.id)) delar.push('ditt svar saknas');
  else if (saknas.length) delar.push(`väntar på ${lista(saknas.map(namn))}`);
  return delar.join(' · ');
}

const ORD = { ja: 'ja', kanske: 'kanske', nej: 'nej' };

/** Grupperna i Hela listan, i den ordningen, utan tomma. */
export function grupper(saker) {
  const g = [
    { id: 'vantar', rubrik: 'Väntar på svar', saker: saker.filter((s) => s.svar === null && !s.olika) },
    { id: 'olika', rubrik: 'Ni tycker olika', saker: saker.filter((s) => s.olika) },
    { id: 'kanske', rubrik: 'Kanske', saker: saker.filter((s) => s.svar === 'kanske') },
    { id: 'ja', rubrik: 'Följer med', saker: saker.filter((s) => s.svar === 'ja') },
    { id: 'nej', rubrik: 'Följer inte med', saker: saker.filter((s) => s.svar === 'nej') },
  ];
  return g.filter((x) => x.saker.length);
}

/** Radens undertext i Hela listan. */
export function radText(sak, jag, personer) {
  const namn = (id) => (id === jag.id ? 'Du' : visningsnamn(hitta(personer, id), jag));
  if (rostas(sak) && sak.roster?.length) {
    const roster = ordnade(sak, jag, personer);
    if (sak.svar !== null) {
      const kommentarer = roster.filter((r) => r.kommentar).map((r) => r.kommentar).join(' · ');
      const svar = `${lista(roster.map((r) => namn(r.person_id)))}: ${ORD[sak.svar]}`;
      return kommentarer ? `${svar} – ${kommentarer}` : svar;
    }
    if (sak.olika) return roster.map((r) => `${namn(r.person_id)}: ${ORD[r.svar]}`).join(' · ');
    if (mittSvar(sak, jag).svar !== null) return rostText(sak, jag, personer);
    const andra = roster.map((r) => `${namn(r.person_id)}: ${ORD[r.svar]}`).join(' · ');
    return `${namn(sak.skapad_av)} frågar ${mottagare(sak, jag, personer)} · ${andra}`;
  }
  if (sak.svar === null) {
    if (sak.skapad_av === jag.id) return `Du frågade ${mottagare(sak, jag, personer)}`;
    if (farSvara(jag, sak)) return `${namn(sak.skapad_av)} frågar ${mottagare(sak, jag, personer)}`;
    return `${namn(sak.skapad_av)} frågade ${mottagare(sak, jag, personer)}`;
  }
  const svar = `${namn(sak.svarad_av)}: ${ORD[sak.svar]}`;
  return sak.kommentar ? `${svar} – ${sak.kommentar}` : svar;
}

/** Pillen sist på raden: { text, ton }, ton som klassen ton-<ton> i tema.css. */
export function pill(sak, jag, personer) {
  if (sak.svar === 'ja') return { text: 'Ja', ton: 'ja' };
  if (sak.svar === 'kanske') return { text: 'Kanske', ton: 'kanske' };
  if (sak.svar === 'nej') return { text: 'Nej', ton: 'neutral' };
  if (sak.olika) return { text: 'Olika', ton: 'kanske' };
  if (rostas(sak) && farSvara(jag, sak)) {
    return mittSvar(sak, jag).svar === null ? { text: 'Till dig', ton: 'vantar' } : { text: 'Väntar', ton: 'neutral' };
  }
  if (farSvara(jag, sak)) return { text: jag.roll === 'barn' ? 'Till dig' : 'Till er', ton: 'vantar' };
  return { text: 'Väntar', ton: 'neutral' };
}

const antal = (n, en, flera) => `${n} ${n === 1 ? en : flera}`;

/** Undertiten i Att svara på. */
export function rubrikAttSvara(n, jag, personer) {
  if (n === 0) return 'Allt är besvarat';
  const fran = jag.roll === 'barn' ? foraldrarna(personer, jag) : barnen(personer, jag);
  return `${antal(n, 'fråga', 'frågor')} från ${fran}`;
}

/** Undertiten i Hela listan. */
export function rubrikLista(saker) {
  if (!saker.length) return 'Inget i listan än';
  const vantar = saker.filter((s) => s.svar === null).length;
  return `${antal(saker.length, 'sak', 'saker')} · ${vantar} väntar på svar`;
}

/** Vad den som lägger till får veta om vem som får frågan. */
export function nyFragaText(jag, personer) {
  return jag.roll === 'barn'
    ? `${foraldrarna(personer, jag)} får frågan: får jag behålla den?`
    : `${barnen(personer, jag)} får frågan: vill du behålla den?`;
}

/** Knappen som lägger till: "Fråga Mamma och Pappa", "Fråga Klara" eller "Fråga Klara om 4 saker". */
export function nyKnappText(jag, personer, n = 1) {
  const vem = jag.roll === 'barn' ? foraldrarna(personer, jag) : barnen(personer, jag);
  return n > 1 ? `Fråga ${vem} om ${n} saker` : `Fråga ${vem}`;
}

// ---- Flera på en gång -----------------------------------------------------

export const MAX_VAD = 200;
export const MAX_RADER = 100;

/** Jämförelsen för dubbletter: samma text utan hänsyn till stora och små bokstäver. */
export const nyckel = (vad) => vad.trim().replace(/\s+/g, ' ').toLocaleLowerCase('sv');

/**
 * En inklistrad lista, en sak per rad: [{ rad, vad }], rad räknad från 1 i texten.
 * Tomma rader och listtecken i början (-, *, •, –, 1., 1)) tas bort.
 */
export function delaRader(text) {
  return String(text ?? '').split(/\r?\n/)
    .map((r, i) => ({ rad: i + 1, vad: r.replace(/^\s*(?:[-*•–]|\d{1,3}[.)])\s+/, '').trim() }))
    .filter((r) => r.vad);
}

/** Raderna delade i nya och överhoppade: dubbletter i listan själv och det som redan finns. */
export function nyaSaker(rader, saker) {
  const finns = new Set(saker.map((s) => nyckel(s.vad)));
  const nya = [];
  const overhoppade = [];
  for (const r of rader) {
    const k = nyckel(r.vad);
    if (finns.has(k)) overhoppade.push(r);
    else { finns.add(k); nya.push(r); }
  }
  return { nya, overhoppade };
}

/** Första raden som är för lång, eller null. */
export const forLangRad = (rader) => rader.find((r) => r.vad.length > MAX_VAD) ?? null;

export const forLangText = (rad) => `Rad ${rad} är för lång. Korta den till högst ${MAX_VAD} tecken.`;

/** Hjälptexten under fältet när flera rader klistrats in. */
export function fleraText(rader, overhoppade, jag, personer) {
  const delar = [`${rader.length} saker.`];
  if (overhoppade.length) {
    const namn = overhoppade.length <= 3 ? lista(overhoppade.map((r) => r.vad)) : `${overhoppade.length} av dem`;
    delar.push(overhoppade.length === rader.length ? 'Alla finns redan i listan.' : `${namn} finns redan och hoppas över.`);
  }
  if (overhoppade.length < rader.length) {
    delar.push(`${jag.roll === 'barn' ? foraldrarna(personer, jag) : barnen(personer, jag)} får en fråga om varje sak.`);
  }
  return delar.join(' ');
}

/** Meddelandet efteråt. */
export const tillagdaText = (n) => (n === 1 ? '1 sak är tillagd' : `${n} saker är tillagda`);

/**
 * Googles profilbild ur Access identitet (get-identity), i 192 punkter, eller null.
 * Bara Googles profilbilder, inte andra adresser.
 */
export function googleBild(identitet) {
  const adress = identitet?.oidc_fields?.picture ?? identitet?.picture;
  if (typeof adress !== 'string') return null;
  try {
    const url = new URL(adress);
    if (url.protocol !== 'https:' || !/^lh\d\.googleusercontent\.com$/.test(url.hostname)) return null;
    url.pathname = url.pathname.replace(/=s\d+(-c)?$/, '=s192-c');
    return url.href;
  } catch {
    return null;
  }
}

/** Vyerna bredvid listan, med adressen (hashen) som öppnar dem. */
export const UNDERVYER = { '#installningar': 'installningar', '#om': 'om' };

/** Vilken undervy en hash öppnar (`installningar` eller `om`), annars null: listan. */
export const undervyFranHash = (hash) => UNDERVYER[hash] ?? null;

/**
 * Typen för skärmbytet (view transition) från vyn `fran` till `till` (undervyns namn, null = listan):
 * `kh-forward` när en undervy öppnas, `kh-back` när man går tillbaka till listan, null när inget byts.
 */
export const skarmbytesTyp = (fran, till) => {
  if (fran === till) return null;
  return till ? 'kh-forward' : 'kh-back';
};
