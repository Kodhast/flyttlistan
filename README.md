# Flyttlistan

Vad barnet får behålla när familjen flyttar. Den som lägger in en sak frågar: föräldrarna frågar
barnet ("vill du behålla den?"), barnet frågar föräldrarna ("får jag behålla den?"). Varje rad har
barnets *önskan* och föräldrarnas *röster*: på föräldrarnas frågor är barnets svar önskan, på barnets
egna frågor är önskan ja. Ett nej avgör direkt, vem som än satt det: barnets eller en förälders. Annars röstar föräldrarna i
`PERSONER`, var för sig och på alla rader, också sina egna frågor: en röst räcker, lika röster avgör och
olika röster (ja och kanske) ligger kvar hos föräldrarna som *Ni tycker olika* tills de är överens. En rad ligger i en förälders *Att svara på* tills
föräldern röstat, också innan barnet svarat och när den andras röst redan avgjort den – utom där
barnet sagt nej och förälderns egna frågor. Barnet ser rösterna först när de
avgjort raden.

Adress: https://flytt.kodhast.com, bakom samma Google-inloggning (Cloudflare Access) som
kodhast.com. Bara Chrome, telefonen först.

## Hur den är byggd

Så enkelt som möjligt:

- **En Cloudflare Worker** (`src/`) som serverar `public/` och ett litet JSON-API under `/api/`.
- **En D1-databas** med tre tabeller (`migrations/`): `sak` (med barnets svar på föräldrarnas frågor),
  `rost` med en röst per förälder och sak, och `bild` med vilken sak en bild hör till. Utfallet räknas fram ur önskan och rösterna (`utfall` i
  `public/logik.js`).
- **En R2-bucket** (`flyttlistan-bilder`, bindningen `BILDER`) med själva bilderna, `bild/<id>.jpg`.
  Telefonen skalar ner en bild till högst 1600 px och sparar den som JPEG innan den skickas (canvasen
  tar inte med EXIF, så GPS-positionen följer inte med). Workern serverar bilderna bakom samma inloggning.
- **Sidan** (`public/`) är vanlig JavaScript utan ramverk och utan byggsteg. Utseendet kommer från
  [web-ui](https://github.com/Kodhast/web-ui) som låst kopia i `public/vendor/web-ui/`
  (byts med `npm run web-ui -- v3.16.0`) och appens tema i `public/tema.css` (plommon, Outfit).
- Reglerna och texterna står en gång, i `public/logik.js`, som både sidan och Workern läser.
- **Personerna** står i Workerns hemlighet `PERSONER`, inte i repot: id, namn, vad barnet kallar dem,
  roll (`foralder` eller `barn`) och e-post. Workern kontrollerar Access-token själv (`src/access.js`,
  samma kod som Husjakt) och hittar personen på e-posten; okänd e-post får 403.

| API | Vem |
|---|---|
| `GET /api/jag` | personen själv och de andra (utan e-post) |
| `GET /api/saker` | alla; varje sak med barnets önskan (`onskan`), rösterna (`roster`), utfallet i `svar` och för föräldrarna `olika` – barnet får rösterna först när de avgjort saken |
| `POST /api/saker` `{ vad, text }` | alla; frågan går till den andra sidan |
| `POST /api/saker` `{ saker: ["…", …] }` | alla; högst 100 på en gång, allt eller inget, det som redan finns hoppas över |
| `PUT /api/saker/:id/svar` `{ svar, kommentar }` | barnet på föräldrarnas frågor (önskan); en förälder på alla saker (den egna rösten). `svar: null` tar bort den |
| `PATCH /api/saker/:id` `{ vad, text }` | den som lade in saken; ändrar titeln och texten, svar, röster och bilder ligger kvar. En annan sak med samma titel ger 409 |
| `DELETE /api/saker/:id` | den som lade in saken; tar sakens bilder med sig, också ur R2 |
| `POST /api/saker/:id/bilder` (kroppen är en JPEG) | alla; högst 6 bilder per sak (409) och 1 MB per bild (413). Svarar med `{ id, skapad_av, skapad }` |
| `GET /api/bilder/:id` | alla; JPEG:en, som får sparas länge (en bild ändras aldrig) |
| `DELETE /api/bilder/:id` | den som lade upp bilden |

`GET /api/saker` och svaren på en sak har med `bilder: [{ id, skapad_av, skapad }]`, i den ordning de lades upp.

## Kommandon

    npm ci
    npm run kontroll        # syntax och prov (node --test), som CI
    npm run skarmdumpar     # bilder med påhittade saker i skarmdumpar/ (kräver Playwright)
    npm run ikoner          # appikonerna i public/ikoner/ ur public/ikon.svg (kräver Playwright)
    npm run lokalt          # wrangler dev mot en lokal D1

Lokalt utan Access: lägg `LOKAL_SOM=klara` och `PERSONER=[…]` i `.dev.vars` (incheckas aldrig).
`LOKAL_SOM` gäller bara på localhost.

## Driftsättning

CI (`.github/workflows/ci.yml`) kör proven på varje PR. På `main` skapar den databasen och
bildernas bucket om de saknas, kör migreringarna och lägger upp Workern – när repot har hemligheterna nedan.

Engångssteg i Cloudflare och GitHub:

1. **GitHub → repots Settings → Secrets and variables → Actions:** `CLOUDFLARE_ACCOUNT_ID` och
   `CLOUDFLARE_API_TOKEN`. Tokenet behöver *Workers Scripts: Edit* och *D1: Edit* på kontot, och för
   den egna adressen *Workers Routes: Edit* och *DNS: Edit* på zonen kodhast.com. För bilderna
   *Workers R2 Storage: Edit* på kontot (kontot behöver R2 påslaget; det är det redan, för Husjakt).
2. **Cloudflare Zero Trust → Access → Applications → Add an application → Self-hosted:**
   namn *Flyttlistan*, domän `flytt.kodhast.com`, samma Google-inloggning som kodhast.com. Under
   *Login methods*: slå av *Accept all available identity providers*, välj bara *Google* och slå på
   *Instant Auth*, annars visas först en sida med valet mellan Google och engångskod. Policy:
   *Allow*, *Include → Emails* med de tre adresserna. Kopiera applikationens *AUD tag*.
3. **Cloudflare → Workers & Pages → flyttlistan → Settings → Variables and Secrets** (finns efter
   första driftsättningen): hemligheten `ACCESS_AUD` (AUD-taggen) och hemligheten `PERSONER`:

       [{"id":"per","namn":"Per","kallas":"Pappa","roll":"foralder","epost":"…"},
        {"id":"eva","namn":"Eva","kallas":"Mamma","roll":"foralder","epost":"…"},
        {"id":"klara","namn":"Klara","kallas":"Klara","roll":"barn","epost":"…"}]

4. **kodhast.com/installningar:** lägg till appen och ge barnet åtkomst, om den ska synas i Dina appar.

## Versionshistorik

| Version | Datum | Ändring |
|---|---|---|
| 0.16.0 | 2026-12-20 | Textstorleken följer telefonens inställning i Chrome på Android (`<meta name="text-scale" content="scale">`): temats textstorlekar står i rem. web-ui 3.13.0 → 3.16.0 (Kodhast/web-ui#52, #53, #54): tryckytor på 48 för chip, segmentval och stegare, flikradens plats räknar in safe area. Ingen data berörs. |
| 0.15.0 | 2026-12-05 | Ett nej avgör, vem som än satt det (Mats val): en förälders nej ger *Följer med* också när den andra sagt ja eller kanske, och också innan barnet svarat. Då försvinner frågan ur barnets *Att svara på*. *Ni tycker olika* gäller nu bara ja mot kanske. Ingen data skrivs om, men rader som i dag är *Ni tycker olika* med ett nej blir *Följer med*. |
| 0.14.0 | 2026-12-05 | *Hela listan* efter vem som flyttar (Mats val): det är föräldrarna som flyttar, så listan har tre grupper i den ordningen – *Stannar kvar* (ja), *Oklart* (väntar, olika och kanske; pillen på raden säger vilket) och *Följer med* (nej, vems nej det än är) – var och en i bokstavsordning. Om-texten säger detsamma. Utfallet och datan är oförändrade. |
| 0.13.0 | 2026-12-05 | Ändra en sak (issue 27, Mats val): den som lade in saken trycker *Ändra* i sakens ark och ändrar titeln och texten i en dialog. Svar, röster och bilder ligger kvar. En titel som en annan sak redan har (skiftläge och mellanslag räknas inte) ger *X finns redan i listan.* under fältet. Ingen migrering. |
| 0.12.0 | 2026-12-05 | Den andra föräldern får allt den inte röstat på (issue 25, Mats val): en rad ligger i *Att svara på* tills föräldern själv röstat, också innan barnet svarat och när den första rösten redan avgjort raden. Inte där barnet sagt nej, och inte ens egna frågor. Utfallet är oförändrat: en röst räcker, och den andras röst kan ge *Ni tycker olika*. Ingen data skrivs om. |
| 0.11.0 | 2026-12-05 | Bilder redan när en sak läggs till (Mats prov på telefonen): arket Ny sak har *Bilder* med *Ta foto* och *Välj bild*; bilderna skickas när saken finns, och syns inte när flera rader läggs in på en gång. Kameran i båda arken är en egen ruta, *Ta foto* (`capture`), bredvid *Välj bild* (galleriet, flera på en gång): med bara ett fält som tog flera bilder öppnade Chrome på Android bildväljaren utan kameraval. |
| 0.10.0 | 2026-12-05 | Bilder på varje sak (issue 22), från kameran eller galleriet: rutan *Lägg till* i arket öppnar Androids väljare. Telefonen skalar ner bilden till högst 1600 px som JPEG, och bilden läggs i R2 (`flyttlistan-bilder`, migrering 0003). Raden i Hela listan visar den första bilden och antalet; ett tryck på en bild i arket visar den i full storlek, med svep mellan bilderna och papperskorgen för den som lade upp den. Alla får lägga till, högst 6 per sak; en raderad sak tar sina bilder med sig. |
| 0.9.1 | 2026-12-03 | Varje rad i Hela listan är ett eget kort (`kh-card` runt raden) med djupets skugga, för föräldrar och barn, med och utan röstknapp och svep. Förut hade bara rader som går att svepa bort kortets yta, och ingen hade skugga. |
| 0.9.0 | 2026-12-03 | Föräldrarna röstar på alla rader, också frågor en förälder ställt (issue 19). Barnets svar på en föräldrafråga är en önskan: nej avgör direkt, annars avgör föräldrarnas röster. En förälders röst räcker nu också på barnets frågor; olika röster blir *Ni tycker olika*. Ingen data skrivs om, men föräldrafrågor där barnet sagt ja eller kanske väntar nu på föräldrarna, och barnets frågor där bara en förälder röstat är avgjorda. Rubriken i Att svara på är `N saker att svara på` för föräldrarna. |
| 0.8.1 | 2026-12-02 | 16 mellan korten i listan (`--kh-space-l`), som i de andra apparna (android-ui #145); avstånden inuti korten är oförändrade. web-ui 3.11.0 → 3.13.0 (`.kh-cards`, radhörn 10 i kort). |
| 0.8.0 | 2026-12-01 | Skärmbyten som i övriga appar (android-ui #142): Inställningar och Om glider in (`kh-forward`) och listan tillbaka (`kh-back`, pilen och bakåt) via `document.startViewTransition` när webbläsaren kan, annars byts vyn direkt; kontomenyn tonar in och växer. web-ui 3.11.0. |
| 0.7.1 | 2026-12-01 | Inställningar och Om öppnas som egna vyer, inte ark, som regeln i android-ui #142 säger för rader med ›: toppraden `kh-topbar` med tillbakapil, och adressen `#installningar` eller `#om`, så att bakåt (också Androids) går tillbaka till listan och en direktladdad adress visar vyn. Innehållet är detsamma, med raden "Ny version X finns" i Om. |
| 0.7.0 | 2026-12-01 | Kontomenyn som i de andra apparna (android-ui #142): `kh-account-menu` ur web-ui 3.9.0 ritar avataren med två initialer, plupp efter anslutning och menyn Inställningar, Om Flyttlistan, Logga ut (som frågar först). Appen frågar `version.json` och visar en snackbar och en rad i Om-arket när en ny version finns. web-ui 3.8.0 → 3.9.0. |
| 0.6.1 | 2026-12-01 | Svepet Radera visar papperskorgen, som i de andra apparna (android-ui #140): web-ui 3.7.0 → 3.8.0, där `kh-swipe` ritar ikonen själv. |
| 0.6.0 | 2026-12-01 | Röstknappen `kh-vote` ur web-ui 3.7.0 i stället för segmentväljaren, som all röstning i apparna: i korten, sist på raderna man svarar på (ett val sparas direkt) och i arket. Föräldrarnas röster i arket visas med `kh-vote-mark`. Ja i appens gröna ton, kanske i den gula, nej i web-ui:s röda. web-ui 3.6.0 → 3.7.0. |
| 0.5.0 | 2026-12-01 | Båda föräldrarna röstar på barnets frågor, var för sig. Lika röster avgör; olika röster syns som *Ni tycker olika* hos föräldrarna tills de är överens, medan barnet ser *Väntar*. Dagens svar blir en röst från den som svarade (migrering 0002), så redan besvarade frågor kommer tillbaka hos den andra föräldern. |
| 0.4.0 | 2026-12-01 | Flera saker på en gång: fältet Vad? tar en sak per rad, så en inklistrad lista blir en fråga per sak. Listtecken och tomma rader tas bort, och det som redan finns i listan hoppas över. |
| 0.3.2 | 2026-12-01 | Ikonerna kommer ur web-ui:s gemensamma uppsättning (Lucide, samma som i de andra apparna); frågornas pratbubblor är Lucides och ligger kvar i sidan. web-ui 3.4.0 → 3.6.0. |
| 0.3.1 | 2026-12-01 | Versionen i sidhuvudet, som i de andra apparna. |
| 0.3.0 | 2026-12-01 | Appikonen i sidhuvudet och Google-bilden i avataren (ur Access identitet, initialen tills den laddats). |
| 0.2.0 | 2026-11-30 | Appikonen: två flyttkartonger i stapel med Kodhästs prickar, manifest och PNG-ikoner så att appen kan läggas på hemskärmen (`node verktyg/ikoner.mjs`). |
| 0.1.0 | 2026-11-30 | Första versionen: Att svara på, Hela listan, lägga till, svara, radera. |
