/*
 * PACKETA OCR module – first independent test version.
 * Reads Zebra Packeta Works expedition screenshots and extracts Z-BOX stops.
 * API:
 *   PacketaOCR.recognize(files, { onProgress }) -> { text, rows }
 *   PacketaOCR.parse(text) -> rows
 *
 * It intentionally does NOT geocode or reorder stops. It only reads and
 * normalizes Z-BOX entries so the existing planner can process them later.
 */
(function (root) {
  'use strict';

  const PacketaOCR = {};
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  function cleanLine(value) {
    return String(value || '')
      .normalize('NFKC')
      .replace(/[|¦]/g, ' ')
      .replace(/[\u0000-\u001f]/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[^A-Za-z0-9À-ž]+/u, '')
      .replace(/\s+([,.:])/g, '$1')
      .trim();
  }

  function normKey(value) {
    return cleanLine(value).toLocaleLowerCase('sk')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ').trim();
  }

  function isZboxStart(line) {
    return /^z\s*[-–—]?\s*box\b/i.test(cleanLine(line));
  }

  function isFooterOrHeader(line) {
    const s = cleanLine(line);
    return /^(exped[ií]cia|e[- ]?s\d|ru[cč]n[yý]|kontinu[aá]ln[yý]|dokon[cč]i[tť]|odobra[tť]\s+bal[ií]k|pr[aá]zdny\s+prepravn[yý]\s+materi[aá]l)$/i.test(s) || /^(?:###\s*)?FOTO\s+\d+\s*(?:###)?$/i.test(s)
      || /^(\d{1,3}\s*)$/.test(s)
      || /^(z[- ]?boxy?)$/i.test(s);
  }

  function splitZboxLabel(full) {
    let label = cleanLine(full).replace(/^z\s*[-–—]?\s*box\s*/i, '').trim();
    // Scanner rows are normally "Z-BOX municipality, street/address".
    // Keep the full label; split only at the first comma for a useful address field.
    const comma = label.indexOf(',');
    const locality = comma >= 0 ? label.slice(0, comma).trim() : '';
    const address = comma >= 0 ? label.slice(comma + 1).trim() : label;
    return { locality, address };
  }

  function parse(rawText) {
    const lines = String(rawText || '').split(/\r?\n/).map(cleanLine).filter(Boolean);
    const candidates = [];
    let current = null;

    const finish = () => {
      if (!current) return;
      let label = cleanLine(current.join(' '));
      // Remove accidental duplicate OCR prefix fragments.
      label = label.replace(/\s+/g, ' ').trim();
      // OCR sometimes drops the opening bracket on a location hint.
      label = label.replace(/(\d)\s+([A-Za-zÀ-ž][^()]*)\)$/u, '$1 ($2)');
      if (isZboxStart(label)) {
        const parts = splitZboxLabel(label);
        const key = normKey(label);
        if (key && !candidates.some(x => x._key === key)) {
          candidates.push({
            id: uid(),
            name: 'Z-BOX ' + label.replace(/^z\s*[-–—]?\s*box\s*/i, '').trim(),
            address: parts.address,
            locality: parts.locality,
            fullLabel: 'Z-BOX ' + label.replace(/^z\s*[-–—]?\s*box\s*/i, '').trim(),
            type: 'zbox',
            source: 'packeta',
            done: false,
            retry: false,
            hasCod: false,
            packages: null,
            _key: key
          });
        }
      }
      current = null;
    };

    for (const line of lines) {
      if (isZboxStart(line)) {
        finish();
        current = [line];
        continue;
      }
      if (!current) continue;
      if (isFooterOrHeader(line)) {
        finish();
        continue;
      }
      // A wrapped address is on the next visual line. Accept a short
      // continuation only when it looks like address/location text.
      if (current.length < 3 && /[A-Za-zÀ-ž]/u.test(line) && line.length < 90) {
        current.push(line);
      } else {
        finish();
      }
    }
    finish();
    return candidates.map(({ _key, ...row }) => row);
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
          script.src = src;
          script.async = true;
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
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Fotografiu sa nepodarilo otvoriť.'));
        img.src = file.dataUrl;
      });
    }
    if (typeof createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(file);
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        canvas.getContext('2d').drawImage(bitmap, 0, 0);
        if (bitmap.close) bitmap.close();
        return canvas;
      } catch (_) { /* use Image fallback */ }
    }
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Fotografiu sa nepodarilo dekódovať.')); };
      img.src = url;
    });
  }

  function prepareImage(source) {
    const w = source.naturalWidth || source.width;
    const h = source.naturalHeight || source.height;
    if (!w || !h) throw new Error('Fotografia nemá platné rozmery.');
    const base = document.createElement('canvas');
    base.width = w; base.height = h;
    const ctx = base.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(source, 0, 0, w, h);

    // Packeta scanner rows occupy the left part of the screen; the right
    // column contains icons and package counts. Crop it to prevent numbers
    // such as 2/2 or 3/3 from being interpreted as part of the address.
    const cropX = Math.round(w * 0.10);
    const cropY = Math.round(h * 0.13);
    const cropW = Math.round(w * 0.72);
    const cropH = Math.round(h * 0.82);
    const scale = Math.min(2.2, 2400 / Math.max(cropW, cropH));
    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(cropW * scale));
    out.height = Math.max(1, Math.round(cropH * scale));
    const octx = out.getContext('2d', { willReadFrequently: true });
    octx.drawImage(base, cropX, cropY, cropW, cropH, 0, 0, out.width, out.height);
    const image = octx.getImageData(0, 0, out.width, out.height);
    const d = image.data;
    for (let i = 0; i < d.length; i += 4) {
      const gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      const v = Math.max(0, Math.min(255, (gray - 128) * 1.28 + 128));
      d[i] = d[i + 1] = d[i + 2] = v;
    }
    octx.putImageData(image, 0, 0);
    return out;
  }

  PacketaOCR.parse = parse;
  PacketaOCR.recognize = async function (files, options = {}) {
    const list = Array.from(files || []);
    if (!list.length) throw new Error('Najprv vyber aspoň jednu fotografiu Packeta skenera.');
    const T = await loadTesseract();
    const onProgress = typeof options.onProgress === 'function' ? options.onProgress : function () {};
    const worker = await T.createWorker('slk+eng', 1, {
      workerPath: 'https://cdn.jsdelivr.net/npm/tesseract.js@v5.0.0/dist/worker.min.js',
      corePath: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@v5.0.0',
      langPath: 'https://tessdata.projectnaptha.com/4.0.0',
      logger: onProgress,
      cacheMethod: 'refresh',
      workerBlobURL: true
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
      return { text, rows: parse(text) };
    } finally {
      await worker.terminate();
    }
  };

  root.PacketaOCR = PacketaOCR;
  if (typeof module !== 'undefined' && module.exports) module.exports = PacketaOCR;
})(typeof window !== 'undefined' ? window : globalThis);
