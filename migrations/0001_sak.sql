-- En sak som någon frågar om. Personerna står i hemligheten PERSONER, inte här:
-- e-postadresserna ska inte ligga i databasen eller repot mer än nödvändigt.
CREATE TABLE sak (
  id TEXT PRIMARY KEY,
  vad TEXT NOT NULL CHECK (length(vad) BETWEEN 1 AND 200),
  text TEXT CHECK (text IS NULL OR length(text) <= 1000),
  skapad_av TEXT NOT NULL,
  fraga_till TEXT NOT NULL CHECK (fraga_till IN ('barn', 'foraldrar')),
  svar TEXT CHECK (svar IS NULL OR svar IN ('ja', 'kanske', 'nej')),
  kommentar TEXT CHECK (kommentar IS NULL OR length(kommentar) <= 1000),
  svarad_av TEXT,
  skapad TEXT NOT NULL,
  besvarad TEXT
);
