RoutePilot 2.3.36 – prevádzkový test 2 (23.12.2026)
=================================================
Pripravené na GitHub Pages; bez registrácie, licencií, Python servera.
Pôvodný Fleet pilot už používal číslo 2.3.36. Kvôli rozlíšeniu je v hlavičke
tejto aktualizácie „v2.3.36 · test 2“.

POSTUP:
1. Dokonči aktuálnu trasu a odošli čakajúce udalosti Fleetu.
   Odlož si zálohu cez Nastavenia > Záloha. Na GitHube si uchovaj
   predchádzajúci index.html a fleet/modules/connector.js.
2. Do EXISTUJÚCEHO koreňa repozitára planovac-trasy nahraj obsah ZIP:
   - index.html (nahradiť)
   - i18n/ (nový priečinok, všetkých 6 JS)
   - fleet/modules/connector.js (nahradiť IBA tento súbor)
   Súbor README nemusíš nahrávať.
   Ostatné súbory vrátane OCR, OCR2, AI modelu, registrov, fleet/index.html,
   dashboard.js, fleet.css a Cloudflare Workeru NEZMENIŤ.
3. Po publikovaní obnov stránku na iPhone; skontroluj hlavičku „test 2“.
   Používaj pôvodnú adresu GitHub Pages. Nemaž dáta Safari/PWA, aby zostali
   zachované pôvodné trasy, zákazníci, lokálny register a kuriérsky kľúč.
   Pre návrat stačí obnoviť pôvodný index a connector z GitHub histórie.
4. Jazyk: Nastavenia > Jazyk. English, Čeština, Deutsch, Polski, Slovenčina.
   Zmena obnoví stránku, existujúca trasa aj nastavenia sa zachovajú.
   Predvolená slovenčina pre existujúcich testerov; angličtina je v zozname prvá.
   Diagnostika, právne texty a časť Fleet stavových hlášok zostávajú v slovenčine.
   Preklady nemenia adresy ani krajinu; táto verzia používa slovenský register.

ZMENY:
- Naplánovať čas odjazdu: iba HH:MM; nepovinné. Minulý čas sa pri novom
  plánovaní chápe ako zajtrajší. Pri skutočnom štarte platí aktuálny čas.
  Plán je možné zrušiť pred štartom. Starý budúci čas sa zachová pri migrácii.
- Zapamätanie depa: Nastavenia > zadaj adresu > zaškrtni > Uložiť.
- Po vybavení všetkých zastávok dokonči návrat do depa (ak je nastavený),
  potom stlač zelené „Ukončiť trasu“ pod poslednou kartou a potvrď.
  Trasa zostane uložená, odošle sa existujúci Fleet finish stav.
  Zrušenie rozpracovanej trasy naďalej posiela route_cancelled.
- Fleet zostáva kompatibilný s aktuálnym Workerom; GPS len pri potvrdení
  zastávky. GPS história, EČV/km a export reportov ostávajú v 3.0.6 DEV,
  pretože vyžadujú samostatnú aktualizáciu backendu a dashboardu.
- OCR engine/parser/AI, registre, geokódovanie a cestná matica sa nemenia.

OVERENIE:
PASS Node: 5 jazykov, plánovaný čas, potvrdenie/zrušenie konca, chyba
Fleet frontu, opakovaný koniec, offline front a existujúci Fleet protokol.
PASS syntax JS, kontrola ID HTML, nezmenený OCR, cestná matica a geokódovanie.
Vizuálny test Safari/iPhone, reálny Cloudflare a OCR na fotografiách vykoná
tester. Nie je to verejné komerčné vydanie.
