-- Bilder på en sak (issue 22). Själva bilden ligger i R2 (bindningen BILDER) med nyckeln
-- bild/<id>.jpg; här står bara vilken sak den hör till, vem som lade upp den och när.
CREATE TABLE bild (
  id TEXT PRIMARY KEY,
  sak_id TEXT NOT NULL REFERENCES sak (id) ON DELETE CASCADE,
  skapad_av TEXT NOT NULL,
  skapad TEXT NOT NULL
);
CREATE INDEX bild_sak ON bild (sak_id, skapad);
