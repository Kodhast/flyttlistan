// En D1 i minnet för proven: node:sqlite med migreringarna, bakom samma
// prepare().bind().all()/first()/run() som Cloudflares D1.

import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';

const KATALOG = new URL('../migrations/', import.meta.url);
const MIGRERINGAR = readdirSync(KATALOG).filter((f) => f.endsWith('.sql')).sort();

/** Kör migreringarna vars namn börjar före `fore` (alla utan), som D1 gör i ordning. */
export function migrera(db, { fran, fore } = {}) {
  for (const fil of MIGRERINGAR) {
    if (fran && fil < fran) continue;
    if (fore && fil >= fore) continue;
    db.exec(readFileSync(new URL(fil, KATALOG), 'utf8'));
  }
}

/** En databas i minnet; `fore` stannar före en migrering, och `exec` kör rå SQL. */
export function nyDatabas({ fore } = {}) {
  const db = new DatabaseSync(':memory:');
  migrera(db, { fore });
  const fraga = (sql, varden = []) => ({
    bind: (...v) => fraga(sql, v),
    all: async () => ({ results: db.prepare(sql).all(...varden).map((r) => ({ ...r })) }),
    first: async () => {
      const r = db.prepare(sql).get(...varden);
      return r ? { ...r } : null;
    },
    run: async () => {
      const r = db.prepare(sql).run(...varden);
      return { meta: { changes: r.changes } };
    },
  });
  // Som D1:s batch: alla satser i en transaktion, allt eller inget.
  const batch = async (satser) => {
    db.exec('BEGIN');
    try {
      const ut = [];
      for (const s of satser) ut.push(await s.run());
      db.exec('COMMIT');
      return ut;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  };
  return {
    prepare: (sql) => fraga(sql),
    batch,
    exec: (sql) => db.exec(sql),
    migrera: (fran) => migrera(db, { fran }),
  };
}

/**
 * En R2-bucket i minnet för proven: put, get (med body och arrayBuffer) och delete med en
 * nyckel eller en lista, som Cloudflares. `fel` får put att kasta, för provet där R2 inte svarar.
 */
export function nyBucket() {
  const filer = new Map();
  return {
    filer,
    fel: false,
    async put(nyckel, data, { httpMetadata } = {}) {
      if (this.fel) throw new Error('R2 svarar inte');
      filer.set(nyckel, { data: new Uint8Array(data instanceof ArrayBuffer ? data : await new Response(data).arrayBuffer()), httpMetadata });
    },
    async get(nyckel) {
      const f = filer.get(nyckel);
      if (!f) return null;
      return { body: f.data, httpMetadata: f.httpMetadata, arrayBuffer: async () => f.data.buffer };
    },
    async delete(nycklar) {
      for (const n of [nycklar].flat()) filer.delete(n);
    },
  };
}

export const PERSONER = [
  { id: 'per', namn: 'Per', kallas: 'Pappa', roll: 'foralder', epost: 'per@exempel.se' },
  { id: 'eva', namn: 'Eva', kallas: 'Mamma', roll: 'foralder', epost: 'eva@exempel.se' },
  { id: 'klara', namn: 'Klara', kallas: 'Klara', roll: 'barn', epost: 'klara@exempel.se' },
];

/** Personerna som klienten ser dem, utan e-post. */
export const SYNLIGA = PERSONER.map(({ epost, ...p }) => p);
export const [PER, EVA, KLARA] = SYNLIGA;
