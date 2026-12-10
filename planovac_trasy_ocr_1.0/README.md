# Plánovač trás – OCR 1.0

## Štruktúra

- `OCR/ocr_engine.js` – spoločný Tesseract.js loader a všeobecné lokálne OCR.
- `OCR/ocr_parser.js` – univerzálny parser mien/názvov a adries.
- `OCR/sources/ocr_toptrans.js` – špecializovaný TOPTRANS profil; zachováva existujúce pravidlá z field-tested v0.3.
- `OCR/sources/ocr_packeta.js` – špecializovaný Packeta/Z-BOX profil.
- `OCR/sources/ocr_generic.js` – všeobecný profil.
- `OCR/ocr_pipeline.js` – jednotný vstup a výstup pre aplikáciu.
- `OCR/registries/*.json` – schémy registrov; zámerne bez vymyslených dát.

## Poradie načítania v `index.html`

```html
<script src="OCR/ocr_engine.js"></script>
<script src="OCR/ocr_parser.js"></script>
<script src="OCR/sources/ocr_toptrans.js"></script>
<script src="OCR/sources/ocr_packeta.js"></script>
<script src="OCR/sources/ocr_generic.js"></script>
<script src="OCR/ocr_pipeline.js"></script>
```

## Jednotný dátový kontrakt 1.0

OCR parser odovzdáva výhradne: `{ name, address, addressStatus }`.
`addressStatus` je `ok` alebo `check`. Identifikátory, telefónne čísla, kontakty, dobierky, počty balíkov a stav doručenia nie sú súčasťou OCR kontraktu. Aplikačná vrstva si vytvára vlastné interné ID a prevádzkové polia až po importe.

## Použitie

```js
const result = await PlannerOCR.run(files, { source: 'TOPTRANS', onProgress: console.log });
// result.records = [{ name, address, addressStatus }, ...]
```

Pre Packeta použi `source: 'PACKETA'`, pre neznámy/papierový zoznam `source: 'GENERIC'`.

## Dôležité poznámky

1. TOPTRANS a Packeta si ponechávajú vlastné spracovanie obrazu, pretože používajú odlišné rozloženie skenera. Zdieľajú však jeden loader Tesseract.js a jednotný výstupný kontrakt.
2. Tesseract.js a jazykové dáta sa v súčasnom prototype načítavajú z CDN; fotografie sa spracúvajú v prehliadači. Pre offline/produkčnú prevádzku treba knižnicu, worker, core a `slk`/`eng` traineddata zabaliť lokálne a nastaviť cesty v `OCREngine.configure()`.
3. TOPTRANS parser bol pôvodne závislý od niektorých pomocných funkcií hlavnej aplikácie. Tie sú voliteľné a pri ich absencii zachová surovú OCR adresu.
4. Táto sada je samostatná OCR vrstva. Zatiaľ nemení hlavný `index.html` ani plánovací algoritmus; integrácia do aplikácie má byť samostatný krok po regresnom teste.
5. Registre sú iba schémy, nie naplnené databázy. Neobsahujú vymyslené adresy ani Z-BOXy.

## Testy

Otvor `tests/ocr_contract_test.html` cez lokálny server alebo prehliadač. Testuje sa parser TOPTRANS/Packeta/GENERIC, zachovanie neúplných záznamov, normalizácia a trojpoľový dátový kontrakt. Tieto testy neoverujú skutočné OCR fotografií; to vyžaduje Tesseract.js, jazykové dáta a reálne vzorky skenera.
