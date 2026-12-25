RoutePilot v2.3.41 – aktualizácia GITHUB PAGES
==============================================
Overený základ: DEV 3.0.19 (tri používateľské testovacie trasy prešli).
Verejná testovacia verzia bez registrácie. Nejde o kompletný projekt.

1. Dokonči prípadnú aktívnu jazdu a zálohuj aktuálny GitHub repozitár.
2. Rozbaľ ZIP. Do existujúceho repozitára charlie8434/planovac-trasy
   nahraj OBSAH priečinka RP_GITHUB_PATCH, nie samotný priečinok:
   - index.html
   - registries/countries.js
   - registries/gateway-session.js
   - registries/route-country-context.js (nový súbor)
   - i18n/cs.js, de.js, en.js, pl.js, sk.js
   Všetkých 9 súborov nahraj v jednom commite na vetvu používanú
   GitHub Pages. Ostatné súbory PONECHAJ.
3. Neodstraňuj registries/localities/ (vrátane pl.json), online-registry.js,
   cz-registry.js, localities.js, i18n/runtime.js, OCR, OCR2, OCR2/model.json,
   Fleet ani operations.
4. Cloudflare netreba meniť. Gateway s EU geokódovaním musí byť nasadený
   a pripravený (ready:true a geoReady:true). Používa sa produkčný Gateway,
   verejný Turnstile Site Key. Žiadny tajný kľúč sa nevkladá do GitHubu.
5. Po úspešnom deploy GitHub Pages otvor:
   https://charlie8434.github.io/planovac-trasy/
   PC: Ctrl+F5, iPhone: obnov stránku, prípadne nová súkromná karta.
   V hlavičke musí byť v2.3.41 · test.
6. Znova zoraď trasu, aby sa vytvorili nové príznaky zhody pre staré
   zastávky. Otestuj DE, kombinovanú DE/CZ/AT a ulicu bez čísla.
   Potom skontroluj SK adresy, Packeta GPS a OCR.

ZMENY
- Registre SK/CZ/AT/PL majú prednosť, Google je alternatíva pre EÚ.
- Zhoda domu alebo mesta a ulice sa potvrdzuje bez červeného upozornenia.
  Ak číslo domu nie je k dispozícii a Google vráti zhodný stred ulice,
  GPS sa použije bez dodatočného potvrdenia.
- Nezhodná alebo nejednoznačná adresa, prípadne iný konkrétny dom,
  zostávajú na kontrolu.
- Pravidlo 70 % + min. tri nezávislé presné body slúži na kontext
  dohľadania, nie na vynútenie krajiny všetkým zastávkam.
- Ukladacie kľúče, OCR model, Fleet a produkčné zabezpečenie zachované.
- Aktualizácia pripravená pre existujúcu GitHub verziu 2.3.39/2.3.40
  s funkčnými zoznamami obcí a aktivovaným EU Gatewayom.
- Regresia: všetkých 7 GitHub JS testov a spoločný EU test prešli.
  Testy Google/Gateway používajú simulované údaje. Živý test
  GitHub Pages po nahratí ešte musí vykonať používateľ.
