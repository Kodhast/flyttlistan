// En D1 i minnet för proven: node:sqlite med migreringarna, bakom samma
// prepare().bind().all()/first()/run() som Cloudflares D1.

import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';

export function nyDatabas() {
  const db = new DatabaseSync(':memory:');
  const katalog = new URL('../migrations/', import.meta.url);
  for (const fil of readdirSync(katalog).filter((f) => f.endsWith('.sql')).sort()) {
    db.exec(readFileSync(new URL(fil, katalog), 'utf8'));
  }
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
  return { prepare: (sql) => fraga(sql), batch };
}

export const PERSONER = [
  { id: 'per', namn: 'Per', kallas: 'Pappa', roll: 'foralder', epost: 'per@exempel.se' },
  { id: 'eva', namn: 'Eva', kallas: 'Mamma', roll: 'foralder', epost: 'eva@exempel.se' },
  { id: 'klara', namn: 'Klara', kallas: 'Klara', roll: 'barn', epost: 'klara@exempel.se' },
];

/** Personerna som klienten ser dem, utan e-post. */
export const SYNLIGA = PERSONER.map(({ epost, ...p }) => p);
export const [PER, EVA, KLARA] = SYNLIGA;
