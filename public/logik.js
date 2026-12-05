// Reglerna och texterna, utan DOM: delas av sidan (app.js) och Workern (src/saker.js)
// och prövas i test/logik.test.js.

export const SVAR = ['ja', 'kanske', 'nej'];

/** Svaren som röstknappens röster (kh-vote, issue 12) och tillbaka. */
export const ROST = { ja: 'up', kanske: 'neutral', nej: 'down' };
export const svarAvRost = (rost) => Object.keys(ROST).find((s) => ROST[s] === rost) ?? null;

/** Vem en ny sak frågar: föräldrarna frågar barnet och tvärtom. */
export const fragaTill = (person) => (person.roll === 'barn' ? 'foraldrar' : 'barn');

/**
 * Får personen svara på saken? Barnet svarar på föräldrarnas frågor (sin önskan), och
 * föräldrarna röstar på alla rader (issue 19).
 */
export const farSvara = (person, sak) =>
  (sak.fraga_till === 'barn' && person.roll === 'barn') || person.roll === 'foralder';

/**
 * Röstknappen på raden: den som får svara, utom en förälder på en rad där barnet sagt nej –
 * där avgör barnet och rösterna räknas inte.
 */
export const kanRosta = (person, sak) =>
  farSvara(person, sak) && !(person.roll === 'foralder' && onskanSvar(sak) === 'nej');

/** Barnet ser Mamma och Pappa, föräldrarna förnamnen. */
export const visningsnamn = (person, jag) => (jag.roll === 'barn' ? person.kallas : person.namn);

// ---- Röster ----------------------------------------------------------------
// Varje rad har barnets önskan och föräldrarnas röster (issue 10, 19): `sak.onskan` är
// barnets svar på en föräldrafråga ({ person_id, svar, kommentar } eller null), `sak.roster`
// är [{ person_id, svar, kommentar }], och Workern räknar fram `svar` (utfallet) och `olika`.

/**
 * Barnets önskan på raden: på barnets egna frågor alltid ja ("får jag behålla den?"), på
 * föräldrarnas frågor barnets svar, eller null innan barnet svarat.
 */
export const onskanSvar = (sak) => (sak.fraga_till === 'foraldrar' ? 'ja' : sak.onskan?.svar ?? null);

const foraldrarIds = (personer) => personer.filter((p) => p.roll === 'foralder').map((p) => p.id);

/**
 * Utfallet: ett nej avgör, vem som än satt det – barnets önskan eller en förälders röst, också
 * innan barnet svarat (Mats val). Annars väntar raden utan önskan på barnet, och föräldrarnas
 * röster avgör: en räcker, flera lika ger det svaret, olika (ja och kanske) ger { olika: true },
 * och utan röst väntar raden på föräldrarna. Bara nuvarande föräldrars röster räknas.
 */
export function utfall(roster, personer, onskan = 'ja') {
  const ids = foraldrarIds(personer);
  const giltiga = roster.filter((r) => ids.includes(r.person_id));
  if (onskan === 'nej' || giltiga.some((r) => r.svar === 'nej')) return { svar: 'nej', olika: false };
  if (onskan === null || !giltiga.length) return { svar: null, olika: false };
  const { svar } = giltiga[0];
  return giltiga.every((r) => r.svar === svar) ? { svar, olika: false } : { svar: null, olika: true };
}

/** Mitt svar på saken: barnets önskan, eller förälderns egen röst. */
export function mittSvar(sak, jag) {
  if (jag.roll === 'barn') {
    const o = sak.fraga_till === 'barn' ? sak.onskan : null;
    return { svar: o?.svar ?? null, kommentar: o?.kommentar ?? null };
  }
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
  if (sak.fraga_till === 'barn' && jag.roll === 'barn') return 'dig';
  if (sak.fraga_till === 'foraldrar' && jag.roll === 'foralder') return 'er';
  return sak.fraga_till === 'barn' ? barnen(personer, jag) : foraldrarna(personer, jag);
}

/** Frågan som den ställs: "vill du behålla den?" till barnet, "får jag behålla den?" från det. */
export const fragan = (sak) => (sak.fraga_till === 'barn' ? 'vill du behålla den?' : 'får jag behålla den?');

/**
 * Undertiten på kortet och i arket: "Pappa frågar: vill du behålla den?". En förälder ser
 * också vem en föräldrafråga gick till: "Eva frågar Klara: …", "Du frågade Klara: …".
 */
export function fragarText(sak, jag, personer) {
  const till = jag.roll === 'foralder' && sak.fraga_till === 'barn' ? ` ${barnen(personer, jag)}` : '';
  if (sak.skapad_av === jag.id) return `Du frågade${till}: ${fragan(sak)}`;
  return `${visningsnamn(hitta(personer, sak.skapad_av), jag)} frågar${till}: ${fragan(sak)}`;
}

/**
 * Det som väntar på jag, äldst först. Barnet: föräldrafrågor utan svar som ingen förälder sagt nej till, eller med kanske
 * tills föräldrarna avgjort. Föräldrarna, utom där barnet sagt nej: rader jag inte röstat på
 * och inte själv frågat om, också innan barnet svarat och när den andras röst redan avgjort
 * raden (issue 25); rader barnet vill ha som ingen röstat på; utfallet kanske; olika röster.
 */
export function attSvaraPa(saker, jag) {
  return saker
    .filter((s) => {
      if (!farSvara(jag, s)) return false;
      if (jag.roll === 'barn') {
        const { svar } = mittSvar(s, jag);
        // En förälders nej har redan avgjort raden: inget kvar att svara på.
        if (svar === null) return s.svar !== 'nej';
        return svar === 'kanske' && s.svar === null;
      }
      const onskan = onskanSvar(s);
      if (onskan === 'nej') return false;
      if (s.skapad_av !== jag.id && mittSvar(s, jag).svar === null) return true;
      if (onskan === null) return false;
      return s.svar === null || s.svar === 'kanske' || Boolean(s.olika);
    })
    .sort((a, b) => a.skapad.localeCompare(b.skapad) || a.id.localeCompare(b.id));
}

/** Det som räknas i flikens märkning: inte svarat alls, eller olika. */
export const vantarPaMig = (saker, jag) =>
  attSvaraPa(saker, jag).filter((s) => mittSvar(s, jag).svar === null || s.olika);

const ORD = { ja: 'ja', kanske: 'kanske', nej: 'nej' };

const medKommentar = (text, kommentar) => (kommentar ? `${text} – ${kommentar}` : text);

/** Barnets önskan som text: "Klara: ja – Jag bygger med den", för barnet "Du: ja". */
function onskanText(sak, jag, personer) {
  const o = sak.onskan;
  const namn = o.person_id === jag.id ? 'Du' : visningsnamn(hitta(personer, o.person_id), jag);
  return medKommentar(`${namn}: ${ORD[o.svar]}`, o.kommentar);
}

/**
 * Rösterna som text. Avgjort: "Du och Eva: ja – kommentarerna"; annars var röst för sig:
 * "Du: ja · Eva: nej – Ingen plats".
 */
function rosterText(sak, jag, personer) {
  const roster = ordnade(sak, jag, personer);
  if (!roster.length) return null;
  const namn = (id) => (id === jag.id ? 'Du' : visningsnamn(hitta(personer, id), jag));
  if (sak.svar !== null && !sak.olika && roster.every((r) => r.svar === sak.svar)) {
    const kommentarer = roster.filter((r) => r.kommentar).map((r) => r.kommentar).join(' · ');
    return medKommentar(`${lista(roster.map((r) => namn(r.person_id)))}: ${ORD[sak.svar]}`, kommentarer);
  }
  return roster.map((r) => medKommentar(`${namn(r.person_id)}: ${ORD[r.svar]}`, r.kommentar)).join(' · ');
}

/**
 * Önskan och rösterna som en rad, för föräldrarnas kort: "Klara: ja – … · Eva: nej".
 * Null när det inte finns något att visa eller jag är barnet.
 */
export function rostText(sak, jag, personer) {
  if (jag.roll !== 'foralder') return null;
  const delar = [];
  if (sak.onskan) delar.push(onskanText(sak, jag, personer));
  if (onskanSvar(sak) !== 'nej') delar.push(rosterText(sak, jag, personer));
  const text = delar.filter(Boolean).join(' · ');
  return text || null;
}

/** Bokstavsordning på vad, svensk ordning (å, ä, ö sist). */
const alfabetiskt = (a, b) => a.vad.localeCompare(b.vad, 'sv') || a.id.localeCompare(b.id);

/**
 * Grupperna i Hela listan, i den ordningen, utan tomma, var och en i bokstavsordning (Mats val):
 * ja stannar kvar, nej följer med (det är föräldrarna som flyttar), och allt annat – väntar,
 * olika och kanske – är oklart. Pillen på raden säger vilket.
 */
export function grupper(saker) {
  const g = [
    { id: 'ja', rubrik: 'Stannar kvar', saker: saker.filter((s) => s.svar === 'ja') },
    { id: 'oklart', rubrik: 'Oklart', saker: saker.filter((s) => s.svar !== 'ja' && s.svar !== 'nej') },
    { id: 'nej', rubrik: 'Följer med', saker: saker.filter((s) => s.svar === 'nej') },
  ];
  return g.filter((x) => x.saker.length).map((x) => ({ ...x, saker: [...x.saker].sort(alfabetiskt) }));
}

/** Radens undertext i Hela listan. */
export function radText(sak, jag, personer) {
  const namn = (id) => (id === jag.id ? 'Du' : visningsnamn(hitta(personer, id), jag));
  const fragade = () => `${namn(sak.skapad_av)} ${sak.skapad_av !== jag.id && farSvara(jag, sak) && jag.roll === 'barn' ? 'frågar' : 'frågade'} ${mottagare(sak, jag, personer)}`;
  const onskan = onskanSvar(sak);
  // Barnets nej avgör: bara önskan.
  if (onskan === 'nej') return onskanText(sak, jag, personer);
  const roster = rosterText(sak, jag, personer);
  if (jag.roll === 'barn') {
    if (sak.fraga_till === 'barn') {
      if (onskan === null) return sak.svar !== null && roster ? roster : fragade();
      const egen = onskanText(sak, jag, personer);
      if (sak.svar === null) return `${egen} · väntar på ${foraldrarna(personer, jag)}`;
      return roster ? `${egen} · ${roster}` : egen;
    }
    return sak.svar !== null && roster ? roster : fragade();
  }
  // Föräldrarna: önskan (på föräldrafrågor) och rösterna.
  if (sak.fraga_till === 'barn') {
    if (onskan === null) return roster ? `${fragade()} · ${roster}` : fragade();
    const egen = onskanText(sak, jag, personer);
    return roster ? `${egen} · ${roster}` : `${fragade()} · ${egen}`;
  }
  if (!roster) return `${namn(sak.skapad_av)} frågar er`;
  return sak.svar !== null ? `${namn(sak.skapad_av)} frågade · ${roster}` : roster;
}

/** Pillen sist på raden: { text, ton }, ton som klassen ton-<ton> i tema.css. */
export function pill(sak, jag) {
  if (sak.svar === 'ja') return { text: 'Ja', ton: 'ja' };
  if (sak.svar === 'kanske') return { text: 'Kanske', ton: 'kanske' };
  if (sak.svar === 'nej') return { text: 'Nej', ton: 'neutral' };
  if (sak.olika) return { text: 'Olika', ton: 'kanske' };
  if (jag.roll === 'barn') {
    return farSvara(jag, sak) && mittSvar(sak, jag).svar === null ? { text: 'Till dig', ton: 'vantar' } : { text: 'Väntar', ton: 'neutral' };
  }
  return onskanSvar(sak) === null ? { text: 'Väntar', ton: 'neutral' } : { text: 'Till er', ton: 'vantar' };
}

const antal = (n, en, flera) => `${n} ${n === 1 ? en : flera}`;

/** Undertiten i Att svara på. */
export function rubrikAttSvara(n, jag, personer) {
  if (n === 0) return 'Allt är besvarat';
  // Föräldrarna svarar nu på rader från båda hållen (issue 19).
  if (jag.roll === 'foralder') return `${antal(n, 'sak', 'saker')} att svara på`;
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

/** När en ändrad titel redan finns i listan (issue 27). */
export const finnsRedanText = (vad) => `${vad.trim()} finns redan i listan.`;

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

// ---- Bilder (issue 22) ------------------------------------------------------

/** Högst så många bilder per sak. */
export const MAX_BILDER = 6;
/** Högst så många byte per bild; sidan komprimerar till långt under det. */
export const MAX_BILD_BYTE = 1_000_000;
/** Längsta sidan efter komprimeringen i telefonen. */
export const BILD_KANT = 1600;

/** Ny storlek för en bild som är `b` × `h`: längsta sidan högst `kant`, aldrig större än förut. */
export function bildStorlek(b, h, kant = BILD_KANT) {
  const skala = Math.min(1, kant / Math.max(b, h));
  return { bredd: Math.round(b * skala), hojd: Math.round(h * skala) };
}

/** Får personen lägga till en bild till på saken? */
export const kanLaggaTillBild = (sak) => (sak.bilder?.length ?? 0) < MAX_BILDER;

/** Får personen ta bort bilden? Bara den som lade upp den. */
export const kanTaBortBild = (jag, bild) => bild.skapad_av === jag.id;

const MANADER = ['jan', 'feb', 'mars', 'apr', 'maj', 'juni', 'juli', 'aug', 'sep', 'okt', 'nov', 'dec'];

/** "1 av 2 · Per, 3 dec" i helskärmsvyn; den egna bilden är "Du". */
export function bildText(index, antal, bild, jag, personer) {
  const p = personer.find((x) => x.id === bild.skapad_av);
  const vem = bild.skapad_av === jag.id ? 'Du' : p ? visningsnamn(p, jag) : bild.skapad_av;
  const d = new Date(bild.skapad);
  const dag = `${d.getDate()} ${MANADER[d.getMonth()]}`;
  return antal > 1 ? `${index + 1} av ${antal} · ${vem}, ${dag}` : `${vem}, ${dag}`;
}
