PLÁNOVAČ TRÁS v2.2.0 – TESTOVACÍ BALÍK

Nahrajte všetky súbory z tohto priečinka do koreňa GitHub Pages repozitára:
index.html, ocr_engine.js, ocr_parser.js, ocr_toptrans.js, ocr_packeta.js

Základ aplikácie vychádza zo zálohovanej verzie 2.1.16. Zachované špecializované TOPTRANS a Packeta OCR moduly. OCR import prenáša do aplikácie iba názov/meno a adresu; dobierka a počet balíkov sa neprenášajú.

OCREngine a OCRParser sú načítané ako samostatné moduly, ale zatiaľ nie sú autoritatívne zapojené do rozpoznávania fotografií. Najprv ich treba otestovať na reálnych vzorkách. Špecializované moduly v tejto verzii načítavajú Tesseract.js, worker a jazykové dáta z externých CDN/hostingu. Fotografie sa spracúvajú v prehliadači; verzia preto nie je plne offline a knižnica/jazykové dáta nie sú lokálne pribalené.

Pôvodnú zálohu 2.1.16 ponechajte nedotknutú.
