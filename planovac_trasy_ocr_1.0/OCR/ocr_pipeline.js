    /* Plánovač trás – OCR pipeline | version 1.0.1 | contract 1.0
     *
     * Spoločná vstupná a výstupná vrstva pre TOPTRANS, Packeta a všeobecné OCR.
     *
     * Povolený výstupný dátový kontrakt:
     * {
     *   name: "Meno alebo názov zákazníka",
     *   address: "Adresa",
     *   addressStatus: "ok" | "check"
     * }
     *
     * Pipeline neukladá telefónne čísla, dobierky, počty balíkov ani
     * identifikátory zásielok.
     */
    (function (root) {
      'use strict';

      const Pipeline = {
        version: '1.0.1',
        contractVersion: '1.0'
      };

      const modules = {
        TOPTRANS: function () { return root.ToptransOCR; },
        PACKETA: function () { return root.PacketaOCR; },
        GENERIC: function () { return root.GenericOCR; }
      };

      /*
       * Prevedie výstup ľubovoľného podporovaného modulu na jednotný kontrakt.
       * Zachová aj neúplné záznamy, aby ich bolo možné manuálne skontrolovať.
       */
      function normalizeRows(rows, source) {
        const seen = new Set();
        const output = [];

        (Array.isArray(rows) ? rows : []).forEach(function (item) {
          item = item || {};

          const name = String(item.name || '')
            .replace(/\s+/g, ' ')
            .trim();

          const address = String(item.address || '')
            .replace(/\s+/g, ' ')
            .trim();

          if (!name && !address) return;

          let addressStatus = 'check';

          if (item.addressStatus === 'ok') {
            addressStatus = 'ok';
          } else if (item.addressStatus === 'check') {
            addressStatus = 'check';
          } else if (item.needsReview === false) {
            addressStatus = 'ok';
          }

          const row = {
            name: name,
            address: address,
            addressStatus: addressStatus
          };

          const key = (row.name + '|' + row.address).toLocaleLowerCase('sk');

          if (seen.has(key)) return;

          seen.add(key);
          output.push(row);
        });

        return {
          contractVersion: '1.0',
          source: source,
          records: output,
          summary: {
            total: output.length,
            needsReview: output.filter(function (row) {
              return row.addressStatus === 'check';
            }).length
          }
        };
      }

      Pipeline.getModule = function (source) {
        const key = String(source || 'GENERIC').toUpperCase();
        const getter = modules[key];

        if (!getter) {
          throw new Error('Nepodporovaný OCR zdroj: ' + key);
        }

        const moduleInstance = getter();

        if (!moduleInstance) {
          throw new Error('OCR modul ' + key + ' nie je načítaný.');
        }

        return moduleInstance;
      };

      /*
       * Rozpozná text z obrázkov. Samotné rozpoznávanie vykonáva
       * vybraný špecializovaný OCR modul.
       */
      Pipeline.recognize = async function (files, options) {
        options = options || {};

        const source = String(options.source || 'GENERIC').toUpperCase();
        const moduleInstance = Pipeline.getModule(source);

        if (typeof moduleInstance.recognize !== 'function') {
          throw new Error('OCR modul ' + source + ' nemá funkciu recognize().');
        }

        const result = await moduleInstance.recognize(files, options);

        return {
          contractVersion: '1.0',
          source: source,
          text: String(result && result.text || ''),
          pages: result && Array.isArray(result.pages) ? result.pages : [],
          rows: result && Array.isArray(result.rows) ? result.rows : null
        };
      };

      /*
       * Parsuje už rozpoznaný text. Prednostne použije parser konkrétneho zdroja.
       */
      Pipeline.parse = function (text, options) {
        options = options || {};

        const source = String(options.source || 'GENERIC').toUpperCase();
        const moduleInstance = Pipeline.getModule(source);
        let records;

        if (typeof moduleInstance.parseRecords === 'function') {
          records = moduleInstance.parseRecords(String(text || ''), options);
        } else if (root.OCRParser &&
                   typeof root.OCRParser.parseRecords === 'function') {
          records = root.OCRParser.parseRecords(
            String(text || ''),
            Object.assign({}, options, { source: source })
          );
        } else {
          throw new Error('Nie je dostupný parser pre zdroj ' + source + '.');
        }

        return normalizeRows(records, source);
      };

      /*
       * Kompletný proces: rozpoznanie obrázkov + normalizácia záznamov.
       *
       * Ak špecializovaný modul vráti aspoň jeden záznam v rows, použijú sa
       * tieto výsledky. Ak rows chýba alebo je prázdne, pipeline skúsi
       * parsovať rozpoznaný surový text. Tým sa predíde strate záznamov,
       * ktoré špecializovaný recognizer nedokázal zostaviť.
       */
      Pipeline.run = async function (files, options) {
        options = options || {};

        const source = String(options.source || 'GENERIC').toUpperCase();
        const recognized = await Pipeline.recognize(files, options);

        let parsed;

        if (Array.isArray(recognized.rows) && recognized.rows.length > 0) {
          parsed = normalizeRows(recognized.rows, source);
        } else {
          parsed = Pipeline.parse(recognized.text, {
            source: source,
            placeNames: options.placeNames || []
          });
        }

        parsed.text = recognized.text;
        parsed.pages = recognized.pages;

        return parsed;
      };

      root.PlannerOCR = Pipeline;

      if (typeof module !== 'undefined' && module.exports) {
        module.exports = Pipeline;
      }
    })(typeof window !== 'undefined' ? window : globalThis);
