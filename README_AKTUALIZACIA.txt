RoutePilot 2.3.38 – GITHUB TEST, ONLINE REGISTRE
================================================
Základ: GitHub pilot 2.3.37, prenesená funkčnosť DEV 3.0.15.
Bez prihlasovania/registrácie a bez Python servera. Iba súkromné
testovanie aplikácie na PC/iPhone. Nie je to produkčné licencovanie.

1. Dokonči aktívnu jazdu, počkaj na Fleet prenos a zálohuj trasu.
2. Do rozbaleného balíka skopíruj súbor pl.json z funkčnej DEV verzie:
      RP DEV/dev/localities/pl.json
   do:
      registries/localities/pl.json
   Očakávaný počet názvov/aliasov PL: 35 410.
   Pribalené sú už SK (3 905), CZ (11 050), AT (13 681).
3. Do existujúceho GitHub repozitára planovac-trasy nahraj:
   - index.html (nahradiť)
   - registries/ (nový priečinok vrátane všetkých 4 zoznamov obcí)
   - i18n/ (nahradiť jazykové súbory)
   - OCR2/ai.js, OCR2/ocr_cleaner.js, OCR2/ocr_pipeline.js (nahradiť)
   NEMAŽ existujúce OCR, OCR2, fleet, operations ani iné ich súbory.
   Najmä OCR2/model.json s novým natrénovaným modelom NEMENIŤ.
   Balík neobsahuje model.json, komprimované registre ani tajné kľúče.
   Priečinok tests/ a tento README netreba zverejniť.
4. Po publikovaní obnov stránku GitHub Pages na iPhone (v2.3.38 · test).
   Nastavenia > Register adries > Testovací kľúč registra.
   Zadaj existujúci REGISTRY_KEY a stlač Uložiť kľúč a otestovať.
   Kľúč sa NEVKLADÁ do GitHubu, HTML, JS ani URL.
   Platí iba v aktuálnej karte/safari session. Nová karta ho môže vyžadovať.
   Tento spoločný testovací kľúč nie je vhodný do verejnej produkcie;
   tam vyžadujeme autentifikáciu používateľa a jeho povolenia.
5. Otestuj 4 trasy. Keď je názov mesta nejednoznačný, použi PSČ
   alebo individuálnu krajinu v úprave zastávky. Bez kľúča môže
   SK/CZ využiť starú lokálnu databázu alebo cache, AT/PL nie.

Automatické sťahovanie veľkého SK registra bolo vypnuté. Existujúca
IndexedDB sa nemaže; presné GPS sa ukladajú lokálne. Pri prechode
na nový resolver sa GPS neaktívnej starej trasy zneplatnia.
Zastávky zostávajú, trasu znovu zoraď. Aktívnu jazdu aktualizovať
neodporúčame. Existujúce ukladacie kľúče a Fleet protokol ostávajú.

Registre: SK Register adries SR; CZ ČÚZK, RÚIAN 30.11.2026 (CC BY 4.0);
PL GUGiK, PRG 23.12.2026; AT © Österreichisches Adressregister, data of
the record date 01.10.2026. Dodaná licenčná príloha AT uvádza 01.04.2026,
pred verejným komerčným použitím rozpor dátumov over. Testovací režim.

Automatizované testy: pôvodné pilotné testy (Fleet, prevádzka,
jazyky, ukladanie, časovanie) prešli; 40 adries cez skutočný kód
Workera s lokálnymi SK/CZ/AT indexmi a PL testovacou vzorkou 40/40.
Kompletný PL zoznam sa generoval na tvojom PC, preto ho treba
skopírovať. Živý test v Safari/GitHub Pages ešte neprebehol.
