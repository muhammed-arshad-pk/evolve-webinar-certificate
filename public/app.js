// ===== Settings =====
const CONFIG = {
  fileName: 'Evolve-Webinar-Certificate',
};

const $ = (sel) => document.querySelector(sel);

// Topic + date come from the admin panel (Supabase), falling back to config.js defaults.
const settingsReady = Cert.loadSettings().then((settings) => {
  const lines = settings.topic.split('\n').map((l) => l.trim()).filter(Boolean);
  const h1 = $('#topic-title');
  h1.textContent = '';
  lines.forEach((l, i) => {
    if (i) h1.appendChild(document.createElement('br'));
    h1.appendChild(document.createTextNode((i === 0 ? '“' : '') + l + (i === lines.length - 1 ? '”' : '')));
  });
  h1.classList.remove('loading');
  return settings;
});

// ===== Star ratings =====
const ratings = {};
document.querySelectorAll('.rating-row').forEach((row) => {
  const field = row.dataset.field;
  const box = row.querySelector('.stars');
  for (let i = 1; i <= 5; i++) {
    const star = document.createElement('button');
    star.type = 'button';
    star.className = 'star';
    star.textContent = '★';
    star.setAttribute('role', 'radio');
    star.setAttribute('aria-label', `${i} star${i > 1 ? 's' : ''}`);
    star.addEventListener('click', () => {
      ratings[field] = i;
      row.classList.remove('invalid');
      box.querySelectorAll('.star').forEach((s, idx) => {
        s.classList.toggle('on', idx < i);
        s.setAttribute('aria-checked', String(idx + 1 === i));
      });
    });
    box.appendChild(star);
  }
});

// ===== Helpers =====
function showError(el, msg) {
  el.textContent = msg;
  el.hidden = !msg;
}

// "priya sharma" / "PRIYA SHARMA" -> "Priya Sharma"; mixed-case input is left as typed.
function tidyName(raw) {
  const name = raw.replace(/\s+/g, ' ').trim();
  if (name !== name.toLowerCase() && name !== name.toUpperCase()) return name;
  return name.toLowerCase().replace(/(^|[\s.'-])(\p{L})/gu, (m, sep, ch) => sep + ch.toUpperCase());
}

// ===== Storage =====
// Never throws: the certificate is given out even if the feedback can't be saved.
async function saveFeedback(data, settings) {
  try {
    await insertFeedback(data, settings);
  } catch (err) {
    console.warn('Feedback not saved, giving the certificate anyway.', err);
  }
}

async function insertFeedback(data, settings) {
  if (!Cert.db) {
    console.info('Supabase not configured - feedback not saved:', data);
    return;
  }
  const row = {
    topic: settings.topic,
    webinar_date: settings.webinarDate,
    name: data.name,
    email: data.email.trim().toLowerCase(),
    phone: data.phone || null,
    organization: data.organization || null,
    designation: data.designation || null,
    overall: data.overall,
    content: data.content,
    speaker: data.speaker,
    recommend: data.recommend,
    liked: data.liked || null,
    suggestions: data.suggestions || null,
  };
  const { error } = await Cert.db.from('feedback').insert(row).abortSignal(Cert.timeoutSignal(8000));
  if (error) throw error;
}

// ===== Feedback submit =====
const form = $('#feedback-form');
const formError = $('#form-error');

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  showError(formError, '');
  form.querySelectorAll('.invalid').forEach((el) => el.classList.remove('invalid'));

  const data = Object.fromEntries(new FormData(form));
  data.name = tidyName(data.name || '');
  Object.assign(data, ratings);

  // client-side validation
  let firstBad = null;
  const flag = (el) => { el.classList.add('invalid'); firstBad ??= el; };
  if (data.name.length < 2) flag(form.name);
  if (!form.email.checkValidity() || !data.email) flag(form.email);
  document.querySelectorAll('.rating-row').forEach((row) => { if (!ratings[row.dataset.field]) flag(row); });
  if (!data.recommend) flag(form.querySelector('.recommend'));
  if (firstBad) {
    showError(formError, 'Please fill in the highlighted fields.');
    firstBad.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }

  const btn = $('#submit-btn');
  btn.disabled = true;
  btn.textContent = 'Submitting…';
  try {
    const settings = await settingsReady;
    await saveFeedback(data, settings);
    await showCertificate(data.name, settings);
  } catch (err) {
    showError(formError, err.message || 'Something went wrong. Please try again.');
  } finally {
    btn.disabled = false;
    btn.innerHTML = 'Submit &amp; Get Certificate';
  }
});

// ===== Certificate =====
let currentName = '';
let currentData = null;
async function showCertificate(name, settings) {
  currentName = name;
  currentData = { name, topic: settings.topic, webinarDate: settings.webinarDate };
  Cert.buildPdf(currentData).catch(() => {}); // warm up: fetch the PDF tools in the background
  await Cert.renderCertificate($('#cert-canvas'), { name, ...settings });
  $('#thanks-name').textContent = name;
  $('#form-section').hidden = true;
  $('#cert-section').hidden = false;
  window.scrollTo({ top: $('#cert-section').offsetTop - 20, behavior: 'smooth' });
}

function safeFileName() {
  const slug = currentName.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
  return `${CONFIG.fileName}-${slug || 'Participant'}`;
}

function downloadBlob(blob, fileName) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

$('#download-pdf').addEventListener('click', async () => {
  const btn = $('#download-pdf');
  btn.disabled = true;
  btn.textContent = 'Preparing PDF…';
  try {
    const bytes = await Cert.buildPdf(currentData);
    downloadBlob(new Blob([bytes], { type: 'application/pdf' }), safeFileName() + '.pdf');
  } catch (err) {
    console.error(err);
    alert('Sorry, the PDF could not be created. Please try again, or use "Download Image (PNG)".');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Download PDF';
  }
});

$('#download-png').addEventListener('click', () => {
  $('#cert-canvas').toBlob((blob) => downloadBlob(blob, safeFileName() + '.png'), 'image/png');
});
