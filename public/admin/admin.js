const $ = (sel) => document.querySelector(sel);
const db = Cert.db;

function show(el, msg) {
  el.textContent = msg || '';
  el.hidden = !msg;
}

// ===== Auth =====
async function init() {
  if (!db) {
    $('#setup-warning').hidden = false;
    return;
  }
  const { data } = await db.auth.getSession();
  if (data.session) await enterPanel(data.session);
  else $('#login-section').hidden = false;
}

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  show($('#login-error'), '');
  const btn = $('#login-btn');
  btn.disabled = true;
  const { data, error } = await db.auth.signInWithPassword({
    email: f.email.value.trim(),
    password: f.password.value,
  });
  btn.disabled = false;
  if (error) return show($('#login-error'), 'Wrong email or password.');
  f.reset();
  await enterPanel(data.session);
});

$('#logout-btn').addEventListener('click', async () => {
  await db.auth.signOut();
  location.reload();
});

async function enterPanel(session) {
  // Check this account is listed in the admins table (the database enforces this too).
  const { data: isAdmin, error } = await db.rpc('is_admin');
  if (error || !isAdmin) {
    await db.auth.signOut();
    $('#login-section').hidden = false;
    $('#panel').hidden = true;
    return show($('#login-error'), 'This account does not have admin access.');
  }
  $('#login-section').hidden = true;
  $('#panel').hidden = false;
  $('#logout-btn').hidden = false;
  $('#admin-user').textContent = session.user.email;
  await Promise.all([loadSettingsForm(), loadResponses()]);
}

// ===== Settings =====
const settingsForm = $('#settings-form');

async function loadSettingsForm() {
  const s = await Cert.loadSettings();
  settingsForm.topic.value = s.topic;
  settingsForm.webinarDate.value = s.webinarDate;
  if (s.source !== 'live') show($('#settings-msg'), 'Could not load the saved settings from Supabase. Showing the last known ones. Refresh to try again.');
  renderPreview();
}

let previewTimer;
function renderPreview() {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => {
    Cert.renderCertificate($('#preview-canvas'), {
      name: 'Participant Name',
      topic: settingsForm.topic.value,
      webinarDate: settingsForm.webinarDate.value,
    }).catch((err) => console.error(err));
  }, 150);
}
settingsForm.addEventListener('input', () => { show($('#settings-msg'), ''); renderPreview(); });

settingsForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const topic = settingsForm.topic.value.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
  const webinarDate = settingsForm.webinarDate.value;
  if (topic.length < 3) return show($('#settings-msg'), 'Please enter the webinar topic.');
  if (!webinarDate) return show($('#settings-msg'), 'Please choose the webinar date.');

  const btn = $('#save-btn');
  btn.disabled = true;
  const { data, error } = await db.from('settings')
    .update({ topic, webinar_date: webinarDate, updated_at: new Date().toISOString() })
    .eq('id', 1)
    .select();
  btn.disabled = false;
  if (error || !data?.length) {
    console.error(error);
    return show($('#settings-msg'), 'Could not save. Please check you are still signed in and try again.');
  }
  settingsForm.topic.value = topic;
  Cert.writeCache({ topic, webinarDate });
  show($('#settings-msg'), `Saved. New certificates will show “${topic.replace(/\n/g, ' ')}” on ${Cert.formatDate(webinarDate)}.`);
});

// ===== Responses =====
let rows = [];
const COLS = [
  ['created_at', 'Submitted'], ['name', 'Name'], ['email', 'Email'], ['phone', 'Phone'],
  ['organization', 'Organization'], ['designation', 'Designation'], ['topic', 'Webinar'],
  ['webinar_date', 'Webinar date'], ['overall', 'Overall'], ['content', 'Content'], ['speaker', 'Speaker'],
  ['recommend', 'Recommend'], ['liked', 'Most useful'], ['suggestions', 'Suggestions'],
];

const oneLine = (t) => (t || '').replace(/\s*\n\s*/g, ' ');
const webinarKey = (r) => `${oneLine(r.topic)}|${r.webinar_date || ''}`;

async function loadResponses() {
  show($('#responses-error'), '');
  const all = [];
  // Supabase returns at most 1000 rows per request, so page through.
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from('feedback').select('*')
      .order('created_at', { ascending: false }).range(from, from + 999);
    if (error) {
      console.error(error);
      return show($('#responses-error'), 'Could not load responses.');
    }
    all.push(...data);
    if (data.length < 1000) break;
  }
  rows = all;
  fillTopicFilter();
  renderTable();
}

function fillTopicFilter() {
  const sel = $('#topic-filter');
  const current = sel.value;
  const seen = new Map();
  rows.forEach((r) => { if (!seen.has(webinarKey(r))) seen.set(webinarKey(r), r); });
  sel.length = 1;
  for (const [key, r] of seen) {
    const label = `${oneLine(r.topic) || '(no topic)'} — ${Cert.formatDate(r.webinar_date) || 'no date'}`;
    sel.add(new Option(label, key));
  }
  sel.value = seen.has(current) ? current : '';
}

function filteredRows() {
  const topic = $('#topic-filter').value;
  const q = $('#search').value.trim().toLowerCase();
  return rows.filter((r) => (!topic || webinarKey(r) === topic)
    && (!q || [r.name, r.email, r.organization, r.designation, r.phone].some((v) => (v || '').toLowerCase().includes(q))));
}

function fmtDateTime(iso) {
  return new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function renderTable() {
  const list = filteredRows();
  $('#count').textContent = list.length;
  $('#empty').hidden = list.length > 0;

  const avg = (f) => (list.length ? (list.reduce((s, r) => s + (r[f] || 0), 0) / list.length).toFixed(1) : '–');
  const yes = list.filter((r) => r.recommend === 'yes').length;
  $('#stats').innerHTML = '';
  [['Overall', avg('overall') + ' ★'], ['Content', avg('content') + ' ★'], ['Speaker', avg('speaker') + ' ★'],
    ['Would recommend', list.length ? Math.round((yes / list.length) * 100) + '%' : '–']].forEach(([label, value]) => {
    const d = document.createElement('div');
    d.className = 'stat';
    d.innerHTML = '<span></span><strong></strong>';
    d.firstChild.textContent = label;
    d.lastChild.textContent = value;
    $('#stats').appendChild(d);
  });

  const tbody = $('#responses tbody');
  tbody.textContent = '';
  for (const r of list) {
    const tr = document.createElement('tr');
    const cells = [fmtDateTime(r.created_at), r.name, r.email, r.phone, r.organization, r.designation,
      `${oneLine(r.topic)} (${Cert.formatDate(r.webinar_date)})`, r.overall, r.content, r.speaker,
      r.recommend, r.liked, r.suggestions];
    for (const c of cells) {
      const td = document.createElement('td');
      td.textContent = c ?? '';
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
}

$('#topic-filter').addEventListener('change', renderTable);
$('#search').addEventListener('input', renderTable);
$('#refresh-btn').addEventListener('click', loadResponses);

$('#csv-btn').addEventListener('click', () => {
  const esc = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@]/.test(s)) s = "'" + s; // block spreadsheet formula injection
    return '"' + s.replace(/"/g, '""') + '"';
  };
  const lines = [COLS.map(([, h]) => esc(h)).join(',')];
  for (const r of filteredRows()) {
    lines.push(COLS.map(([k]) => esc(k === 'created_at' ? fmtDateTime(r[k]) : k === 'topic' ? oneLine(r[k]) : r[k])).join(','));
  }
  const blob = new Blob([String.fromCharCode(0xFEFF) + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `webinar-feedback-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
});

init();
