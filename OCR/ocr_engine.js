/*
 * PLÁNOVAČ TRÁS – UNIVERZÁLNE OCR JADRO
 * Verzia: 1.1.1
 *
 * Úloha:
 *  - lokálne spracovať fotografie v prehliadači používateľa,
 *  - pripraviť obraz na OCR,
 *  - rozpoznať text pomocou Tesseract.js načítaného z CDN alebo už prítomného v aplikácii,
 *  - vrátiť text, riadky a mieru istoty pre ďalší parser.
 *
 * Dôležité:
 *  - tento modul neposiela fotografie ani rozpoznaný text na API/server,
 *  - pri chýbajúcom Tesseract.js ho načíta z CDN; pre offline prevádzku
 *    treba nastaviť lokálne worker/core/lang cesty cez configure().
 *  - rozpoznanie znakov je oddelené od interpretácie mien a adries.
 *
 * Verejné API:
 *   OCREngine.configure(options)
 *   OCREngine.recognize(files, { onProgress, preprocess })
 *   OCREngine.preprocess(file, options)
 *   OCREngine.normalizeText(text)
 */
(function (root) {
  'use strict';

  const OCREngine = {};
  let settings = {
    language: 'slk+eng',
    pageSegMode: 6,
    upscale: 2,
    contrast: 1.35,
    brightness: 1.02,
    workerPath: null,
    corePath: null,
    langPath: null,
    workerOptions: {}
  };

  function asArray(files) {
    if (!files) return [];
    if (Array.isArray(files)) return files;
    if (typeof FileList !== 'undefined' && files instanceof FileList) return Array.from(files);
    return [files];
  }

  function loadImage(file) {
    return new Promise((resolve, reject) => {
      if (file instanceof HTMLImageElement) return resolve(file);
      const image = new Image();
      let objectUrl = null;
      image.onload = () => {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        resolve(image);
      };
      image.onerror = () => {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        reject(new Error('Fotografiu sa nepodarilo načítať: ' + (file.name || 'obrázok')));
      };
      if (typeof file === 'string') image.src = file;
      else if (file && file.dataUrl) image.src = file.dataUrl;
      else if (file instanceof Blob) {
        objectUrl = URL.createObjectURL(file);
        image.src = objectUrl;
      } else reject(new Error('Nepodporovaný vstup OCR.'));
    });
  }

  async function preprocess(file, options) {
    const opts = Object.assign({}, settings, options || {});
    const image = await loadImage(file);
    const scale = Math.min(Number(opts.upscale)||1, 3200/Math.max(image.naturalWidth,image.naturalHeight), Math.sqrt(6000000/(image.naturalWidth*image.naturalHeight)));
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Pre úpravu fotografie sa nepodarilo vytvoriť canvas.');
    ctx.drawImage(image, 0, 0, width, height);

    const frame = ctx.getImageData(0, 0, width, height);
    const pixels = frame.data;
    const contrast = Number(opts.contrast) || 1;
    const brightness = Number(opts.brightness) || 1;
    const intercept = 128 * (1 - contrast);
    for (let i = 0; i < pixels.length; i += 4) {
      const gray = (0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2]) * brightness;
      const value = Math.max(0, Math.min(255, gray * contrast + intercept));
      pixels[i] = pixels[i + 1] = pixels[i + 2] = value;
    }
    ctx.putImageData(frame, 0, 0);
    return canvas;
  }

  function normalizeText(text) {
    return String(text || '')
      .replace(/\r/g, '\n')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ')
      .split('\n')
      .map(line => line.replace(/[\t ]+/g, ' ').trim())
      .filter(Boolean)
      .join('\n');
  }

  let tesseractLoadPromise = null;

  OCREngine.getTesseract = async function (options) {
    if (root.Tesseract && typeof root.Tesseract.createWorker === 'function') return root.Tesseract;
    if (!tesseractLoadPromise) {
      const urls = (options && options.scriptUrls) || settings.scriptUrls || [
        'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js',
        'https://unpkg.com/tesseract.js@5/dist/tesseract.min.js'
      ];
      tesseractLoadPromise = (async () => {
        let lastError;
        for (const url of urls) {
          try {
            await new Promise((resolve, reject) => {
              const script = document.createElement('script');
              script.src = url; script.async = true;
              script.onload = resolve;
              script.onerror = () => { script.remove(); reject(new Error('Nepodarilo sa načítať Tesseract.js: ' + url)); };
              document.head.appendChild(script);
            });
            if (root.Tesseract && typeof root.Tesseract.createWorker === 'function') return root.Tesseract;
          } catch (error) { lastError = error; }
        }
        throw lastError || new Error('Tesseract.js nie je dostupný.');
      })().catch(error => { tesseractLoadPromise = null; throw error; });
    }
    return tesseractLoadPromise;
  };

  function requireTesseract() {
    if (!root.Tesseract || typeof root.Tesseract.createWorker !== 'function') {
      throw new Error('Tesseract.js ešte nie je načítaný. Použi await OCREngine.getTesseract().');
    }
    return root.Tesseract;
  }

  OCREngine.version = '1.1.1';
  OCREngine.contractVersion = '1.0';

  OCREngine.configure = function (options) {
    settings = Object.assign({}, settings, options || {});
    return Object.assign({}, settings);
  };

  OCREngine.preprocess = preprocess;
  OCREngine.normalizeText = normalizeText;

  OCREngine.recognize = async function (inputFiles, options) {
    const files = asArray(inputFiles).filter(Boolean);
    if (!files.length) throw new Error('Nie je vybraná žiadna fotografia.');
    const opts = Object.assign({}, settings, options || {});
    const Tesseract = requireTesseract();
    const pages = [];
    let worker = null;
    const report = (stage, progress, detail) => {
      if (typeof opts.onProgress === 'function') {
        opts.onProgress({ stage, progress, detail: detail || '' });
      }
    };

    try {
      report('initializing', 0, 'Pripravujem lokálne OCR');
      const workerConfig = Object.assign({}, opts.workerOptions || {});
      if (opts.workerPath) workerConfig.workerPath = opts.workerPath;
      if (opts.corePath) workerConfig.corePath = opts.corePath;
      if (opts.langPath) workerConfig.langPath = opts.langPath;
      worker = await Tesseract.createWorker(opts.language, 1, {
        ...workerConfig,
        logger: message => {
          if (message && typeof message.progress === 'number') {
            report(message.status || 'recognizing', message.progress, message.status || '');
          }
          if (typeof opts.logger === 'function') opts.logger(message);
        }
      });
      if (worker.setParameters) {
        await worker.setParameters({
          tessedit_pageseg_mode: String(opts.pageSegMode),
          preserve_interword_spaces: '1'
        });
      }

      for (let index = 0; index < files.length; index++) {
        const file = files[index];
        report('preprocessing', index / files.length, 'Pripravujem fotografiu ' + (index + 1));
        let imageCanvas;
        if (typeof opts.preprocess === 'function') {
          // Carrier-specific crop/cleanup, but recognition remains in this shared engine.
          imageCanvas = await opts.preprocess(file, opts);
        } else {
          imageCanvas = opts.preprocess === false
            ? await loadImage(file)
            : await preprocess(file, opts);
        }
        report('recognizing', index / files.length, 'Rozpoznávam fotografiu ' + (index + 1) + ' z ' + files.length);
        let result;
        try { result = await worker.recognize(imageCanvas); } finally { if(imageCanvas instanceof HTMLCanvasElement){imageCanvas.width=1;imageCanvas.height=1;} }
        const data = result && result.data ? result.data : {};
        const text = normalizeText(data.text || '');
        pages.push({
          index,
          fileName: file.name || ('fotografia_' + (index + 1)),
          text,
          lines: text.split('\n').filter(Boolean),
          confidence: Number.isFinite(data.confidence) ? data.confidence : null,
          words: Array.isArray(data.words) ? data.words.map(word => ({
            text: word.text || '',
            confidence: Number.isFinite(word.confidence) ? word.confidence : null,
            bbox: word.bbox || null
          })) : []
        });
      }
      report('complete', 1, 'OCR dokončené');
      return {
        source: 'local-tesseract',
        language: opts.language,
        text: pages.map(page => page.text).filter(Boolean).join('\n\n'),
        pages
      };
    } finally {
      if (worker && typeof worker.terminate === 'function') {
        try { await worker.terminate(); } catch (error) { /* uvoľnenie zdrojov je najlepšie úsilie */ }
      }
    }
  };

  root.OCREngine = OCREngine;
  if (typeof module !== 'undefined' && module.exports) module.exports = OCREngine;
})(typeof window !== 'undefined' ? window : globalThis);
