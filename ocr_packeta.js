/*
 * PACKETA OCR module – Zebra scanner support.
 * Reads Z-BOX rows only. COD/package counters are intentionally ignored.
 * API:
 *   PacketaOCR.recognize(files, { onProgress }) -> { text, rows }
 *   PacketaOCR.parse(text, { correctAddress }) -> rows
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

  // The Zebra list icon is often read as a leading "m". It is not part of the name.
  function stripRowArtifacts(value) {
    let s = cleanLine(value);
    // The left-hand list icon is frequently read as m; occasional O/0 is also an icon.
    s = s.replace(/^(?:m|w|n|o|0)\s+(?=\S)/i, '');
    s = s.replace(/^[-_=~|]+\s*/, '');
    // Tesseract often reads the COD/package pictograms as short tokens after the address.
    s = s.replace(/\s+(?:Qo|Q0|q0|sd|ho|g|x|go|no|am|o|0|©|©\s*KO|„A|\[©\])\s*$/i, '');
    s = s.replace(/\s+(?:[©®]|[=~]+)\s*$/g, '');
    s = s.replace(/\s+([,.:])/g, '$1').replace(/[,.:;]+$/g, '');
    return s.trim();
  }

  function normKey(value) {
    return cleanLine(value).toLocaleLowerCase('sk')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
  }

  // Zebra OCR can confuse Z with 2/7 and omit the hyphen or the space.
  function findZboxStarts(line) {
    const s = cleanLine(line);
    // OCR may put two neighbouring scanner rows on one text line. Return EVERY marker,
    // not only the first one, so one Z-BOX can never swallow the next Z-BOX.
    const re = /(?:^|[^a-z0-9])([z27])\s*[-–—]?\s*box\b/ig;
    const found = [];
    let m;
    while ((m = re.exec(s)) !== null) {
      const markerStart = m.index + m[0].indexOf(m[1]);
      found.push({ start: markerStart, end: re.lastIndex });
      if (m[0].length === 0) re.lastIndex++;
    }
    return found.map((item, i) => ({
      index: item.start,
      label: s.slice(item.end, i + 1 < found.length ? found[i + 1].start : s.length)
        .replace(/^\s*[,.:;-]?\s*/, '').trim()
    }));
  }

  function stripUiTail(value) {
    return stripRowArtifacts(value)
      .replace(/\b(?:ODOBRA[TŤ]\s+BAL[IÍ]K|DOKON[CČ]I[TŤ]|RU[CČ]N[YÝ]|KONTINU[AÁ]LNY)\b.*$/i, '')
      .replace(/\bpr[aá]zdny\s+prepravn[yý]\s+materi[aá]l\b.*$/i, '')
      .trim();
  }

  function isNoiseLine(line) {
    const s = cleanLine(line);
    if (!s) return true;
    return /^(?:exped[ií]cia|e[- ]?s\d|ru[cč]n[yý]|kontinu[aá]ln[yý]|dokon[cč]i[tť]|odobra[tť]\s+bal[ií]k|pr[aá]zdny\s+prepravn[yý]\s+materi[aá]l)$/i.test(s)
      || /^(?:###\s*)?(?:foto|strana)\s+\d+\s*(?:###)?$/i.test(s)
      || /^(?:z[- ]?boxy?|[mwn]|[q0o]{1,3}|\d{1,3}|[|/\\._-]+)$/i.test(s)
      || /^(?:\d{1,2}:\d{2}\s*(?:am|pm)?|\d+\s*)$/i.test(s);
  }

  function stripCounters(value) {
    return stripRowArtifacts(value)
      // Remove only recognizable counter/icon tails; never strip a plain house number.
      .replace(/\s+(?:[qQoO]\s*\d+|[&@]\s*\d+|\d+\s*m\s*\d+)\s*$/i, '')
      .replace(/\s+(?:sd|ho|qo|q0|g|x|go|no|am)\s*$/i, '')
      .replace(/\s+[©®„][^\p{L}\p{N}]*$/u, '')
      .trim();
  }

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
    const lines = String(rawText || '').split(/\r?\n/).map(stripRowArtifacts).filter(Boolean);
    const parsed = [];
    let current = null;

    function finish() {
      if (!current) return;
      const rawLabel = cleanLine(current.parts.join(' ')).replace(/\s+/g, ' ').trim();
      current = null;
      if (!rawLabel || !/[\p{L}]{3}/u.test(rawLabel)) return;

      // Keep the scanner's wording separately; use corrected address only for lookup/navigation.
      const rawFull = 'Z-BOX ' + rawLabel;
      const comma = rawLabel.indexOf(',');
      const rawLocality = comma >= 0 ? rawLabel.slice(0, comma).trim() : '';
      const rawAddressTail = comma >= 0 ? rawLabel.slice(comma + 1).trim() : rawLabel;
      let corrected = rawLabel;
      try { corrected = cleanLine(correctAddress(rawLabel) || rawLabel); } catch (_) { corrected = rawLabel; }
      const correctedComma = corrected.indexOf(',');
      const locality = correctedComma >= 0 ? corrected.slice(0, correctedComma).trim() : rawLocality;
      // Full address is retained (locality + street/number), not just the part after the comma.
      const address = corrected;
      const key = normKey(rawLabel);
      parsed.push({
        id: uid(),
        name: 'Z-BOX ' + rawLabel,
        address,
        locality,
        fullLabel: rawFull,
        rawScannerLabel: rawFull,
        rawAddress: rawLabel,
        addressTail: rawAddressTail,
        matchKey: key,
        type: 'zbox', source: 'packeta', done: false, retry: false,
        hasCod: false, packages: null
      });
    }

    function startStop(label) {
      finish();
      current = { parts: [] };
      const first = stripCounters(stripUiTail(label));
      if (first) current.parts.push(first);
    }

    function addContinuation(value) {
      if (!current) return;
      const line = stripUiTail(value);
      if (!line || isNoiseLine(line)) return;
      if (/pr[aá]zdny\s+prepravn[yý]\s+materi[aá]l|odobra[tť]\s+bal[ií]k|dokon[cč]i[tť]/i.test(line)) {
        finish();
        return;
      }
      const continuation = stripCounters(line)
        .replace(/^[^\p{L}\p{N}]+/u, '')
        .replace(/\s+(?:[©®]|[=~]+)\s*$/g, '')
        .trim();
      // Keep at most two address lines; ignore isolated OCR symbols/counters.
      if (/[\p{L}]{2}/u.test(continuation) && continuation.length <= 110 && current.parts.length < 2) {
        current.parts.push(continuation);
      }
    }

    for (const original of lines) {
      const line = cleanLine(original);
      const starts = findZboxStarts(line);
      if (starts.length) {
        starts.forEach((start, index) => {
          startStop(start.label);
        });
        continue;
      }
      addContinuation(line);
    }
    finish();

    // Merge repeated Z-BOX entries across photographed pages using accent-insensitive text.
    // Do not merge merely similar names: the complete normalized scanner label must match.
    const unique = new Map();
    for (const row of parsed) {
      const key = row.matchKey;
      const old = unique.get(key);
      if (!old || row.address.length > old.address.length) unique.set(key, row);
    }
    return Array.from(unique.values());
  }

  async function loadTesseract() {
    if (root.Tesseract) return root.Tesseract;
    const sources = [
      'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js',
      'https://unpkg.com/tesseract.js@5/dist/tesseract.min.js'
    ];
    let lastError;
    for (const src of sources) {
      try {
        await new Promise((resolve, reject) => {
          const script = document.createElement('script');
          script.src = src; script.async = true;
          script.onload = resolve;
          script.onerror = () => { script.remove(); reject(new Error('Nepodarilo sa načítať OCR knižnicu.')); };
          document.head.appendChild(script);
        });
        if (root.Tesseract) return root.Tesseract;
      } catch (e) { lastError = e; }
    }
    throw lastError || new Error('Tesseract.js nie je dostupný.');
  }

  async function loadImage(file) {
    if (file && file.dataUrl) {
      return new Promise((resolve, reject) => {
        const img = new Image(); img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Fotografiu sa nepodarilo otvoriť.'));
        img.src = file.dataUrl;
      });
    }
    if (typeof createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(file);
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width; canvas.height = bitmap.height;
        canvas.getContext('2d').drawImage(bitmap, 0, 0);
        if (bitmap.close) bitmap.close();
        return canvas;
      } catch (_) { /* Image fallback */ }
    }
    return new Promise((resolve, reject) => {
      const img = new Image(); const url = URL.createObjectURL(file);
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Fotografiu sa nepodarilo dekódovať.')); };
      img.src = url;
    });
  }

  function prepareImage(source) {
    const w = source.naturalWidth || source.width;
    const h = source.naturalHeight || source.height;
    if (!w || !h) throw new Error('Fotografia nemá platné rozmery.');
    const base = document.createElement('canvas'); base.width = w; base.height = h;
    base.getContext('2d', { willReadFrequently: true }).drawImage(source, 0, 0, w, h);

    // Crop only the list column; keep the left edge and full row text, discard counters on the right.
    const cropX = Math.round(w * 0.105), cropY = Math.round(h * 0.245);
    const cropW = Math.round(w * 0.73), cropH = Math.round(h * 0.53);
    const scale = Math.min(3, 3000 / Math.max(cropW, cropH));
    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(cropW * scale));
    out.height = Math.max(1, Math.round(cropH * scale));
    const ctx = out.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(base, cropX, cropY, cropW, cropH, 0, 0, out.width, out.height);
    const image = ctx.getImageData(0, 0, out.width, out.height), d = image.data;
    for (let i = 0; i < d.length; i += 4) {
      const gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      const v = Math.max(0, Math.min(255, (gray - 132) * 1.45 + 132));
      d[i] = d[i + 1] = d[i + 2] = v;
    }
    ctx.putImageData(image, 0, 0);
    return out;
  }

  PacketaOCR.parse = parse;
  PacketaOCR.normalizeForMatch = normKey;
  PacketaOCR.recognize = async function (files, options = {}) {
    const list = Array.from(files || []);
    if (!list.length) throw new Error('Najprv vyber aspoň jednu fotografiu Packeta skenera.');
    const T = await loadTesseract();
    const onProgress = typeof options.onProgress === 'function' ? options.onProgress : function () {};
    const worker = await T.createWorker('slk+eng', 1, {
      workerPath: 'https://cdn.jsdelivr.net/npm/tesseract.js@v5.0.0/dist/worker.min.js',
      corePath: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@v5.0.0',
      langPath: 'https://tessdata.projectnaptha.com/4.0.0',
      logger: onProgress, cacheMethod: 'refresh', workerBlobURL: true
    });
    try {
      const pages = [];
      for (let i = 0; i < list.length; i++) {
        onProgress({ status: 'Packeta OCR – fotografia ' + (i + 1) + '/' + list.length, progress: i / list.length });
        const image = await loadImage(list[i]);
        const prepared = prepareImage(image);
        const result = await worker.recognize(prepared);
        const lines = (result.data.lines || [])
          .map(line => ({ text: cleanLine(line.text), y: line.bbox ? line.bbox.y0 : 0 }))
          .filter(line => line.text)
          .sort((a, b) => a.y - b.y);
        pages.push('### FOTO ' + (i + 1) + ' ###\n' + lines.map(line => line.text).join('\n'));
      }
      const text = pages.join('\n\n');
      return { text, rows: parse(text, options) };
    } finally {
      await worker.terminate();
    }
  };

  root.PacketaOCR = PacketaOCR;
  if (typeof module !== 'undefined' && module.exports) module.exports = PacketaOCR;
})(typeof window !== 'undefined' ? window : globalThis);
