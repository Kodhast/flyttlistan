// Personerna står i hemligheten PERSONER på Workern, inte i repot eller databasen:
//
//   [{"id":"per","namn":"Per","kallas":"Pappa","roll":"foralder","epost":"…"},
//    {"id":"klara","namn":"Klara","kallas":"Klara","roll":"barn","epost":"…"}]
//
// `kallas` är vad barnet ser (Pappa), `namn` vad föräldrarna ser. Access släpper bara
// in de adresser dess policy listar; den här listan säger vem var och en är.

export const ROLLER = ['foralder', 'barn'];

/** Personerna ur hemligheten, eller ett fel som säger vad som är trasigt. */
export function lasPersoner(text) {
  let lista;
  try {
    lista = JSON.parse(text ?? '');
  } catch {
    throw new Error('PERSONER är inte giltig JSON');
  }
  if (!Array.isArray(lista) || lista.length === 0) throw new Error('PERSONER är tom');
  const sedda = new Set();
  return lista.map((p, i) => {
    const fel = (vad) => new Error(`PERSONER[${i}]: ${vad}`);
    if (!p || typeof p !== 'object') throw fel('inte ett objekt');
    for (const falt of ['id', 'namn', 'epost']) {
      if (typeof p[falt] !== 'string' || !p[falt].trim()) throw fel(`${falt} saknas`);
    }
    if (!ROLLER.includes(p.roll)) throw fel(`roll ska vara ${ROLLER.join(' eller ')}`);
    if (sedda.has(p.id)) throw fel(`id ${p.id} finns två gånger`);
    sedda.add(p.id);
    return {
      id: p.id,
      namn: p.namn.trim(),
      kallas: typeof p.kallas === 'string' && p.kallas.trim() ? p.kallas.trim() : p.namn.trim(),
      roll: p.roll,
      epost: p.epost.trim().toLowerCase(),
    };
  });
}

export function hittaPaEpost(personer, epost) {
  const e = String(epost ?? '').trim().toLowerCase();
  return personer.find((p) => p.epost === e) ?? null;
}

/** Det klienten får veta om alla: ingen e-post. */
export function offentlig(p) {
  return { id: p.id, namn: p.namn, kallas: p.kallas, roll: p.roll };
}
