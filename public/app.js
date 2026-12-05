// Flyttlistan – sidan. Vanlig JavaScript utan ramverk: tillståndet ligger i `lage`,
// och rita() bygger om innehållet efter varje ändring. Reglerna och texterna står i
// logik.js; utseendet kommer från web-ui (vendor/web-ui) och tema.css.

import {
  attSvaraPa, bildStorlek, bildText, delaRader, kanLaggaTillBild, kanTaBortBild, MAX_BILDER, MAX_BILD_BYTE, fleraText, forLangRad, forLangText, fragarText, googleBild, grupper,
  mittSvar, nyaSaker, nyFragaText, nyKnappText, kanRosta, pill, radText, ROST, rostText, rubrikAttSvara, rubrikLista, svarAvRost,
  tillagdaText, skarmbytesTyp, undervyFranHash, vantarPaMig, visningsnamn,
} from './logik.js';

export const VERSION = '0.15.0';

const lage = { jag: null, personer: [], saker: [], flik: 'svara', laddad: false, oppen: null, laddar: new Map() };
const $ = (id) => document.getElementById(id);

/** Ett element: h('div', { class: 'x', onClick }, barn …). */
function h(tagg, egenskaper = {}, ...barn) {
  const el = document.createElement(tagg);
  for (const [k, v] of Object.entries(egenskaper)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const b of barn.flat()) if (b !== null && b !== undefined && b !== false) el.append(b);
  return el;
}

// ---- Nätet ----------------------------------------------------------------

async function api(metod, vag, kropp) {
  let svar;
  try {
    svar = await fetch(vag, {
      method: metod,
      headers: kropp ? { 'content-type': 'application/json' } : {},
      body: kropp ? JSON.stringify(kropp) : undefined,
      credentials: 'same-origin',
    });
  } catch {
    // Oftast har inloggningen gått ut: Access skickar då vidare till sin inloggning,
    // vilket fetch inte får följa.
    throw new Error('Listan gick inte att nå. Ladda om sidan.');
  }
  if (svar.status === 204) return null;
  const data = await svar.json().catch(() => null);
  if (!svar.ok) throw new Error(data?.fel ?? 'Något gick fel. Försök igen.');
  return data;
}

async function laddaOm() {
  try {
    lage.saker = await api('GET', '/api/saker');
    lage.laddad = true;
  } catch (e) {
    meddela(e.message, { atgard: 'Ladda om', gor: () => location.reload() });
  }
  rita();
}

// ---- Meddelanden ----------------------------------------------------------

function meddela(text, { atgard, gor } = {}) {
  const host = $('meddelanden');
  host.replaceChildren();
  const rad = h('div', { class: 'kh-snackbar', role: 'status' },
    h('span', { class: 'kh-snackbar__text' }, text),
    atgard ? h('button', { class: 'kh-snackbar__action', type: 'button', onClick: () => { rad.remove(); gor(); } }, atgard) : null);
  host.append(rad);
  setTimeout(() => rad.remove(), atgard ? 6000 : 3000);
}

// ---- Att ändra ------------------------------------------------------------

async function satSvar(sak, svar, kommentar) {
  const fore = mittSvar(sak, lage.jag);
  try {
    const ny = await api('PUT', `/api/saker/${sak.id}/svar`, { svar, kommentar });
    lage.saker = lage.saker.map((s) => (s.id === ny.id ? ny : s));
    rita();
    meddela(svar === null ? `Svaret om ${sak.vad} är borttaget` : `Svarat ${svar} om ${sak.vad}`, {
      atgard: 'Ångra',
      gor: () => satSvar(ny, fore.svar, fore.kommentar).catch(() => {}),
    });
    return true;
  } catch (e) {
    meddela(e.message);
    rita();
    return false;
  }
}

async function laggTill(vad, text) {
  const sak = await api('POST', '/api/saker', { vad, text });
  lage.saker = [sak, ...lage.saker];
  rita();
  return sak;
}

/** Flera på en gång; svarar med hur många som lades till. */
async function laggTillFlera(vadLista) {
  const { saker } = await api('POST', '/api/saker', { saker: vadLista });
  lage.saker = [...saker, ...lage.saker];
  rita();
  return saker.length;
}

// ---- Ändra (issue 27) -----------------------------------------------------

function visaAndraFel(text) {
  const stod = $('andra-stod');
  stod.textContent = text ?? '';
  stod.hidden = !text;
  stod.classList.toggle('kh-field__support--error', Boolean(text));
  const vad = $('form-andra').elements.titel;
  if (text) vad.setAttribute('aria-invalid', 'true');
  else vad.removeAttribute('aria-invalid');
}

function oppnaAndra(sak) {
  const f = $('form-andra').elements;
  f.titel.value = sak.vad;
  f.mer.value = sak.text ?? '';
  visaAndraFel(null);
  $('dialog-andra').showModal();
}

async function sparaAndring() {
  const sak = lage.saker.find((s) => s.id === lage.oppen);
  if (!sak) { $('dialog-andra').close(); return; }
  const f = $('form-andra').elements;
  const knapp = $('andra-spara');
  knapp.setAttribute('aria-busy', 'true');
  try {
    const ny = await api('PATCH', `/api/saker/${sak.id}`, { vad: f.titel.value, text: f.mer.value });
    lage.saker = lage.saker.map((s) => (s.id === ny.id ? ny : s));
    $('dialog-andra').close();
    rita();
    meddela('Ändrat');
  } catch (e) {
    visaAndraFel(e.message);
    f.titel.focus();
  } finally {
    knapp.removeAttribute('aria-busy');
  }
}

let attRadera = null;
function fragaRadera(sak) {
  attRadera = sak;
  $('radera-text').textContent = `${sak.vad} försvinner ur listan för alla. Det går inte att ångra.`;
  $('dialog-radera').showModal();
}

async function radera() {
  const sak = attRadera;
  $('dialog-radera').close();
  if (!sak) return;
  try {
    await api('DELETE', `/api/saker/${sak.id}`);
    lage.saker = lage.saker.filter((s) => s.id !== sak.id);
    if ($('ark-sak').open && lage.oppen === sak.id) $('ark-sak').close();
    rita();
    meddela(`${sak.vad} är raderad`);
  } catch (e) {
    meddela(e.message);
  }
}

// ---- Bilderna (issue 22) ------------------------------------------------------

const bildAdress = (bild) => `/api/bilder/${bild.id}`;

/**
 * Bilden nerskalad i telefonen: längsta sidan högst 1600 px, som JPEG. Canvasen tar inte med
 * EXIF, så GPS-positionen följer inte med; createImageBitmap vänder bilden enligt EXIF först.
 */
async function komprimera(fil) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(fil, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('Bilden gick inte att läsa.');
  }
  const { bredd, hojd } = bildStorlek(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = bredd;
  canvas.height = hojd;
  canvas.getContext('2d').drawImage(bitmap, 0, 0, bredd, hojd);
  bitmap.close();
  for (const kvalitet of [0.8, 0.6, 0.4]) {
    const blob = await new Promise((klar) => canvas.toBlob(klar, 'image/jpeg', kvalitet));
    if (blob && blob.size <= MAX_BILD_BYTE) return blob;
  }
  throw new Error('Bilden är för stor.');
}

function andraSak(id, andring) {
  lage.saker = lage.saker.map((s) => (s.id === id ? { ...s, ...andring(s) } : s));
}

/** En bild i taget; rutan Laddar upp syns medan den komprimeras och skickas. */
async function laddaUppBild(sakId, fil) {
  lage.laddar.set(sakId, (lage.laddar.get(sakId) ?? 0) + 1);
  rita();
  try {
    const blob = await komprimera(fil);
    let svar;
    try {
      svar = await fetch(`/api/saker/${sakId}/bilder`, {
        method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: blob, credentials: 'same-origin',
      });
    } catch {
      throw new Error('Bilden gick inte att skicka. Försök igen.');
    }
    const data = await svar.json().catch(() => null);
    if (!svar.ok) throw new Error(data?.fel ?? 'Bilden gick inte att spara. Försök igen.');
    andraSak(sakId, (s) => ({ bilder: [...(s.bilder ?? []), data] }));
  } finally {
    const kvar = lage.laddar.get(sakId) - 1;
    if (kvar) lage.laddar.set(sakId, kvar);
    else lage.laddar.delete(sakId);
    rita();
  }
}

async function laddaUppBilder(sakId, filer) {
  const sak = lage.saker.find((s) => s.id === sakId);
  const plats = MAX_BILDER - (sak?.bilder?.length ?? 0) - (lage.laddar.get(sakId) ?? 0);
  if (filer.length > plats) meddela(`Högst ${MAX_BILDER} bilder per sak.`);
  for (const fil of filer.slice(0, Math.max(0, plats))) {
    try {
      await laddaUppBild(sakId, fil);
    } catch (e) {
      meddela(e.message);
      return;
    }
  }
}

/** Miniatyren på raden: den första bilden, och antalet när de är fler. */
function miniatyr(sak) {
  const bilder = sak.bilder ?? [];
  if (!bilder.length) return null;
  return h('span', { class: 'kh-row__leading' },
    h('span', { class: 'miniatyr' },
      h('img', { src: bildAdress(bilder[0]), alt: '', loading: 'lazy', decoding: 'async' }),
      bilder.length > 1 ? h('span', { class: 'miniatyr__antal' }, String(bilder.length)) : null));
}

/** Bildraden i arket: bilderna, de som laddas upp och rutan Lägg till. */
function fyllBildrad(sak) {
  const bilder = sak.bilder ?? [];
  const laddar = lage.laddar.get(sak.id) ?? 0;
  const rutor = bilder.map((b, i) => h('button', {
    class: 'bildruta', type: 'button', 'aria-label': `Bild ${i + 1} av ${bilder.length}`, onClick: () => oppnaBild(sak.id, i),
  }, h('img', { src: bildAdress(b), alt: '', decoding: 'async' })));
  for (let i = 0; i < laddar; i++) {
    const prickar = h('kh-dots', { bouncing: true }, h('i'), h('i'));
    rutor.push(h('div', { class: 'bildruta bildruta--laddar', role: 'status' }, prickar, 'Laddar upp'));
  }
  if (kanLaggaTillBild({ bilder: [...bilder, ...Array(laddar)] })) rutor.push(...tillaggsrutor('sak'));
  $('bildrad').replaceChildren(...rutor);
}

/**
 * Var de valda bilderna hamnar: 'sak' är arket för en sak som finns, 'ny' arket Ny sak.
 * Två fält: Ta foto öppnar kameran (capture); Välj bild galleriet, där flera går. Ett fält med
 * multiple öppnar på nyare Android bara bildväljaren, utan kamera.
 */
let bildMal = 'sak';

function tillaggsrutor(mal) {
  const valj = (falt) => () => { bildMal = mal; $(falt).click(); };
  return [
    h('button', { class: 'bildruta bildruta--ny', type: 'button', onClick: valj('bild-kamera') },
      ikon('#i-kamera'), 'Ta foto'),
    h('button', { class: 'bildruta bildruta--ny', type: 'button', onClick: valj('bild-fil') },
      ikon(`${IKONER}#add`), 'Välj bild'),
  ];
}

/** Bilderna i arket Ny sak, valda men inte skickade: { fil, url }. */
let nyaBilder = [];

function fyllNyaBilder() {
  const rutor = nyaBilder.map((b, i) => h('div', { class: 'bildruta' },
    h('img', { src: b.url, alt: '' }),
    h('button', {
      class: 'kh-icon-btn bildruta__bort', type: 'button', 'aria-label': `Ta bort bild ${i + 1}`,
      onClick: () => { URL.revokeObjectURL(b.url); nyaBilder.splice(i, 1); fyllNyaBilder(); },
    }, ikon(`${IKONER}#close`))));
  if (nyaBilder.length < MAX_BILDER) rutor.push(...tillaggsrutor('ny'));
  $('ny-bildrad').replaceChildren(...rutor);
}

function valjNyaBilder(filer) {
  const plats = MAX_BILDER - nyaBilder.length;
  if (filer.length > plats) meddela(`Högst ${MAX_BILDER} bilder per sak.`);
  nyaBilder.push(...filer.slice(0, plats).map((fil) => ({ fil, url: URL.createObjectURL(fil) })));
  fyllNyaBilder();
}

function tomNyaBilder() {
  for (const b of nyaBilder) URL.revokeObjectURL(b.url);
  nyaBilder = [];
}

let bildvy = { sakId: null, index: 0 };

function oppnaBild(sakId, index) {
  bildvy = { sakId, index };
  fyllBildvy();
  $('bildvy').showModal();
  const ram = $('bildvy-bilder');
  ram.scrollTo({ left: index * ram.clientWidth, behavior: 'instant' });
}

/** Helskärmsvyn efter läget; stänger den när saken eller bilderna är borta. */
function fyllBildvy() {
  const sak = lage.saker.find((s) => s.id === bildvy.sakId);
  const bilder = sak?.bilder ?? [];
  if (!bilder.length) {
    if ($('bildvy').open) $('bildvy').close();
    return;
  }
  const ram = $('bildvy-bilder');
  const nuvarande = [...ram.children].map((img) => img.dataset.id).join();
  if (nuvarande !== bilder.map((b) => b.id).join()) {
    ram.replaceChildren(...bilder.map((b) => h('img', { src: bildAdress(b), alt: '', 'data-id': b.id })));
  }
  bildvy.index = Math.min(bildvy.index, bilder.length - 1);
  visaBildIndex(sak);
}

function visaBildIndex(sak) {
  const bild = sak.bilder[bildvy.index];
  $('bildvy-rubrik').textContent = sak.vad;
  $('bildvy-info').textContent = bildText(bildvy.index, sak.bilder.length, bild, lage.jag, lage.personer);
  $('bildvy-ta-bort').hidden = !kanTaBortBild(lage.jag, bild);
  $('bildvy-prickar').replaceChildren(...(sak.bilder.length > 1
    ? sak.bilder.map((_, i) => h('i', { 'data-vald': i === bildvy.index })) : []));
}

async function taBortBild() {
  $('dialog-ta-bort-bild').close();
  const sak = lage.saker.find((s) => s.id === bildvy.sakId);
  const bild = sak?.bilder?.[bildvy.index];
  if (!bild) return;
  try {
    await api('DELETE', bildAdress(bild));
    andraSak(sak.id, (s) => ({ bilder: s.bilder.filter((b) => b.id !== bild.id) }));
    rita();
    fyllBildvy();
    meddela('Bilden är borttagen');
  } catch (e) {
    meddela(e.message);
  }
}

// ---- Vyerna ---------------------------------------------------------------

const IKONER = 'vendor/web-ui/icons.svg';

/** "ja" som "Ja". */
const stor = (svar) => svar[0].toUpperCase() + svar.slice(1);

/** Röstknappen (kh-vote ur web-ui) visar ett svar; ikonen följer data-vote. */
function visaRost(knapp, svar) {
  const rost = ROST[svar] ?? '';
  knapp.setAttribute('data-vote', rost);
  knapp.querySelector('use').setAttribute('href', `${IKONER}#vote-${rost || 'none'}`);
}

/**
 * En röstknapp för saken: öppnar den delade menyn, och ett val sparas direkt. Klicket
 * måste bubbla upp till kh.js, som där minns vilken knapp som öppnade menyn; raden runt
 * knappen hoppar i stället över klick som kommer från den (se rad()).
 */
function rostKnapp(sak) {
  const mitt = mittSvar(sak, lage.jag);
  const knapp = h('button', {
    class: 'kh-icon-btn kh-vote', type: 'button', popovertarget: 'rost-meny', 'aria-label': `Ditt svar om ${sak.vad}`,
  }, ikon(`${IKONER}#vote-none`));
  visaRost(knapp, mitt.svar);
  knapp.addEventListener('kh-vote', (e) => satSvar(sak, svarAvRost(e.detail.vote), mitt.kommentar));
  return knapp;
}

function tomt(titel, text) {
  return h('div', { class: 'kh-empty' },
    h('div', { class: 'kh-empty__message' },
      h('div', { class: 'kh-empty__tile' }, ikon('vendor/web-ui/icons.svg#check')),
      h('div', { class: 'kh-empty__texts' }, h('h2', { class: 'kh-empty__title' }, titel), h('p', { class: 'kh-empty__text' }, text))));
}

/** En ikon ur web-ui:s icons.svg eller sidans egna symboler: `adress` är hela href. */
function ikon(adress) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', adress);
  svg.append(use);
  return svg;
}

function vyAttSvara() {
  const saker = attSvaraPa(lage.saker, lage.jag);
  if (!saker.length) return [tomt('Inget att svara på', 'När någon frågar om en sak syns den här.')];
  return saker.map((sak) => {
    const roster = rostText(sak, lage.jag, lage.personer);
    return h('article', { class: 'kh-card fragekort' },
      h('div', { class: 'fragekort__topp' },
        h('button', { class: 'fragekort__huvud', type: 'button', 'aria-label': `${sak.vad}, öppna`, onClick: () => oppnaSak(sak) },
          h('span', { class: 'kh-text-item-title' }, sak.vad),
          h('span', { class: 'kh-text-item-subtitle' }, fragarText(sak, lage.jag, lage.personer))),
        sak.olika ? h('span', { class: 'kh-pill ton-kanske' }, 'Ni tycker olika') : null,
        rostKnapp(sak)),
      sak.text ? h('p', { class: 'kh-text-body fragekort__text' }, sak.text) : null,
      roster ? h('p', { class: 'kh-text-item-subtitle fragekort__text' }, roster) : null);
  });
}

function rad(sak) {
  const p = pill(sak, lage.jag, lage.personer);
  const text = h('span', { class: 'kh-row__text' },
    h('span', { class: 'kh-row__title' }, sak.vad),
    h('span', { class: 'kh-row__subtitle' }, radText(sak, lage.jag, lage.personer)));
  const klass = `kh-row${sak.svar === 'nej' ? ' kh-row--inactive' : ''}`;
  const bild = miniatyr(sak);
  // Det jag svarar på får röstknappen sist på raden (issue 12, 19); raden är då ingen knapp själv.
  const oppna = (e) => { if (!e.target.closest('.kh-vote')) oppnaSak(sak); };
  const el = kanRosta(lage.jag, sak)
    ? h('div', {
      class: `${klass} kh-row--clickable`, tabindex: '0', role: 'button',
      onClick: oppna,
      onKeydown: (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); oppnaSak(sak); } },
    }, bild, text, h('span', { class: 'kh-row__trailing' }, rostKnapp(sak)))
    : h('button', { class: klass, type: 'button', onClick: () => oppnaSak(sak) },
      bild, text, h('span', { class: 'kh-row__trailing' }, h('span', { class: `kh-pill ton-${p.ton}` }, p.text)));
  // Varje rad är ett eget kort med djupets skugga, samma för alla (kh-card runt kh-row, som
  // web-ui:s AppCard_djup), också när den går att svepa bort.
  if (sak.skapad_av !== lage.jag.id) return h('div', { class: 'kh-card' }, el);
  // Den som lade in saken kan svepa bort den; Radera finns också synligt i arket.
  const svep = h('kh-swipe', { label: 'Radera' }, el);
  svep.addEventListener('kh-swipe', () => fragaRadera(sak));
  return h('div', { class: 'kh-card' }, svep);
}

function vyLista() {
  const g = grupper(lage.saker);
  if (!g.length) return [tomt('Listan är tom', 'Lägg till det första med plusknappen.')];
  return g.map((grupp) => h('section', { class: 'lista', 'aria-labelledby': `grupp-${grupp.id}` },
    h('h2', { class: 'kh-text-caption grupprubrik', id: `grupp-${grupp.id}` }, grupp.rubrik.toUpperCase()),
    grupp.saker.map(rad)));
}

function rita() {
  if (!lage.jag) return;
  const svara = lage.flik === 'svara';
  const vantar = vantarPaMig(lage.saker, lage.jag).length;
  $('rubrik').textContent = svara ? 'Att svara på' : 'Hela listan';
  $('underrubrik').textContent = !lage.laddad ? ' '
    : svara ? rubrikAttSvara(attSvaraPa(lage.saker, lage.jag).length, lage.jag, lage.personer) : rubrikLista(lage.saker);
  $('prickar').toggleAttribute('bouncing', !lage.laddad);
  for (const flik of document.querySelectorAll('[data-flik]')) flik.setAttribute('aria-selected', String(flik.dataset.flik === lage.flik));
  const markning = $('markning');
  markning.hidden = !vantar;
  markning.textContent = vantar || '';
  $('innehall').replaceChildren(...(!lage.laddad ? [] : svara ? vyAttSvara() : vyLista()));
  if ($('ark-sak').open) fyllSak(lage.saker.find((s) => s.id === lage.oppen));
  if ($('bildvy').open) fyllBildvy();
  online();
}

/** Pluppen på avataren: grön med nät, grå ring utan. */
function online() {
  $('konto').setAttribute('online', String(navigator.onLine));
}

const BILD_NYCKEL = 'bild';

/** Googles bild i avataren; kontomenyn visar initialerna tills bilden har laddats. */
function visaBild(url) {
  if (url) $('konto').setAttribute('photo', url);
}

/**
 * Google-bilden ur Access identitet på appens egen adress, där kakan finns. Senast kända
 * bilden visas direkt; finns ingen identitet (lokalt, utan nät) blir initialen kvar.
 */
async function profilbild() {
  let sparad = null;
  try { sparad = localStorage.getItem(BILD_NYCKEL); } catch {}
  visaBild(sparad);
  try {
    const svar = await fetch('/cdn-cgi/access/get-identity');
    if (!svar.ok) return;
    const url = googleBild(await svar.json());
    if (!url || url === sparad) return;
    try { localStorage.setItem(BILD_NYCKEL, url); } catch {}
    visaBild(url);
  } catch {}
}

// ---- Arken ----------------------------------------------------------------

let valtSvar = null;

function fyllSak(sak) {
  if (!sak) {
    $('ark-sak').close();
    return;
  }
  const { jag, personer } = lage;
  $('sak-rubrik').textContent = sak.vad;
  $('sak-fraga').textContent = fragarText(sak, jag, personer);
  $('sak-text').textContent = sak.text ?? '';
  $('sak-text').hidden = !sak.text;
  fyllBildrad(sak);
  const svarar = kanRosta(jag, sak);
  // Föräldrarna ser barnets önskan och varje förälders röst (issue 10, 19).
  const roster = svarar && jag.roll === 'foralder';
  $('sak-roster').hidden = !roster;
  if (roster) {
    $('roster-rubrik').textContent = sak.olika ? 'SVAREN · NI TYCKER OLIKA' : 'SVAREN';
    const markering = (namn, svar) => h('span', { class: 'kh-row__trailing' },
      h('span', { class: 'kh-vote-mark', role: 'img', 'data-vote': ROST[svar], 'aria-label': `${namn}: ${stor(svar)}` },
        ikon(`${IKONER}#vote-${ROST[svar]}`)));
    const rader = personer.filter((p) => p.roll === 'foralder').map((p) => {
      const r = sak.roster.find((x) => x.person_id === p.id);
      const namn = p.id === jag.id ? 'Du' : visningsnamn(p, jag);
      return h('div', { class: 'kh-row' },
        h('span', { class: 'kh-row__text' },
          h('span', { class: 'kh-row__title' }, namn),
          h('span', { class: 'kh-row__subtitle' }, r ? (r.kommentar ? `${stor(r.svar)} – ${r.kommentar}` : stor(r.svar)) : 'Inte svarat')),
        r ? markering(namn, r.svar) : null);
    });
    if (sak.fraga_till === 'barn') {
      const o = sak.onskan;
      const barn = o
        ? visningsnamn(personer.find((p) => p.id === o.person_id) ?? { namn: o.person_id, kallas: o.person_id }, jag)
        : personer.filter((p) => p.roll === 'barn').map((p) => visningsnamn(p, jag)).join(' och ');
      rader.unshift(h('div', { class: 'kh-row' },
        h('span', { class: 'kh-row__text' },
          h('span', { class: 'kh-row__title' }, `${barn} vill`),
          h('span', { class: 'kh-row__subtitle' }, o ? (o.kommentar ? `${stor(o.svar)} – ${o.kommentar}` : stor(o.svar)) : 'Inte svarat')),
        o ? markering(barn, o.svar) : null));
    }
    $('roster-rader').replaceChildren(...rader);
  }
  $('sak-svara').hidden = !svarar;
  $('sak-svaret').hidden = svarar;
  if (!svarar) $('sak-svaret').textContent = sak.svar === null ? 'Inget svar än.' : radText(sak, jag, personer);
  $('sak-radera').hidden = sak.skapad_av !== jag.id;
  $('sak-andra').hidden = $('sak-radera').hidden;
  $('sak-stang').hidden = svarar;
  $('sak-fot').hidden = $('sak-radera').hidden && $('sak-stang').hidden;
}

function oppnaSak(sak) {
  lage.oppen = sak.id;
  const mitt = mittSvar(sak, lage.jag);
  valtSvar = mitt.svar;
  visaRost($('sak-rost'), mitt.svar);
  $('sak-rost').setAttribute('aria-label', `Ditt svar om ${sak.vad}`);
  $('form-sak').elements.kommentar.value = mitt.kommentar ?? '';
  fyllSak(sak);
  $('ark-sak').showModal();
}

const VAD_HJALP = 'En sak per rad. Klistra in en lista för att lägga in flera på en gång.';

/**
 * Arket Ny sak efter fältet Vad?: en rad som förut, flera rader blir flera saker.
 * Svarar med läget: { flera, nya, forLang }.
 */
function nyLage() {
  const f = $('form-ny').elements;
  const rader = delaRader(f.vad.value);
  const flera = rader.length > 1;
  const forLang = forLangRad(rader);
  const { nya, overhoppade } = nyaSaker(rader, lage.saker);
  $('ny-mer').hidden = flera;
  $('ny-bilder').hidden = flera;
  const stod = $('vad-stod');
  stod.classList.toggle('kh-field__support--error', Boolean(forLang));
  if (forLang) f.vad.setAttribute('aria-invalid', 'true');
  else f.vad.removeAttribute('aria-invalid');
  stod.textContent = forLang ? forLangText(forLang.rad)
    : flera ? fleraText(rader, overhoppade, lage.jag, lage.personer) : VAD_HJALP;
  $('ny-skicka').textContent = nyKnappText(lage.jag, lage.personer, flera ? nya.length : 1);
  return { flera, nya, forLang };
}

function oppnaNy() {
  $('form-ny').reset();
  tomNyaBilder();
  fyllNyaBilder();
  $('ny-forklaring').textContent = nyFragaText(lage.jag, lage.personer);
  nyLage();
  $('ark-ny').showModal();
}

/** Ett tryck på slöjan utanför arket stänger det, som i Android. */
function stangVidSlojan(dialog) {
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
}

function tema() {
  let t = 'auto';
  try { t = localStorage.getItem('tema') ?? 'auto'; } catch { /* privat fönster */ }
  return ['light', 'dark'].includes(t) ? t : 'auto';
}

function satTema(t) {
  try { localStorage.setItem('tema', t); } catch { /* privat fönster */ }
  if (t === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
}

// ---- Undervyer ------------------------------------------------------------

const LISTA_DELAR = ['huvud', 'innehall', 'verktygsrad'];
const TITLAR = { installningar: 'Inställningar', om: 'Om Flyttlistan' };
let viaMenyn = false;
let listansRullning = 0;
let synligVy; // undefined före första visningen (direktladdning byts utan övergång)

/** Visar vyn som hashen säger, i ett skärmbyte när webbläsaren kan (pil, bakåt och menyn). */
function visaVy() {
  const vy = undervyFranHash(location.hash);
  const typ = synligVy === undefined ? null : skarmbytesTyp(synligVy, vy);
  synligVy = vy;
  if (typ && document.startViewTransition) document.startViewTransition({ update: () => byggVy(vy), types: [typ] });
  else byggVy(vy);
}

/** Byter vad som syns till vyn `vy` (Inställningar, Om eller listan). */
function byggVy(vy) {
  if (vy && $(`vy-${vy}`).hidden) listansRullning = window.scrollY;
  const tillListan = !vy && LISTA_DELAR.some((id) => $(id).hidden);
  for (const id of LISTA_DELAR) $(id).hidden = Boolean(vy);
  for (const namn of Object.keys(TITLAR)) $(`vy-${namn}`).hidden = namn !== vy;
  if (vy === 'installningar') {
    const t = tema();
    for (const b of $('tema-val').querySelectorAll('button')) b.setAttribute('aria-checked', String(b.value === t));
  }
  document.title = vy ? `${TITLAR[vy]} – Flyttlistan` : 'Flyttlistan';
  if (!vy) viaMenyn = false;
  window.scrollTo({ top: vy ? 0 : tillListan ? listansRullning : window.scrollY });
}

function oppnaUndervy(hash) {
  viaMenyn = true;
  location.hash = hash;
}

/** Tillbaka till listan: ett steg bakåt när vyn öppnades härifrån, annars byter vi adress på plats. */
function tillbaka() {
  if (viaMenyn) { history.back(); return; }
  history.replaceState(null, '', location.pathname + location.search);
  visaVy();
}

function koppla() {
  for (const flik of document.querySelectorAll('[data-flik]')) {
    flik.addEventListener('click', () => {
      lage.flik = flik.dataset.flik;
      rita();
      window.scrollTo({ top: 0 });
    });
  }
  $('ny').addEventListener('click', oppnaNy);
  for (const id of ['ark-ny', 'ark-sak', 'dialog-andra', 'dialog-radera', 'dialog-ta-bort-bild']) stangVidSlojan($(id));

  // Bilderna (issue 22).
  for (const id of ['bild-fil', 'bild-kamera']) {
    $(id).addEventListener('change', (e) => {
      const filer = [...e.target.files];
      e.target.value = '';
      if (!filer.length) return;
      if (bildMal === 'ny') valjNyaBilder(filer);
      else if (lage.oppen) laddaUppBilder(lage.oppen, filer);
    });
  }
  $('bildvy-stang').addEventListener('click', () => $('bildvy').close());
  $('bildvy-bilder').addEventListener('scroll', () => {
    const ram = $('bildvy-bilder');
    const index = Math.round(ram.scrollLeft / Math.max(1, ram.clientWidth));
    const sak = lage.saker.find((s) => s.id === bildvy.sakId);
    if (!sak?.bilder?.[index] || index === bildvy.index) return;
    bildvy.index = index;
    visaBildIndex(sak);
  });
  $('bildvy-ta-bort').addEventListener('click', () => $('dialog-ta-bort-bild').showModal());
  $('ta-bort-bild-avbryt').addEventListener('click', () => $('dialog-ta-bort-bild').close());
  $('ta-bort-bild-ja').addEventListener('click', taBortBild);

  $('form-ny').elements.vad.addEventListener('input', nyLage);
  $('form-ny').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target.elements;
    const { flera, nya, forLang } = nyLage();
    if (forLang) { f.vad.focus(); return; }
    if (flera && !nya.length) { meddela('Allt finns redan i listan'); return; }
    const knapp = $('ny-skicka');
    knapp.setAttribute('aria-busy', 'true');
    try {
      if (flera) {
        const n = await laggTillFlera(nya.map((r) => r.vad));
        $('ark-ny').close();
        meddela(n ? tillagdaText(n) : 'Allt finns redan i listan');
      } else {
        const sak = await laggTill(f.vad.value, f.text.value);
        const bilder = nyaBilder.map((b) => b.fil);
        $('ark-ny').close();
        meddela(`${f.vad.value.trim()} är tillagd`);
        // Bilderna skickas när saken finns; rutan Laddar upp syns i sakens ark under tiden.
        if (bilder.length) laddaUppBilder(sak.id, bilder);
      }
    } catch (fel) {
      meddela(fel.message);
    } finally {
      knapp.removeAttribute('aria-busy');
    }
  });

  // I arket sparar Spara svar rösten och kommentaren tillsammans.
  $('sak-rost').addEventListener('kh-vote', (e) => { valtSvar = svarAvRost(e.detail.vote); });
  $('form-sak').addEventListener('submit', async (e) => {
    e.preventDefault();
    const sak = lage.saker.find((s) => s.id === lage.oppen);
    if (!sak) return;
    if (!valtSvar) {
      meddela('Välj ja, kanske eller nej.');
      return;
    }
    if (await satSvar(sak, valtSvar, e.target.elements.kommentar.value)) $('ark-sak').close();
  });
  $('sak-stang').addEventListener('click', () => $('ark-sak').close());
  $('sak-radera').addEventListener('click', () => {
    const sak = lage.saker.find((s) => s.id === lage.oppen);
    if (sak) fragaRadera(sak);
  });
  $('sak-andra').addEventListener('click', () => {
    const sak = lage.saker.find((s) => s.id === lage.oppen);
    if (sak) oppnaAndra(sak);
  });
  $('form-andra').elements.titel.addEventListener('input', () => visaAndraFel(null));
  $('form-andra').addEventListener('submit', (e) => { e.preventDefault(); sparaAndring(); });
  $('andra-avbryt').addEventListener('click', () => $('dialog-andra').close());
  $('radera-avbryt').addEventListener('click', () => $('dialog-radera').close());
  $('radera-ja').addEventListener('click', radera);

  // Raderna med › öppnar en egen vy; hashen gör att bakåt går tillbaka till listan.
  $('konto').addEventListener('kh-account', (e) => {
    if (e.detail.action === 'settings') oppnaUndervy('#installningar');
    else if (e.detail.action === 'about') oppnaUndervy('#om');
  });
  for (const knapp of document.querySelectorAll('[data-tillbaka]')) knapp.addEventListener('click', tillbaka);
  addEventListener('hashchange', visaVy);
  // En nyare version finns (kontomenyn frågar version.json): snackbar och rad i Om-vyn.
  $('konto').addEventListener('kh-update', (e) => {
    $('om-ny-text').textContent = `Ny version ${e.detail.version} finns`;
    $('om-ny').hidden = false;
    meddela(`Ny version ${e.detail.version} finns`, { atgard: 'Ladda om', gor: () => location.reload() });
  });
  $('om-ladda-om').addEventListener('click', () => location.reload());
  $('tema-val').addEventListener('kh-select', (e) => satTema(['light', 'dark', 'auto'][e.detail.index]));

  addEventListener('online', online);
  addEventListener('offline', online);
  // Tillbaka till appen: hämta det de andra svarat under tiden.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && lage.jag) laddaOm(); });
}

async function start() {
  $('version').textContent = VERSION;
  $('om-version').textContent = `Version ${VERSION}`;
  koppla();
  visaVy();
  try {
    const { jag, personer } = await api('GET', '/api/jag');
    lage.jag = jag;
    lage.personer = personer;
  } catch (e) {
    $('prickar').removeAttribute('bouncing');
    $('underrubrik').textContent = e.message;
    return;
  }
  $('konto').setAttribute('name', lage.jag.namn);
  $('konto').setAttribute('email', lage.jag.epost);
  profilbild();
  rita();
  await laddaOm();
}

if (typeof document !== 'undefined') start();
