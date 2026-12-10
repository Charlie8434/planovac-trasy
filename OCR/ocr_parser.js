/*
 * PLANOVAC TRASY – UNIVERZALNY OCR PARSER
 * Verzia: 0.1.0
 *
 * Uloha:
 *  - z textu rozpoznaneho lokalnym OCR vyextrahovat IBA meno/nazov zakaznika
 *    a adresu,
 *  - zachovat aj zaznamy s neuplnou alebo neistou adresou,
 *  - nikdy nedoplnat udaje, ktore OCR nenaslo.
 *
 * Tento parser neposiela data na internet a neobsahuje ziadne API volania.
 *
 * Verejne API:
 *   OCRParser.parse(text, options) -> { records, ignoredLines }
 *   OCRParser.parseLines(lines, options)
 *
 * Vystup zaznamu:
 *   { name, address, addressStatus }
 *   addressStatus: "ok" | "check"
 *
 * Poznamka:
 *   Verzia 0.1 je konzervativny zaklad. OCR text nema vzdy zachovane
 *   stlpce a pozicie, preto pri nejednoznacnom rozlozeni moze byt potrebne
 *   doplnit pravidla alebo odovzdat blok na rucnu kontrolu.
 */
(function (root) {
  'use strict';

  const OCRParser = {};

  const DEFAULT_OPTIONS = {
    // Mestske/obecne nazvy sa nesmu natvrdo predpokladat.
    // Zoznam je volitelny a mozno ho neskor naplnit lokalnym registrom.
    placeNames: [],
    // Volitelne: TOPTRANS, PACKETA, PAPER alebo AUTO.
    source: 'AUTO'
  };

  const LOGISTICS_LINE = [
    /^\s*(dobierka|dobierky|cod|hmotnost|váha|vaha|počet|pocet|kusy|balíky|baliky|zásielka|zasielka)\b/i,
    /^\s*(tel\.?|telef[oó]n|mobil|e-?mail)\s*[:：]/i,
    /^\s*(objedn[aá]vka|č[ií]slo zásielky|cislo zasielky|exped[ií]cia|tracking)\b/i,
    /^\s*\d{7,}\s*$/
  ];

  const COMPANY_HINT = /\b(s\.?\s*r\.?\s*o\.?|a\.?\s*s\.?|k\.?\s*s\.?|s\.?\s*e\.?|spol\.?\s*s?\s*r\.?\s*o\.?)\b/i;
  const BOX_HINT = /\b(z[\s-]?box|packeta point|výdajné miesto|vydajne miesto)\b/i;
  const HOUSE_NUMBER = /\b\d+[a-zA-Z]?(?:\/\d+[a-zA-Z]?)?\b/;
  const STREET_HINT = /\b(ul\.?|ulica|námestie|namestie|nábrežie|nabrežie|trieda|alej[a-y]?|cesta|sídlisko|sidlisko|rad|lúčky|lucky|družstevná|druzstevna)\b/i;

  function cleanLine(value) {
    return String(value || '')
      .replace(/[\u0000-\u001f]/g, ' ')
      .replace(/[|¦]/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[\s,;:•·\-–—]+|[\s,;:•·\-–—]+$/g, '')
      .trim();
  }

  function isNoise(line) {
    if (!line) return true;
    if (LOGISTICS_LINE.some(pattern => pattern.test(line))) return true;
    if (/^(rozvoz|príjemca|prijemca|odosielateľ|odosielatel|adresa|zákazník|zakaznik)$/i.test(line)) return true;
    if (/^[\d\s.,:/#-]+$/.test(line)) return true;
    return false;
  }

  function hasPlaceHint(line, options) {
    const places = options.placeNames || [];
    return places.some(place => {
      const escaped = String(place).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp('(^|[,\\s])' + escaped + '($|[,\\s])', 'i').test(line);
    });
  }

  function looksLikeAddress(line, options) {
    if (!line) return false;
    const hasNumber = HOUSE_NUMBER.test(line);
    const hasComma = line.includes(',');
    const hasStreet = STREET_HINT.test(line);
    const hasPlace = hasPlaceHint(line, options);
    const hasBox = BOX_HINT.test(line);

    // Z-BOX riadok je adresa aj vtedy, ak OCR nezachytil cislo.
    if (hasBox && (hasComma || hasNumber || line.length > 12)) return true;
    // Najbezpecnejsie rozpoznanie: lokalita + ulica/cislo.
    if (hasComma && (hasNumber || hasStreet || hasPlace)) return true;
    if (hasStreet && hasNumber) return true;
    if (hasPlace && (hasNumber || hasStreet)) return true;
    // Samotna obec/mesto je neuplna adresa, ale musi byt v lokalnom registri.
    if (hasPlace && !COMPANY_HINT.test(line)) return true;
    return false;
  }

  function addressStatus(address, options) {
    const hasNumber = HOUSE_NUMBER.test(address);
    const hasStreet = STREET_HINT.test(address);
    const hasComma = address.includes(',');
    const hasBox = BOX_HINT.test(address);
    const hasPlace = hasPlaceHint(address, options);

    // Bez cisla domu je adresa kontrolna; Z-BOX moze byt identifikovany
    // aj nazvom miesta, ale bez potvrdeneho cisla ostava na kontrolu.
    if (hasNumber && (hasComma || hasStreet || hasPlace || hasBox)) return 'ok';
    return 'check';
  }

  function cleanName(value) {
    let name = cleanLine(value);
    name = name.replace(/^\d{1,4}\s+/, '');
    name = name.replace(/\s+\d{1,4}$/, '');
    return name;
  }

  function isPlausibleName(line) {
    if (!line || isNoise(line) || looksLikeAddress(line, DEFAULT_OPTIONS)) return false;
    if (line.length < 2 || line.length > 100) return false;
    if (/https?:|www\.|@/.test(line)) return false;
    // Samotne cisla alebo logisticke identifikatory nie su meno.
    if (!/[A-Za-zÀ-ž]/.test(line)) return false;
    return true;
  }

  function splitAddressAndNameFromLine(line, options) {
    // Podpora bezneho riadku "Meno, Mesto, Ulica 12".
    // Rozdelujeme iba vtedy, ak pravy usek vyzera ako adresa.
    const parts = line.split(/\s{2,}|\s+\|\s+/).map(cleanLine).filter(Boolean);
    if (parts.length >= 2) {
      for (let i = 1; i < parts.length; i++) {
        const candidate = parts.slice(i).join(', ');
        if (looksLikeAddress(candidate, options)) {
          return { name: cleanName(parts.slice(0, i).join(' ')), address: candidate };
        }
      }
    }

    const commaParts = line.split(',').map(cleanLine).filter(Boolean);
    if (commaParts.length >= 3) {
      for (let i = 1; i < commaParts.length; i++) {
        const candidate = commaParts.slice(i).join(', ');
        if (looksLikeAddress(candidate, options)) {
          return { name: cleanName(commaParts.slice(0, i).join(' ')), address: candidate };
        }
      }
    }
    return null;
  }

  function uniqueRecords(records) {
    const seen = new Set();
    return records.filter(record => {
      const key = (record.name + '|' + record.address).toLocaleLowerCase('sk');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  OCRParser.parseLines = function (inputLines, userOptions) {
    const options = Object.assign({}, DEFAULT_OPTIONS, userOptions || {});
    const lines = (inputLines || []).map(cleanLine).filter(Boolean);
    const records = [];
    const ignoredLines = [];
    let pendingName = '';

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (isNoise(line)) {
        ignoredLines.push(line);
        continue;
      }

      const inline = splitAddressAndNameFromLine(line, options);
      if (inline && inline.name && inline.address) {
        records.push({
          name: inline.name,
          address: inline.address,
          addressStatus: addressStatus(inline.address, options)
        });
        pendingName = '';
        continue;
      }

      if (looksLikeAddress(line, options)) {
        // Ak pred adresou existuje meno/firmu, priradime ju k adrese.
        if (pendingName) {
          records.push({
            name: pendingName,
            address: line,
            addressStatus: addressStatus(line, options)
          });
          pendingName = '';
        } else {
          // Adresu nestracame ani vtedy, ked meno nebolo citatelne.
          records.push({
            name: '',
            address: line,
            addressStatus: 'check'
          });
        }
        continue;
      }

      if (isPlausibleName(line)) {
        // Viac riadkov mena (napr. titul + meno) spojime konzervativne.
        if (!pendingName) pendingName = cleanName(line);
        else if (COMPANY_HINT.test(pendingName) || COMPANY_HINT.test(line) || BOX_HINT.test(pendingName)) {
          pendingName = cleanName(pendingName + ' ' + line);
        } else {
          // Predchadzajuci osamely text ponechame ako meno; novy riadok
          // moze byt druha osoba, preto ho nelepime automaticky.
          ignoredLines.push(pendingName);
          pendingName = cleanName(line);
        }
        continue;
      }

      ignoredLines.push(line);
    }

    if (pendingName) {
      // Meno bez citatelnej adresy sa zachova a oznaci na kontrolu.
      records.push({ name: pendingName, address: '', addressStatus: 'check' });
    }

    return {
      records: uniqueRecords(records),
      ignoredLines,
      source: options.source
    };
  };

  OCRParser.parse = function (text, options) {
    const lines = String(text || '').replace(/\r/g, '\n').split('\n');
    return OCRParser.parseLines(lines, options);
  };

  OCRParser.parseRecords = function (text, options) {
    const result = OCRParser.parse(text, options);
    return result.records.map(record => ({
      name: String(record.name || '').trim(),
      address: String(record.address || '').trim(),
      addressStatus: record.addressStatus === 'ok' ? 'ok' : 'check'
    }));
  };

  OCRParser.validate = function (record) {
    const name = String(record && record.name || '').trim();
    const address = String(record && record.address || '').trim();
    return { valid: !!(name || address), addressStatus: address && /\d/.test(address) ? 'ok' : 'check' };
  };

  OCRParser.version = '1.0.0';
  OCRParser.contractVersion = '1.0';
  root.OCRParser = OCRParser;
  if (typeof module !== 'undefined' && module.exports) module.exports = OCRParser;
})(typeof window !== 'undefined' ? window : globalThis);
