# Plánovač trás – OCR 1.1

Toto je upravená pracovná verzia aplikácie s integrovanými OCR modulmi. Pôvodný `index.html` nebol prepísaný; v tomto balíku je nová verzia.

## Štruktúra

- `index.html` – upravená hlavná aplikácia.
- `OCR/ocr_engine.js` – spoločný loader OCR knižnice.
- `OCR/ocr_parser.js` – univerzálny parser.
- `OCR/sources/ocr_toptrans.js` – špecializované TOPTRANS OCR.
- `OCR/sources/ocr_packeta.js` – špecializované Packeta OCR.
- `OCR/sources/ocr_generic.js` – všeobecné OCR.
- `OCR/ocr_pipeline.js` – jednotný dátový kontrakt.
- `OCR/registries/` – prázdne schémy registrov, bez vymyslených adries.
- `tests/ocr_contract_test.html` – kontraktné a regresné testy.

## Použitie

Rozbaľ celý ZIP do jedného priečinka a otváraj `index.html`. Nemeň názvy ani umiestnenie priečinka `OCR`.

TOPTRANS rozpoznávanie vykonáva dva obrazové priechody (jemné zvýraznenie a prahovanie) a vyberie výsledok podľa kvality textu a počtu nájdených zákazníckych blokov. Čistenie adresy odstraňuje iba odpojené OCR znaky za adresou/číslom domu; neprepisuje názvy ulíc ani čísla domu. Adresa bez rozpoznaného čísla domu ostáva označená na kontrolu.

Aplikácia pri importe prenáša do svojich zastávok iba meno/názov a adresu z OCR. Neprenáša kontakt, počet balíkov, dobierku ani identifikátory skenera.

## Dôležité obmedzenia testovania

- Overená je JavaScript syntaxa a parserové testy na textových vzorkách.
- V tomto balíku ešte nie je potvrdený runtime test Tesseract.js priamo na iPhone ani kompletný regresný test celej aplikácie.
- Dva OCR priechody môžu predĺžiť spracovanie fotografie.
- Automatická detekcia TOPTRANS/Packeta ostáva založená na rozpoznanom texte.
- Pred ostrým používaním otestuj rovnaké fotografie na PC aj iPhone a porovnaj výsledné mená a adresy.

## Testy

Otvor `tests/ocr_contract_test.html` v prehliadači. Testy pokrývajú parser, kanonický výstup a odstraňovanie odpojených znakov za číslom domu.
