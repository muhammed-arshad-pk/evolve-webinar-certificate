// Shared by the participant page and the admin panel: settings loading + certificate drawing.
(function () {
  const cfg = window.SITE_CONFIG;
  const BASE = document.currentScript.src; // site root, so /admin pages resolve files the same way

  const asset = (path) => new URL(path, BASE).href;

  const CERT = {
    pdf: asset('assets/certificate-blank.pdf'),   // original vector design, topic removed
    image: asset('assets/certificate-blank.jpg'), // high-res render of it, for preview / PNG
    fonts: {
      name: asset('fonts/PlayfairDisplay-SemiBoldItalic.ttf'),
      sans: asset('fonts/Arimo-Bold.ttf'),
    },
    page: { width: 842.04, height: 595.56 }, // A4 landscape, in points

    // Positions in PDF points from the top-left. x = centre, y = text baseline.
    // name: centred on the dotted line after "Mr/Ms.." (x 318.7 - 570.3, dots at y 283.5)
    name: { family: 'name', x: 444.5, y: 279.5, maxWidth: 250, size: 23.5, minSize: 11, color: '#3d1a5c' },
    // topic: where the original topic was (Arial Bold 18pt, baselines 327 / 351)
    topic: { family: 'sans', x: 520, centerY: 332.5, maxWidth: 450, size: 18, minSize: 10,
             maxLines: 3, lineHeight: 4 / 3, color: '#000000' },
    // date: centred on the dots after "conducted by ... on" (x 590.5 - 734.5, dots at y 386.5)
    date: { family: 'sans', x: 662.5, y: 381.5, maxWidth: 144, size: 14.5, minSize: 9, color: '#1f1a24' },
  };

  const LQ = String.fromCharCode(0x201C); // curly quotes, written this way so file encoding can't break them
  const RQ = String.fromCharCode(0x201D);

  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December'];

  // '2026-10-10' -> '10 October 2026' (no time zone shifts)
  function formatDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
    if (!m) return iso || '';
    return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
  }

  const db = cfg.supabaseUrl && cfg.supabaseAnonKey && window.supabase
    ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey)
    : null;

  // Gives up on Supabase after `ms` so a sleeping or unreachable backend never blocks the certificate.
  function timeoutSignal(ms) {
    const c = new AbortController();
    setTimeout(() => c.abort(), ms);
    return c.signal;
  }

  // Last settings this browser saw, used when Supabase can't be reached.
  const CACHE_KEY = 'evolve-cert-settings';
  function readCache() {
    try {
      const s = JSON.parse(localStorage.getItem(CACHE_KEY));
      return s && s.topic && s.webinarDate ? { topic: s.topic, webinarDate: s.webinarDate } : null;
    } catch { return null; }
  }
  function writeCache(s) {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(s)); } catch { /* storage unavailable */ }
  }

  // Copy of the admin's settings published with the site by the daily GitHub job.
  async function readFallbackFile() {
    try {
      const res = await fetch(new URL('settings-fallback.json', BASE).href,
        { cache: 'no-cache', signal: timeoutSignal(4000) });
      const s = res.ok ? await res.json() : null;
      return s && s.topic && s.webinarDate ? { topic: s.topic, webinarDate: s.webinarDate } : null;
    } catch { return null; }
  }

  // Current webinar settings set by the admin: { topic, webinarDate, source }
  // source: 'live' (Supabase), 'cached' (last seen in this browser),
  //         'published' (settings-fallback.json) or 'default' (config.js).
  async function loadSettings() {
    if (db) {
      try {
        const { data, error } = await db.from('settings').select('topic, webinar_date')
          .eq('id', 1).abortSignal(timeoutSignal(6000)).maybeSingle();
        if (error) throw error;
        if (data) {
          const live = { topic: data.topic, webinarDate: data.webinar_date };
          writeCache(live);
          return { ...live, source: 'live' };
        }
      } catch (err) {
        console.warn('Could not load settings from Supabase, using a fallback.', err);
      }
    }
    const cached = readCache();
    if (cached) return { ...cached, source: 'cached' };
    const published = await readFallbackFile();
    if (published) return { ...published, source: 'published' };
    return { topic: cfg.defaults.topic, webinarDate: cfg.defaults.webinarDate, source: 'default' };
  }

  // ===== Fonts (same files for the on-screen preview and the PDF) =====
  const FAMILY = {
    name: 'CertName, "Playfair Display", Georgia, serif', // Playfair Display SemiBold Italic
    sans: 'CertSans, Arial, Helvetica, sans-serif',       // Arimo Bold (same metrics as Arial Bold)
  };
  let fontsReady = null;
  function loadFonts() {
    fontsReady ??= Promise.all([
      ['CertName', CERT.fonts.name],
      ['CertSans', CERT.fonts.sans],
    ].map(([family, url]) => new FontFace(family, `url("${url}")`).load()
      .then((f) => document.fonts.add(f))
      .catch((err) => console.warn('Could not load font', family, err))));
    return fontsReady;
  }

  // ===== Layout (in PDF points, origin top-left) =====
  const measureCtx = document.createElement('canvas').getContext('2d');
  // Measured at 10x and scaled down for sub-pixel precision.
  function measure(family, size, text) {
    measureCtx.font = `${size * 10}px ${FAMILY[family]}`;
    return measureCtx.measureText(text).width / 10;
  }

  function fitSize(spec, text) {
    let size = spec.size;
    while (measure(spec.family, size, text) > spec.maxWidth && size > spec.minSize) size -= 0.25;
    return size;
  }

  // Word-wrap text (respecting the admin's own line breaks) to fit maxWidth.
  function wrap(family, size, text, maxWidth) {
    const lines = [];
    for (const para of text.split('\n')) {
      let line = '';
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const test = line ? line + ' ' + word : word;
        if (line && measure(family, size, test) > maxWidth) { lines.push(line); line = word; } else line = test;
      }
      if (line) lines.push(line);
    }
    return lines;
  }

  function layoutTopic(topic) {
    const spec = CERT.topic;
    const text = (topic || '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').trim().replace(/^["“]+|["”]+$/g, '');
    if (!text) return [];
    const tryLayout = (size) => {
      const ls = wrap(spec.family, size, text, spec.maxWidth - measure(spec.family, size, LQ + RQ));
      return ls.every((l) => measure(spec.family, size, LQ + l + RQ) <= spec.maxWidth) ? ls : null;
    };
    // Prefer 2 lines at a comfortable size, then allow 3 lines, then just shrink.
    let size, lines;
    search: for (const [maxLines, from, to] of [[2, spec.size, 14], [spec.maxLines, 15, spec.minSize]]) {
      for (size = from; size >= to; size -= 0.25) {
        lines = tryLayout(size);
        if (lines && lines.length <= maxLines) break search;
      }
    }
    if (!lines) { size = spec.minSize; lines = wrap(spec.family, size, text, spec.maxWidth); }
    lines = lines.slice(0, spec.maxLines);
    lines[0] = LQ + lines[0];
    lines[lines.length - 1] += RQ;

    const lh = size * spec.lineHeight;
    const first = spec.centerY - ((lines.length - 1) * lh) / 2 + size * 0.36;
    return lines.map((l, i) => ({ ...spec, text: l, size, y: first + i * lh }));
  }

  // Everything to write on the certificate: [{ text, x (centre), y (baseline), size, family, color, maxWidth }]
  function layoutCertificate({ name, topic, webinarDate }) {
    const items = [];
    const nameText = (name || '').trim();
    if (nameText) items.push({ ...CERT.name, text: nameText, size: fitSize(CERT.name, nameText) });
    items.push(...layoutTopic(topic));
    const dateText = formatDate(webinarDate);
    if (dateText) items.push({ ...CERT.date, text: dateText, size: fitSize(CERT.date, dateText) });
    return items;
  }

  // ===== On-screen preview / PNG =====
  let templateImg = null;
  function loadTemplate() {
    if (templateImg) return Promise.resolve(templateImg);
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve((templateImg = img));
      img.onerror = () => reject(new Error('Could not load the certificate template.'));
      img.src = CERT.image;
    });
  }

  function drawItem(ctx, it, s) {
    ctx.font = `${it.size * s}px ${FAMILY[it.family]}`;
    ctx.fillStyle = it.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(it.text, it.x * s, it.y * s, it.maxWidth * s);
  }

  // Draws a certificate onto `canvas` for { name, topic, webinarDate }.
  async function renderCertificate(canvas, data) {
    const [img] = await Promise.all([loadTemplate(), loadFonts()]);
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const s = img.naturalWidth / CERT.page.width;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    for (const it of layoutCertificate(data)) drawItem(ctx, it, s);
    return canvas;
  }

  // ===== PDF: the original vector certificate + real (selectable, sharp) text =====
  const scripts = {};
  function loadScript(path) {
    scripts[path] ??= new Promise((resolve, reject) => {
      const el = document.createElement('script');
      el.src = new URL(path, BASE).href;
      el.onload = resolve;
      el.onerror = () => { delete scripts[path]; reject(new Error('Could not load ' + path)); };
      document.head.appendChild(el);
    });
    return scripts[path];
  }

  const bytesCache = {};
  function fetchBytes(url) {
    bytesCache[url] ??= fetch(url).then((r) => {
      if (!r.ok) throw new Error('Could not load ' + url);
      return r.arrayBuffer();
    }).catch((err) => { delete bytesCache[url]; throw err; });
    return bytesCache[url];
  }

  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return window.PDFLib.rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
  }

  // Text the font can't show (e.g. a name in Malayalam or Tamil script) is drawn as a sharp image instead.
  async function textAsPng(it) {
    const k = 8; // 8 px per point
    const w = Math.min(measure(it.family, it.size, it.text), it.maxWidth) + it.size;
    const h = it.size * 1.8;
    const c = document.createElement('canvas');
    c.width = Math.ceil(w * k);
    c.height = Math.ceil(h * k);
    drawItem(c.getContext('2d'), { ...it, x: w / 2, y: it.size * 1.3 }, k);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    return { bytes: await blob.arrayBuffer(), w, h, below: h - it.size * 1.3 };
  }

  // Returns the finished certificate as PDF bytes.
  async function buildPdf(data) {
    await Promise.all([loadScript('vendor/pdf-lib.min.js'), loadScript('vendor/fontkit.umd.min.js'), loadFonts()]);
    const { PDFDocument } = window.PDFLib;
    const [pdfBytes, nameFont, sansFont] = await Promise.all(
      [CERT.pdf, CERT.fonts.name, CERT.fonts.sans].map(fetchBytes));

    const doc = await PDFDocument.load(pdfBytes);
    doc.registerFontkit(window.fontkit);
    const fonts = {
      name: await doc.embedFont(nameFont, { subset: false }),
      sans: await doc.embedFont(sansFont, { subset: false }),
    };
    const supported = {
      name: new Set(fonts.name.getCharacterSet()),
      sans: new Set(fonts.sans.getCharacterSet()),
    };
    const page = doc.getPage(0);
    const H = page.getHeight();

    for (const it of layoutCertificate(data)) {
      const font = fonts[it.family];
      if ([...it.text].every((ch) => supported[it.family].has(ch.codePointAt(0)))) {
        let size = it.size;
        let w = font.widthOfTextAtSize(it.text, size);
        if (w > it.maxWidth) { size *= it.maxWidth / w; w = it.maxWidth; }
        page.drawText(it.text, { x: it.x - w / 2, y: H - it.y, size, font, color: hexToRgb(it.color) });
      } else {
        const png = await textAsPng(it);
        const img = await doc.embedPng(png.bytes);
        page.drawImage(img, { x: it.x - png.w / 2, y: H - it.y - png.below, width: png.w, height: png.h });
      }
    }
    doc.setTitle('Certificate of Participation');
    doc.setAuthor('Evolve Safety Consultive');
    doc.setSubject(String(data.topic || '').replace(/\s*\n\s*/g, ' '));
    return doc.save();
  }

  window.Cert = { db, CERT, formatDate, loadSettings, renderCertificate, buildPdf, timeoutSignal, writeCache };
})();
