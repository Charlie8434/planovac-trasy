/*
 * PACKETA OCR module 1.2.1 – Zebra scanner support.
 * Reads Z-BOX rows only. COD/package counters are intentionally ignored.
 * API:
 *   PacketaOCR.recognize(files, { onProgress }) -> { text, rows }
 *   PacketaOCR.parse(text, { correctAddress }) -> rows
 * Recognition is delegated to the shared OCREngine; Packeta keeps its own crop and parser rules.
 *
 * The exact scanner label is retained for matching against Packeta's JSON.
 * Address correction is conservative: locality correction can use the
 * planner's shared address-register helper when it is available.
 */
(function (root) {
  'use strict';

  const PacketaOCR = {};
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  function cleanLine(value) {
    return String(value || '').normalize('NFKC')
      .replace(/[|¦]/g, ' ')
      .replace(/[\u0000-\u001f]/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^\s*[•·▪◦]+\s*/, '')
      .replace(/\s+([,.:])/g, '$1')
      .trim();
  }

  function normKey(value) {
    return cleanLine(value).toLocaleLowerCase('sk')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
  }

  // Zebra OCR can confuse Z with 2/7 and omit the hyphen or the space.
  function findZboxStart(line) {
    const s = cleanLine(line);
    const re = /(?:^|[^a-z0-9])([z27])\s*[-–—]?\s*box\b/i;
    const m = re.exec(s);
    if (!m) return null;
    const markerEnd = m.index + m[0].length;
    return { index: m.index + m[0].indexOf(m[1]), label: s.slice(markerEnd).replace(/^\s*[,.:;-]?\s*/, '').trim() };
  }

  function isNoiseLine(line) {
    const s = cleanLine(line);
    if (!s) return true;
    // Scanner controls/status can be appended to OCR text on the same line.
    if (/(?:odobra[tť]\s+bal[ií]k|dokon[cč]i[tť]|pr[aá]zdny\s+prepravn[yý]\s+materi[aá]l|ru[cč]n[yý]\s+kont)/i.test(s)) return true;
    return /^(?:exped[ií]cia|e[- ]?s\d|ru[cč]n[yý]|kontinu[aá]ln[yý])$/i.test(s)
      || /^(?:###\s*)?(?:foto|strana)\s+\d+\s*(?:###)?$/i.test(s)
      || /^(?:z[- ]?boxy?|[mwn]|[q0o]{1,3}|[|/\\._-]+)$/i.test(s)
      || /^\d{1,2}:\d{2}\s*(?:am|pm)?$/i.test(s);
  }

  function stripControlTail(value) {
    return cleanLine(value)
      .replace(/\s+(?:ru[cč]n[yý]\s+kont[ií].*|odobra[tť]\s+bal[ií]k.*|dokon[cč]i[tť].*|pr[aá]zdny\s+prepravn[yý]\s+materi[aá]l.*)$/i, '')
      .trim();
  }

  // Do not parse or strip package counters from text. The Packeta image crop
  // excludes the scanner's right-hand counter/icon column entirely.

  function defaultAddressCorrection(address) {
    // Existing planner helper corrects locality OCR against its shared registry.
    try {
      if (typeof root.correctKnownLocalityOCR === 'function') {
        return root.correctKnownLocalityOCR(address);
      }
    } catch (e) { /* Keep the OCR result if the optional helper is unavailable. */ }
    return address;
  }

  function parse(rawText, options = {}) {
    const correctAddress = typeof options.correctAddress === 'function'
      ? options.correctAddress : defaultAddressCorrection;
    const lines = String(rawText || '').split(/\r?\n/).map(cleanLine).filter(Boolean);
    const parsed = [];
    let current = null;
    let knownLocality = '';

    function finish() {
      if (!current) return;
      const labelParts = current.parts.map(cleanLine).filter(Boolean);
      const rawLabel = cleanLine(labelParts.join(' '))
        .replace(/\bZa\s+no\s+Jarkom\b/ig, 'Za Jarkom')
        .replace(/\s+/g, ' ').trim();
      current = null;
      if (!rawLabel || !/[\p{L}]{3}/u.test(rawLabel)) return;

      // Packeta format:
      // Z-BOX <locality>, <street + number> (<partner>)
      // The locality and optional partner belong to the name.
      // Only the text between comma and optional parentheses is the address.
      const comma = rawLabel.indexOf(',');
      // Some Zebra OCR results split the label into separate lines and lose
      // the comma: e.g. ['Martin', 'Stavbárska 2']. In that case use the first
      // OCR line as locality and the remaining line(s) as the street address.
      const splitByLines = comma < 0 && labelParts.length >= 2;
      const hasSeparator = comma >= 0 || splitByLines;
      const rawLocality = comma >= 0
        ? rawLabel.slice(0, comma).trim()
        : (splitByLines ? labelParts[0] : rawLabel);
      let afterComma = comma >= 0
        ? rawLabel.slice(comma + 1).trim()
        : (splitByLines ? labelParts.slice(1).join(' ').trim() : '');

      let partnerSuffix = '';
      const partnerMatch = afterComma.match(/\s*(\([^()]*\))\s*$/);
      if (partnerMatch) {
        partnerSuffix = partnerMatch[1].trim();
        afterComma = afterComma.slice(0, partnerMatch.index).trim();
      }

      const name = cleanLine('Z-BOX ' + rawLocality + (partnerSuffix ? ' ' + partnerSuffix : ''));
      const rawAddress = afterComma;
      let correctedStreet = rawAddress;
      if (rawAddress) {
        try {
          correctedStreet = cleanLine(correctAddress(rawAddress) || rawAddress);
        } catch (_) {
          correctedStreet = rawAddress;
        }
      }

      // Packeta's label stores the locality before the comma and the street
      // after it. Keep the locality in the customer name for exact Z-BOX
      // registry matching, but also include it in the address used by the
      // planner and GPS lookup (street + city).
      const address = correctedStreet && rawLocality
        ? (normKey(correctedStreet).endsWith(normKey(rawLocality))
            ? correctedStreet
            : correctedStreet + ', ' + rawLocality)
        : correctedStreet;

      const addressLooksComplete = hasSeparator &&
        /[\p{L}]{2}/u.test(rawAddress) &&
        /\d/.test(rawAddress);
      const fullLabel = 'Z-BOX ' + rawLabel;
      const key = normKey(rawLabel);

      parsed.push({
        id: uid(),
        name,
        address,
        locality: rawLocality,
        fullLabel,
        rawScannerLabel: fullLabel,
        rawAddress,
        addressTail: rawAddress,
        matchKey: key,
        needsReview: !addressLooksComplete,
        reviewReason: addressLooksComplete ? '' : 'Skontrolovať úplnosť adresy Z-BOXu',
        type: 'zbox', source: 'packeta', done: false, retry: false,
        hasCod: false, packages: null
      });
    }
    function implicitZboxStart(line) {
      if (!knownLocality) return '';
      const escaped = knownLocality.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      // Sometimes OCR loses the complete 'Z-BOX' marker. If the locality is
      // still present immediately before a comma, treat it as a new stop.
      const re = new RegExp('(?:^|\\b)' + escaped + '\\s*,\\s*(.+)$', 'i');
      const match = re.exec(line);
      return match ? ('Z-BOX ' + knownLocality + ', ' + match[1].trim()) : '';
    }

    for (const original of lines) {
      const line = cleanLine(original);
      const start = findZboxStart(line);
      if (start) {
        finish();
        current = { parts: [] };
        const first = cleanLine(start.label);
        const commaAt = first.indexOf(',');
        if (commaAt > 0) knownLocality = first.slice(0, commaAt).trim();
        if (first) current.parts.push(first);
        continue;
      }
      const implicitStart = current ? implicitZboxStart(line) : '';
      if (implicitStart && current.parts.join(' ').includes(',')) {
        finish();
        current = { parts: [implicitStart.replace(/^Z-BOX\s+/i, '')] };
        continue;
      }
      if (!current) continue;
      if (isNoiseLine(line)) continue;
      // Partner suffix may be printed on a separate line; keep it with the Z-BOX name.
      if (/^\(?\s*coop\s+jednota\s*\)?$/i.test(line)) {
        const partner = '(' + line.replace(/[()]/g, '').trim() + ')';
        if (current.parts.length) current.parts[current.parts.length - 1] += ' ' + partner;
        continue;
      }
      if (/(?:pr[aá]zdny\s+prepravn[yý]\s+materi[aá]l|odobra[tť]\s+bal[ií]k|dokon[cč]i[tť]|ru[cč]n[yý]\s+kont)/i.test(line)) {
        finish();
        continue;
      }
      const continuation = stripControlTail(line)
        .replace(/^[^\p{L}\p{N}]+/u, '')
        .trim();
      // A standalone house number (e.g. Varín, Jozefa Martinčeka / 1044)
      // belongs to the preceding street, not to the scanner's package counter.
      if (/^\d{1,5}[a-z]?$/i.test(continuation) && current.parts.length > 0 && current.parts.length < 3) {
        current.parts[current.parts.length - 1] += ' ' + continuation;
      } else if (/[\p{L}]{2}/u.test(continuation) && continuation.length <= 110 && current.parts.length < 3) {
        current.parts.push(continuation);
      }
    }
    finish();

    // Merge only exact normalized scanner-label duplicates.
    // Fuzzy matching is intentionally disabled: nearby/different Z-BOXes
    // can have very similar names or street labels.
    const unique = [];
    for (const row of parsed) {
      const duplicate = unique.find(old => old.matchKey === row.matchKey);
      if (!duplicate) unique.push(row);
      else if (row.address.length > duplicate.address.length) {
        Object.assign(duplicate, row);
      }
    }
    return unique;
  }

  PacketaOCR.version = '1.2.2';
  PacketaOCR.contractVersion = '1.0';
  PacketaOCR.source = 'PACKETA';
  PacketaOCR.parse = parse;
  PacketaOCR.parseRecords = function (text, options) {
    return parse(text, options).map(row => ({
      name: String(row.name || '').trim(),
      address: String(row.address || '').trim(),
      addressStatus: row.needsReview ? 'check' : 'ok'
    })).filter(row => row.name || row.address);
  };
  PacketaOCR.normalizeForMatch = normKey;
  // Packeta-specific crop is retained as a preprocessing callback.
  // Tesseract worker lifecycle and recognition are handled by OCREngine.
  async function preparePacketaImage(file) {
    const image = await new Promise((resolve, reject) => {
      if (file && file.dataUrl) {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Fotografiu sa nepodarilo otvoriť.'));
        img.src = file.dataUrl;
        return;
      }
      if (typeof createImageBitmap === 'function') {
        createImageBitmap(file).then(bitmap => {
          const canvas = document.createElement('canvas');
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
          canvas.getContext('2d').drawImage(bitmap, 0, 0);
          if (bitmap.close) bitmap.close();
          resolve(canvas);
        }).catch(() => {
          const img = new Image();
          const url = URL.createObjectURL(file);
          img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
          img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Fotografiu sa nepodarilo dekódovať.')); };
          img.src = url;
        });
        return;
      }
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Fotografiu sa nepodarilo dekódovať.')); };
      img.src = url;
    });

    const w = image.naturalWidth || image.width;
    const h = image.naturalHeight || image.height;
    if (!w || !h) throw new Error('Fotografia nemá platné rozmery.');
    const base = document.createElement('canvas');
    base.width = w;
    base.height = h;
    base.getContext('2d', { willReadFrequently: true }).drawImage(image, 0, 0, w, h);

    // Packeta Zebra expedition list: OCR only the stop-label column and the
    // visible list area. The right-hand package/cash counters, header, summary
    // and bottom scanner controls are deliberately outside the OCR image.
    // Ratios are based on the tested Zebra screen layout; they can be tuned from tests.
    const cropX = Math.round(w * 0.16), cropY = Math.round(h * 0.365);
    const cropW = Math.round(w * 0.47), cropH = Math.round(h * 0.40);
    const scale = Math.min(3, 3000 / Math.max(cropW, cropH));
    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(cropW * scale));
    out.height = Math.max(1, Math.round(cropH * scale));
    const ctx = out.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(base, cropX, cropY, cropW, cropH, 0, 0, out.width, out.height);
    const pixels = ctx.getImageData(0, 0, out.width, out.height);
    const d = pixels.data;
    for (let i = 0; i < d.length; i += 4) {
      const gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      const value = Math.max(0, Math.min(255, (gray - 132) * 1.45 + 132));
      d[i] = d[i + 1] = d[i + 2] = value;
    }
    ctx.putImageData(pixels, 0, 0);
    return out;
  }

  PacketaOCR.recognize = async function (files, options = {}) {
    const list = Array.from(files || []);
    if (!list.length) throw new Error('Najprv vyber aspoň jednu fotografiu Packeta skenera.');
    if (!root.OCREngine || typeof root.OCREngine.recognize !== 'function') {
      throw new Error('Chýba spoločné OCR jadro. Načítaj ocr_engine.js pred Packeta modulom.');
    }

    const onProgress = typeof options.onProgress === 'function' ? options.onProgress : function () {};
    const result = await root.OCREngine.recognize(list, {
      language: options.language || 'slk+eng',
      pageSegMode: options.pageSegMode || 6,
      preprocess: preparePacketaImage,
      onProgress: message => {
        onProgress({
          status: 'Packeta OCR – ' + (message.detail || message.stage || ''),
          progress: message.progress || 0,
          stage: message.stage || ''
        });
      },
      workerPath: options.workerPath,
      corePath: options.corePath,
      langPath: options.langPath,
      workerOptions: options.workerOptions || {}
    });

    const pages = (result.pages || []).map((page, index) =>
      '### FOTO ' + (index + 1) + ' ###\n' + (page.text || '')
    );
    const text = pages.join('\n\n');
    return { text, rows: parse(text, options), pages: result.pages || [] };
  };

  root.PacketaOCR = PacketaOCR;
  if (typeof module !== 'undefined' && module.exports) module.exports = PacketaOCR;
})(typeof window !== 'undefined' ? window : globalThis);
