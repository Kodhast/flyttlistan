# Flyttlistan

Liten webbapp: vad barnet får behålla vid flytten. Arkitekturen och driftsättningen står i
[README.md](README.md). Ägaren ville ha **enklast möjliga arkitektur** med web-ui – lägg inte till ramverk,
byggsteg eller beroenden i drift utan ägarens ok.

**Ärliga svar:** säg emot när ägaren har fel, och säg varför. Inget beröm, inga artighetsfraser, inga
ursäkter, ingen utfyllnad. Säg vad som inte är kontrollerat. Ett nej mjukas inte upp.

**Plan före kod bara för större ändringar** (issue och ägarens ok); små fixar direkt till PR med
`Liten ändring: <varför>`. Skill `android:arbetsregler`. Webbläsare: skill `android:webb`.
Komposition: skill `android:designregler` (högst en fylld knapp per vy).

- Svenska i kod, gränssnitt, commits och dokument.
- Utseendet bara från web-ui och `public/tema.css`; inga egna mått som finns bland web-ui:s tal.
- Inga e-postadresser i repot: personerna står i Workerns hemlighet `PERSONER`.
- Ny version i varje PR som ändrar appen: `version` i `package.json`, `VERSION` i `public/app.js`
  (ett prov håller dem lika) och raden i README:s versionshistorik.
- `npm run kontroll` före push. Skarp data: läs fritt, skriv bara på begäran.
