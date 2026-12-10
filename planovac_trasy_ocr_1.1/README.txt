PLANOVAC TRASY – OCR 1.1 (TOPTRANS test build)

Obsah:
- index.html: upravená hlavná aplikácia
- OCR/ocr_engine.js: spoločný OCR engine
- OCR/ocr_parser.js: univerzálny parser
- OCR/ocr_pipeline.js: jednotný výstupný kontrakt
- OCR/sources/ocr_toptrans.js: upravený TOPTRANS modul
- OCR/sources/ocr_packeta.js: Packeta modul (zatiaľ bez zmien)
- OCR/sources/ocr_generic.js: všeobecný OCR modul
- OCR/registries/: schémy registrov

Inštalácia:
1. Rozbaľ celý ZIP do jedného priečinka.
2. Otvor index.html v Chrome.
3. Nemaž ani nepresúvaj priečinok OCR; index.html načítava moduly z OCR/.
4. Pred výmenou si ponechaj zálohu pôvodného indexu a OCR priečinka.

Zmeny 1.1:
- TOPTRANS parser už nepovažuje bežný riadok príjemcu „Priezvisko, Meno“ za adresu,
  ak v ňom nie je číslo ani rozpoznateľná lokalita.
- Odstraňuje bežné OCR zvyšky ikon za adresou.
- Spája neúplný záznam na konci jednej fotografie s pokračovaním rovnakého mena
  na začiatku ďalšej fotografie.
- Lepšie odstraňuje duplicitné záznamy vzniknuté prekrytím susedných fotografií.
- TOPTRANS Tesseract používa PSM 6 pre textové obrazovky skenera.
- Hlavná aplikácia používa PlannerOCR.run() a kanonický výstup name/address/addressStatus.
- Po OCR zobrazí počet záznamov a počet adries na manuálnu kontrolu.

Dôležité:
- Tento balík nie je finálne potvrdený reálnym testom priamo v prehliadači/tablete.
- Nové fotografie pokrývajú len časť zoznamu; na obrazovke je uvedených 36 zásielok,
  ale v dodaných záberoch je približne 24 odlišných zákazníckych kariet.
- OCR nesmie domýšľať chýbajúce údaje. Neúplné adresy treba skontrolovať ručne.
