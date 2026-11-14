// Shared by the participant page and the admin panel: settings loading + certificate drawing.
(function () {
  const cfg = window.SITE_CONFIG;
  const BASE = document.currentScript.src; // site root, so /admin pages resolve files the same way

  const CERT = {
    template: new URL('assets/certificate-blank.jpeg', BASE).href,
    scale: 3, // render at 3x the template size for sharper text

    // Positions measured on the 1001 x 713 template (pixels).
    name: { x: 530, y: 329, maxWidth: 296, size: 28, minSize: 13,
            font: 'italic 600 {size}px "Playfair Display", Georgia, serif', color: '#3d1a5c' },
    date: { x: 788, y: 457, maxWidth: 168, size: 17, minSize: 11,
            font: 'bold {size}px Arial, Helvetica, sans-serif', color: '#1f1a24' },
    topic: { x: 620, centerY: 400, maxWidth: 540, size: 19, minSize: 12, maxLines: 3,
             font: 'bold {size}px Arial, Helvetica, sans-serif', color: '#000000' },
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

  let templateImg = null;
  function loadTemplate() {
    if (templateImg) return Promise.resolve(templateImg);
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve((templateImg = img));
      img.onerror = () => reject(new Error('Could not load the certificate template.'));
      img.src = CERT.template;
    });
  }

  const fontAt = (spec, px) => spec.font.replace('{size}', px);

  function drawFitted(ctx, text, spec, s) {
    let size = spec.size;
    ctx.font = fontAt(spec, size * s);
    while (ctx.measureText(text).width > spec.maxWidth * s && size > spec.minSize) {
      size -= 0.5;
      ctx.font = fontAt(spec, size * s);
    }
    ctx.fillStyle = spec.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(text, spec.x * s, spec.y * s, spec.maxWidth * s);
  }

  // Word-wrap text (respecting the admin's own line breaks) to fit maxWidth.
  function wrap(ctx, text, maxWidth) {
    const lines = [];
    for (const para of text.split('\n')) {
      let line = '';
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const test = line ? line + ' ' + word : word;
        if (line && ctx.measureText(test).width > maxWidth) { lines.push(line); line = word; } else line = test;
      }
      if (line) lines.push(line);
    }
    return lines;
  }

  function drawTopic(ctx, topic, s) {
    const spec = CERT.topic;
    const text = topic.replace(/\r/g, '').replace(/[ \t]+/g, ' ').trim().replace(/^["\u201C]+|["\u201D]+$/g, '');
    if (!text) return;
    const max = spec.maxWidth * s;
    const layout = (px) => {
      ctx.font = fontAt(spec, px * s);
      const ls = wrap(ctx, text, max - ctx.measureText(LQ + RQ).width); // leave room for the quotes
      return ls.every((l) => ctx.measureText(LQ + l + RQ).width <= max) ? ls : null;
    };
    // Prefer 2 lines at a comfortable size, then allow 3 lines, then just shrink.
    let size, lines;
    search: for (const [maxLines, from, to] of [[2, spec.size, 15], [spec.maxLines, 17, spec.minSize]]) {
      for (size = from; size >= to; size -= 0.5) {
        lines = layout(size);
        if (lines && lines.length <= maxLines) break search;
      }
    }
    if (!lines) { size = spec.minSize; lines = wrap(ctx, text, max); }
    ctx.font = fontAt(spec, size * s);
    lines = lines.slice(0, spec.maxLines);
    lines[0] = LQ + lines[0];
    lines[lines.length - 1] += RQ;

    const lineHeight = size * 1.37;
    const firstBaseline = spec.centerY - ((lines.length - 1) * lineHeight) / 2 + size * 0.36;
    ctx.fillStyle = spec.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    lines.forEach((l, i) => ctx.fillText(l, spec.x * s, (firstBaseline + i * lineHeight) * s, spec.maxWidth * s));
  }

  // Draws a certificate onto `canvas` for { name, topic, webinarDate }.
  async function renderCertificate(canvas, { name, topic, webinarDate }) {
    const img = await loadTemplate();
    await Promise.all([
      document.fonts.load(fontAt(CERT.name, 40)),
      document.fonts.load(fontAt(CERT.date, 20)),
    ]).catch(() => {});

    const s = CERT.scale;
    canvas.width = img.naturalWidth * s;
    canvas.height = img.naturalHeight * s;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    drawFitted(ctx, name, CERT.name, s);
    drawTopic(ctx, topic, s);
    drawFitted(ctx, formatDate(webinarDate), CERT.date, s);
    return canvas;
  }

  window.Cert = { db, CERT, formatDate, loadSettings, renderCertificate, timeoutSignal, writeCache };
})();
