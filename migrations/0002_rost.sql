-- Varje förälder röstar för sig på barnets frågor (issue 10). Utfallet räknas fram ur
-- rösterna (public/logik.js, utfall), så för frågor till föräldrarna står inget svar i sak.
CREATE TABLE rost (
  sak_id TEXT NOT NULL REFERENCES sak (id) ON DELETE CASCADE,
  person_id TEXT NOT NULL,
  svar TEXT NOT NULL CHECK (svar IN ('ja', 'kanske', 'nej')),
  kommentar TEXT CHECK (kommentar IS NULL OR length(kommentar) <= 1000),
  tid TEXT NOT NULL,
  PRIMARY KEY (sak_id, person_id)
);

-- Dagens svar blir en röst från den förälder som svarade.
INSERT INTO rost (sak_id, person_id, svar, kommentar, tid)
  SELECT id, svarad_av, svar, kommentar, COALESCE(besvarad, skapad) FROM sak
  WHERE fraga_till = 'foraldrar' AND svar IS NOT NULL AND svarad_av IS NOT NULL;

UPDATE sak SET svar = NULL, kommentar = NULL, svarad_av = NULL, besvarad = NULL
  WHERE fraga_till = 'foraldrar';
